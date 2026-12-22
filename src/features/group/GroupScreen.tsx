/**
 * Group screen (Phase 3, P3-W02/P3-W04; §9): group name and trip
 * parameters, member list with per-device display name, copyable
 * invite link, minimal connection status and delete-group flow.
 *
 * Meal planning (Phase 4) lives in the `PlanningScreen` child below;
 * the shopping list follows in Phase 5. The screen talks to Firebase
 * only through the injected repositories and connection subscription
 * (repository/sync layers wired up in `App.tsx`). UI text is German
 * (D12); edits are per-field writes on blur (repository contract, §8).
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
} from 'react';

import { CatalogRepository } from '../../data/catalog';
import {
  DEFAULT_TRIP_PARAMS,
  LIMITS,
  type Group,
  type JoinOptions,
  type Member,
  type Unsubscribe,
} from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import {
  generateMemberId,
  getOrCreateMemberId,
  getStoredDisplayName,
  peekClaimedGuestMemberId,
  peekGuestPickerPending,
  setClaimedGuestMemberId,
  setGuestPickerPending,
  setMemberId,
  setStoredDisplayName,
} from '../../storage/memberIdentity';
import { QRCodeSVG } from 'qrcode.react';
import {
  registerLocalGroup,
  unregisterLocalGroup,
  updateLocalGroupArchived,
  updateLocalGroupName,
} from '../../storage/groupRegistry';
import {
  groupExportFileName,
  serializeGroupExport,
} from '../../data/exportImport';
import {
  combineConnectionSignals,
  connectionPillState,
  connectionPillText,
  getBrowserOnline,
  subscribeBrowserOnline,
} from '../../sync/connection';
import PlanningScreen, {
  type PlanningCatalog,
} from '../planning/PlanningScreen';
import ShoppingScreen from '../shopping/ShoppingScreen';
import HandoverScreen from '../shopping/HandoverScreen';
import BringListScreen from './BringListScreen';
import SurveyScreen from '../survey/SurveyScreen';
import ExpensesScreen from '../expenses/ExpensesScreen';
import RecipeInstructionsScreen from '../planning/RecipeInstructionsScreen';
import StartScreen from './StartScreen';
import { SectionHelpPanel } from './sectionHelp';
import HelpIcon from '../../components/HelpIcon';
import AccountSecurityPanel from './AccountSecurityPanel';
import ThemeSettingsPanel from './ThemeSettingsPanel';
import { ChevronDisclosureToggle, DisclosureToggle, GlobalDisclosureToggle } from '../../components/DisclosureToggle';
import TrashButton from '../../components/TrashButton';
import { Button } from '../../components/Button';
import LegalLinks from '../../components/LegalLinks';
import { buildGroupLink } from './routing';

export interface GroupScreenProps {
  groupId: string;
  /** Authenticated Firebase UID; local fallback is retained for isolated legacy tests. */
  memberId?: string;
  authUid?: string;
  repositories: GroupRepositories;
  /** Minimal `.info/connected` subscription (sync layer). */
  subscribeToConnected: (
    callback: (connected: boolean) => void,
  ) => Unsubscribe;
  onNavigateHome: () => void;
  /**
   * Bundled catalog for the planning UI. Loaded once in `App.tsx` and
   * passed down; when omitted (e.g. in older tests) it is loaded here
   * once per screen instance.
   */
  catalog?: PlanningCatalog;
  /**
   * A queued change failed to sync (#88): the single header pill shows
   * the yellow "Sync-Fail" state (unless offline, which wins).
   */
  syncError?: boolean;
  /** "Quittieren" for the active sync failure; optional in older tests. */
  onDismissSyncError?: () => void;
}

const PARAM_RANGES = {
  personen: { min: 1, max: 200, label: 'Personen' },
  tage: { min: 1, max: 365, label: 'Tage' },
  antialkoholiker: { min: 0, max: 200, label: 'Antialkoholiker' },
} as const;

type ParamField = keyof typeof PARAM_RANGES;

/**
 * Group sections of the structured menu (#9): home is the
 * Gesamtüberblick; inside a group the menu switches between the
 * selection/planning screens, the shopping list, the recipe
 * instructions page and settings/members/export/delete.
 */
type GroupSection =
  | 'start'
  | 'auswahl'
  | 'einkaufsliste'
  | 'uebergabe'
  | 'umfrage'
  | 'kasse'
  | 'anleitungen'
  | 'einstellungen';

const GROUP_SECTIONS: readonly { id: GroupSection; label: string; icon: string }[] = [
  { id: 'start', label: 'Start', icon: 'home' },
  { id: 'auswahl', label: 'Menüplanung', icon: 'calendar' },
  { id: 'einkaufsliste', label: 'Einkaufsliste', icon: 'shopping' },
  { id: 'uebergabe', label: 'Übergabe', icon: 'bring' },
  { id: 'umfrage', label: 'Abstimmung', icon: 'poll' },
  { id: 'kasse', label: 'Gruppenkasse', icon: 'wallet' },
  { id: 'anleitungen', label: 'Rezepte', icon: 'book' },
  { id: 'einstellungen', label: 'Einstellungen', icon: 'settings' },
];

function NavIcon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1V10Z" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    shopping: <><path d="M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 8H6" /><circle cx="10" cy="21" r="1" /><circle cx="18" cy="21" r="1" /></>,
    bring: <><path d="M4 7h16l-1 14H5L4 7Z" /><path d="M9 7V5a3 3 0 0 1 6 0v2M8 12h8" /></>,
    poll: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h2M14 12h2M8 16h2M14 16h2" /></>,
    wallet: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M16 15h2" /></>,
    book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z" /><path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H20M8 7h8" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z" /></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

/**
 * Download `text` as a file via a temporary anchor element (P6-W02
 * export). Throws when the Blob/URL APIs are unavailable so callers
 * can show a German error instead of crashing.
 */
export function downloadTextFile(
  fileName: string,
  text: string,
  mimeType = 'application/json',
): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function parseParamValue(
  raw: string,
  field: ParamField,
): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number.parseInt(trimmed, 10);
  const range = PARAM_RANGES[field];
  if (!Number.isFinite(value) || value < range.min || value > range.max) {
    return null;
  }
  return value;
}

export default function GroupScreen({
  groupId,
  memberId: authenticatedMemberId,
  authUid,
  repositories,
  subscribeToConnected,
  onNavigateHome,
  catalog: catalogProp,
  syncError = false,
  onDismissSyncError,
}: GroupScreenProps) {
  const catalog = useMemo(
    () => catalogProp ?? CatalogRepository.loadBundled(),
    [catalogProp],
  );
  const [memberId, setMemberIdState] = useState(() => authenticatedMemberId ?? getOrCreateMemberId());
  const [admins, setAdmins] = useState<Record<string, boolean>>({});
  const [identityReady, setIdentityReady] = useState(!authUid);
  const [needsJoin, setNeedsJoin] = useState(false);
  const [joinOptions, setJoinOptions] = useState<JoinOptions | null>(null);
  const [joinDisplayName, setJoinDisplayName] = useState(
    () => getStoredDisplayName() ?? '',
  );
  const [joinMessage, setJoinMessage] = useState<string | null>(null);
  const [aliasName, setAliasName] = useState('');
  const [recoveryUid, setRecoveryUid] = useState('');
  const [recoveryMemberId, setRecoveryMemberId] = useState('');
  const [memberDeleteId, setMemberDeleteId] = useState<string | null>(null);
  const [memberDeleteStage, setMemberDeleteStage] = useState<1 | 2>(1);
  const [memberDeleteName, setMemberDeleteName] = useState('');
  const [memberDeleting, setMemberDeleting] = useState(false);
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Record<string, Member>>({});
  const [connected, setConnected] = useState<boolean | null>(null);
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    getBrowserOnline(),
  );
  const [connectionDetailsOpen, setConnectionDetailsOpen] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState(0);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [section, setSection] = useState<GroupSection>('start');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const [storedDisplayName, setStoredDisplayNameState] = useState<
    string | null
  >(() => getStoredDisplayName());
  const [promptDraft, setPromptDraft] = useState('');
  const [promptDismissed, setPromptDismissed] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState(
    () => getStoredDisplayName() ?? '',
  );
  const joinedHandledRef = useRef(false);
  // Set while a self-service leave is running so the identity
  // subscription below does not self-heal a fresh membership for a
  // claimed guest whose mapping the leave just removed.
  const leavingGroupRef = useRef(false);
  // Set when the handshake established a brand-new member record
  // (nameless): the name prompt must still show for this session even
  // though the members subscription now delivers that record.
  const joinPromptPendingRef = useRef(false);
  // Legacy guest picker state is retained for devices that started the
  // pre-upgrade handshake; new devices join before creating membership.
  const freshJoinRef = useRef(false);
  // After a successful claim the name prompt shows once, prefilled with
  // the claimed guest name, even on devices with a stored display name.
  const claimedPromptPendingRef = useRef(false);
  // Tracks whether subscribeIdentity has ever reported a mapping for
  // this UID here, so a later `null` (admin release) can self-heal.
  const identityMappingKnownRef = useRef(false);
  const [uidMembers, setUidMembers] = useState<Record<string, string>>({});
  const [guestPickerPending, setGuestPickerPendingState] = useState<boolean>(
    () => peekGuestPickerPending(groupId),
  );
  const [guestPickerMessage, setGuestPickerMessage] = useState<string | null>(null);
  const [guestPickerBusy, setGuestPickerBusy] = useState(false);
  const [memberReleaseId, setMemberReleaseId] = useState<string | null>(null);
  const [guestRenameId, setGuestRenameId] = useState<string | null>(null);
  const [guestRenameDraft, setGuestRenameDraft] = useState('');
  const [guestRenameBusy, setGuestRenameBusy] = useState(false);

  const handlePlanningWriteError = useCallback(() => {
    setError('Die Änderung konnte nicht gespeichert werden. Bitte versuche es erneut.');
  }, []);

  const inviteLink = useMemo(() => buildGroupLink(groupId), [groupId]);
  const ownMember = members[memberId];
  const isAdmin = admins[memberId] === true;
  const isArchived = group?.info?.archived === true;
  // The persisted group flag drives existing-member settings; new-device
  // admission uses the separately readable, rules-backed join options.
  const isJoinClosed = Boolean(group?.info?.joinClosed);
  // RTDB signal refined by the browser flag (same combination as the
  // connection pill): `false` = explicitly disconnected, `null` = the
  // RTDB signal has not landed yet (first commit).
  const effectiveConnected = combineConnectionSignals(connected, browserOnline);
  const pillState = connectionPillState(effectiveConnected, syncError === true);
  // Free guests for the claim picker (#59): aliases with no UID mapping
  // (admin pre-assignments are excluded once the mapping list arrived),
  // sorted by name like the other lists. Names only, no dates (Q14b).
  const mappedMemberIds = useMemo(
    () => new Set(Object.values(uidMembers)),
    [uidMembers],
  );
  // Persons who count in the survey: every member except an unclaimed
  // guest alias. A claimed guest (`wasAlias`, mapped to this device's
  // UID) is a real member and stays included; a free alias without a
  // `uidMembers` mapping is not a person and must not shift the
  // "X/Y Antworten" counter.
  const eligibleMemberIds = useMemo(() => {
    const ids = Object.entries(members)
      .filter(([id, member]) => !(member.isAlias === true && !mappedMemberIds.has(id)))
      .map(([id]) => id);
    return ids.includes(memberId) ? ids : [...ids, memberId];
  }, [memberId, members, mappedMemberIds]);
  const freeGuestEntries = useMemo(
    () =>
      Object.entries(members)
        .filter(
          ([id, member]) =>
            id !== memberId && member.isAlias === true && !mappedMemberIds.has(id),
        )
        .sort(
          ([idA, a], [idB, b]) =>
            (a.displayName ?? '').localeCompare(b.displayName ?? '', 'de', { sensitivity: 'base' }) ||
            a.joinedAt - b.joinedAt ||
            idA.localeCompare(idB),
        ),
    [mappedMemberIds, memberId, members],
  );
  const showGuestPicker =
    !needsJoin &&
    Boolean(authUid) &&
    guestPickerPending &&
    identityReady &&
    effectiveConnected === true &&
    freeGuestEntries.length > 0;
  const showNamePrompt =
    identityReady &&
    !showGuestPicker &&
    !isJoinClosed &&
    !promptDismissed &&
    !joinedHandledRef.current &&
    (claimedPromptPendingRef.current ||
      (!storedDisplayName && (!ownMember || joinPromptPendingRef.current)));

  // Register locally, then keep info/params, members and connection in sync.
  useEffect(() => {
    registerLocalGroup(groupId);
  }, [groupId]);

  // Group-content subscriptions start only after the join handshake
  // has established this identity's member record + `uidMembers`
  // mapping (WP1 member-only read rules); before that, a non-member
  // may only read its own `uidMembers` entry (identity block below).
  // The offline-deferred handshake reports ready immediately, so
  // cached local-first content still renders while disconnected.
  useEffect(() => {
    if (!identityReady) return;
    return repositories.group.subscribeGroup((snapshot) => {
      setGroup(snapshot);
      if (snapshot.info?.name) {
        updateLocalGroupName(groupId, snapshot.info.name);
      }
      updateLocalGroupArchived(groupId, snapshot.info?.archived === true);
    });
  }, [groupId, identityReady, repositories]);

  useEffect(() => {
    if (!authUid) return;
    return repositories.group.subscribeJoinOptions(setJoinOptions);
  }, [authUid, repositories]);

  useEffect(() => {
    if (!identityReady) return;
    return repositories.members.subscribeMembers(setMembers);
  }, [identityReady, repositories]);

  useEffect(() => {
    if (!identityReady || typeof repositories.members.subscribeAdmins !== 'function') return;
    return repositories.members.subscribeAdmins(setAdmins);
  }, [identityReady, repositories]);

  // UID -> member mappings let the guest picker hide aliases that an
  // admin already linked to a device (#59). Older test doubles may not
  // provide it; the claim repository re-checks authoritatively.
  useEffect(() => {
    if (!identityReady || typeof repositories.members.subscribeUidMembers !== 'function') return;
    return repositories.members.subscribeUidMembers(setUidMembers);
  }, [identityReady, repositories]);

  useEffect(() => {
    return subscribeToConnected(setConnected);
  }, [subscribeToConnected]);

  // Browser online/offline events refine the status text only (P6-W01);
  // the RTDB `.info/connected` signal remains authoritative for sync.
  useEffect(() => {
    return subscribeBrowserOnline(setBrowserOnline);
  }, []);

  // Follow admin recovery assignments. A newly assigned UID immediately
  // adopts the existing stable member ID without requiring a page reload.
  // If the mapping disappears again after this device claimed a guest
  // (#59 admin release), self-heal into a fresh own membership instead
  // of stranding the device on the restored free guest.
  useEffect(() => {
    if (!authUid || typeof repositories.members.subscribeIdentity !== 'function') return;
    return repositories.members.subscribeIdentity(authUid, (knownId) => {
      if (leavingGroupRef.current) return;
      if (knownId) {
        identityMappingKnownRef.current = true;
        if (knownId === memberId) return;
        setMemberIdState(knownId);
        setMemberId(knownId);
        return;
      }
      if (!identityMappingKnownRef.current) return;
      identityMappingKnownRef.current = false;
      const claimedId = peekClaimedGuestMemberId(groupId);
      if (!claimedId || claimedId !== memberId) return;
      setClaimedGuestMemberId(groupId, null);
      setGuestPickerPending(groupId, false);
      setGuestPickerPendingState(false);
      freshJoinRef.current = false;
      claimedPromptPendingRef.current = false;
      joinedHandledRef.current = false;
      joinPromptPendingRef.current = false;
      const freshId = generateMemberId();
      setMemberId(freshId);
      setMemberIdState(freshId);
    });
  }, [authUid, groupId, memberId, repositories]);

  // Resolve the stable group member ID for this Firebase identity.
  // While explicitly disconnected (P3-W02) the handshake
  // (findMemberId/registerIdentity/upsertMember) is deferred — the
  // screen renders with the locally stored member ID — and this effect
  // re-runs when connectivity flips back to true. While the connection
  // signal is still unknown (`null`, first commit before the RTDB
  // callback lands) the handshake likewise waits for the signal; the
  // legacy no-authUid path stays ready immediately via the initial
  // `identityReady` state (`!authUid`).
  useEffect(() => {
    let active = true;
    if (effectiveConnected === false) {
      setIdentityReady(true);
      return () => { active = false; };
    }
    if (effectiveConnected === null) {
      setIdentityReady(!authUid);
      return () => { active = false; };
    }
    // Only a not-yet-handled identity goes back to not-ready: this
    // effect also re-runs when `ownMember` lands via the gated
    // members subscription, and resetting ready there would tear
    // that subscription down and loop.
    if (!authUid) setIdentityReady(true);
    else if (!joinedHandledRef.current && !joinPromptPendingRef.current) setIdentityReady(false);
    void (async () => {
      try {
        let knownId: string | null = null;
        if (authUid) {
          knownId = await repositories.members.findMemberId(authUid);
          if (!active) return;
          if (knownId && knownId !== memberId) {
            // Adopted an existing membership (returning device or admin
            // pre-assignment): never offer the guest picker here.
            setGuestPickerPending(groupId, false);
            setGuestPickerPendingState(false);
            freshJoinRef.current = false;
            setNeedsJoin(false);
            setMemberIdState(knownId);
            setMemberId(knownId);
            return;
          }
          if (!knownId) {
            const claimedId = peekClaimedGuestMemberId(groupId);
            if (claimedId && claimedId === memberId) {
              if (claimedPromptPendingRef.current || joinPromptPendingRef.current) {
                // The claim just completed in this session and its name
                // prompt is still pending: this handshake rerun (memberId
                // changed to the alias) must not self-heal away the guest
                // that was claimed moments ago.
                setIdentityReady(true);
                return;
              }
              // This device claimed a guest that an admin has since
              // released: the stored ID now points at the restored free
              // guest. Self-heal into a fresh own membership (#59)
              // instead of failing registration against that record.
              setClaimedGuestMemberId(groupId, null);
              setGuestPickerPending(groupId, false);
              setGuestPickerPendingState(false);
              freshJoinRef.current = false;
              claimedPromptPendingRef.current = false;
              joinedHandledRef.current = false;
              joinPromptPendingRef.current = false;
              const freshId = generateMemberId();
              setMemberId(freshId);
              setMemberIdState(freshId);
              return;
            }
            freshJoinRef.current = true;
            setNeedsJoin(true);
            setIdentityReady(false);
            return;
          }
        }
        if (!active) return;
        if (joinedHandledRef.current || (joinPromptPendingRef.current && authUid)) {
          setIdentityReady(true);
          return;
        }
        const stored = getStoredDisplayName();
        if (stored) {
          joinedHandledRef.current = true;
          await repositories.members.upsertMember(memberId, stored);
          if (!active) return;
        } else {
          // No stored name: still establish the member record before
          // signalling ready (WP1), otherwise content subscriptions
          // would start against a not-yet-existing record and be
          // denied. `registerIdentity` has already run, so the
          // nameless upsert is authorized as a member; for an
          // existing record it is a no-op. The name prompt below
          // then only collects the optional display name.
          if (authUid) {
            await repositories.members.upsertMember(memberId);
            if (!active) return;
          }
          if (ownMember || knownId) {
            joinedHandledRef.current = true;
          } else {
            joinPromptPendingRef.current = true;
          }
        }
        // Ready only once the member record + `uidMembers` mapping are
        // established (WP1): content subscriptions and sections are
        // gated on this flag.
        if (active) setIdentityReady(true);
      } catch {
        if (active) { setIdentityReady(true); setError('Die Gruppenidentität konnte nicht eingerichtet werden. Bitte prüfe deine Verbindung.'); }
      }
    })();
    return () => { active = false; };
  }, [authUid, effectiveConnected, memberId, ownMember, repositories]);

  // If the (settled) members list contains no free guest, there is
  // nothing to claim: the pending picker decision lapses instead of
  // resurfacing later when an admin adds a guest. `ownMember` being
  // present marks the snapshot as delivered beyond the empty cache.
  useEffect(() => {
    if (!authUid || !identityReady || effectiveConnected !== true || !ownMember) return;
    // While the group is closed, keep the pending picker decision alive so
    // a guest the admin adds later can still be claimed instead of falling
    // back to a fresh (duplicate) membership.
    if (group?.info?.joinClosed) return;
    if (!(freshJoinRef.current || guestPickerPending)) return;
    if (freeGuestEntries.length > 0) return;
    freshJoinRef.current = false;
    setGuestPickerPending(groupId, false);
    setGuestPickerPendingState(false);
  }, [
    authUid,
    effectiveConnected,
    freeGuestEntries.length,
    guestPickerPending,
    groupId,
    identityReady,
    ownMember,
  ]);

  const runSave = async (save: () => Promise<void>): Promise<void> => {
    setError(null);
    try {
      await save();
    } catch {
      setResetNonce((nonce) => nonce + 1);
      setError('Die Änderung konnte nicht gespeichert werden. Bitte versuche es erneut.');
    }
  };

  const handleArchiveToggle = async (): Promise<void> => {
    if (!isAdmin) return;
    setError(null);
    setArchiving(true);
    try {
      await repositories.group.setArchived(!isArchived);
      setConfirmingArchive(false);
    } catch {
      setError(
        isArchived
          ? 'Die Gruppe konnte nicht wieder aktiviert werden. Bitte versuche es erneut.'
          : 'Die Gruppe konnte nicht archiviert werden. Bitte versuche es erneut.',
      );
    } finally {
      setArchiving(false);
    }
  };

  const handleNameBlur = (event: FocusEvent<HTMLInputElement>) => {
    const next = event.currentTarget.value.trim();
    const current = group?.info?.name ?? '';
    if (next === current) {
      return;
    }
    if (!next || next.length > 100) {
      setResetNonce((nonce) => nonce + 1);
      setError('Bitte gib einen Gruppennamen mit höchstens 100 Zeichen ein.');
      return;
    }
    void runSave(() => repositories.group.setName(next));
  };

  const handleParamBlur = (
    field: ParamField,
    event: FocusEvent<HTMLInputElement>,
  ) => {
    const current = group?.params[field];
    const next = parseParamValue(event.currentTarget.value, field);
    if (next === null) {
      setResetNonce((nonce) => nonce + 1);
      const range = PARAM_RANGES[field];
      setError(
        `Bitte gib für „${range.label}“ eine Zahl zwischen ${range.min} und ${range.max} ein.`,
      );
      return;
    }
    if (next === current) {
      return;
    }
    void runSave(async () => {
      if (field === 'personen') {
        await repositories.group.setPersonen(next);
      } else if (field === 'tage') {
        await repositories.group.setTage(next);
      } else {
        await repositories.group.setAntialkoholiker(next);
      }
    });
  };

  const handleDescriptionBlur = (event: FocusEvent<HTMLInputElement>) => {
    const next = event.currentTarget.value.trim();
    const current = group?.info?.description ?? '';
    if (next === current) {
      return;
    }
    if (next.length > LIMITS.groupDescriptionMaxLength) {
      setResetNonce((nonce) => nonce + 1);
      setError(
        `Bitte gib eine Gruppenbeschreibung mit höchstens ${LIMITS.groupDescriptionMaxLength} Zeichen ein.`,
      );
      return;
    }
    void runSave(() => repositories.group.setGroupDescription(next));
  };

  const handlePromptSave = async (): Promise<void> => {
    const stored = setStoredDisplayName(promptDraft || null);
    setStoredDisplayNameState(stored);
    setDisplayNameDraft(stored ?? '');
    setPromptDismissed(true);
    joinedHandledRef.current = true;
    await runSave(() =>
      repositories.members.upsertMember(memberId, stored ?? undefined),
    );
  };

  const handlePromptSkip = async (): Promise<void> => {
    setPromptDismissed(true);
    joinedHandledRef.current = true;
    await runSave(() => repositories.members.upsertMember(memberId));
  };

  const handlePreJoin = async (guestId?: string): Promise<void> => {
    if (!authUid || guestPickerBusy) return;
    const name = joinDisplayName.trim();
    if (!name) {
      setJoinMessage('Bitte gib deinen Anzeigenamen ein.');
      return;
    }
    if (name.length > LIMITS.displayNameMaxLength) {
      setJoinMessage(`Der Anzeigename darf höchstens ${LIMITS.displayNameMaxLength} Zeichen lang sein.`);
      return;
    }
    if (!joinOptions || !joinOptions.ready) {
      setJoinMessage('Die Gastliste wurde noch nicht eingerichtet. Bitte wende dich an einen Gruppenadministrator.');
      return;
    }
    if (guestId && !Object.prototype.hasOwnProperty.call(joinOptions.guests, guestId)) {
      setJoinMessage('Dieser Gast ist nicht mehr frei. Bitte lade die Seite neu.');
      return;
    }
    if (!guestId && joinOptions.joinClosed) {
      setJoinMessage('Diese Gruppe ist geschlossen und nimmt nur noch freie Gastzugänge an.');
      return;
    }

    setGuestPickerBusy(true);
    setJoinMessage(null);
    try {
      if (guestId) {
        await repositories.members.claimGuest(authUid, guestId, name);
        setClaimedGuestMemberId(groupId, guestId);
        setMemberId(guestId);
        setMemberIdState(guestId);
      } else {
        await repositories.members.joinAsNew(authUid, memberId, name);
        setMemberId(memberId);
      }
      const savedName = setStoredDisplayName(name);
      setStoredDisplayNameState(savedName);
      setDisplayNameDraft(savedName ?? name);
      setPromptDraft(savedName ?? name);
      setGuestPickerPending(groupId, false);
      setGuestPickerPendingState(false);
      setNeedsJoin(false);
      setIdentityReady(true);
      freshJoinRef.current = false;
      joinedHandledRef.current = true;
      joinPromptPendingRef.current = false;
      claimedPromptPendingRef.current = false;
    } catch {
      setJoinMessage('Der Beitritt ist fehlgeschlagen. Der Gast könnte bereits vergeben sein oder die Verbindung ist unterbrochen. Bitte versuche es erneut.');
    } finally {
      setGuestPickerBusy(false);
    }
  };

  // Guest picker (#59): "join as a new member" — the placeholder created
  // by the handshake simply stays the membership, as before this feature.
  const handleGuestPickerSkip = async (): Promise<void> => {
    setGuestPickerPending(groupId, false);
    setGuestPickerPendingState(false);
    freshJoinRef.current = false;
    setGuestPickerMessage(null);
    await runSave(() => repositories.members.upsertMember(memberId));
  };

  const handleClaimGuest = async (aliasMemberId: string): Promise<void> => {
    if (!authUid || guestPickerBusy) return;
    if (typeof repositories.members.claimAlias !== 'function') {
      setGuestPickerMessage(
        'Gäste können auf diesem Gerät nicht übernommen werden.',
      );
      return;
    }
    const aliasName = members[aliasMemberId]?.displayName ?? '';
    const wasJoinedHandled = joinedHandledRef.current;
    // Keep the handshake from resetting readiness while the atomic
    // claim runs and the identity subscription adopts the alias.
    joinedHandledRef.current = true;
    setGuestPickerBusy(true);
    setGuestPickerMessage(null);
    try {
      await repositories.members.claimAlias(authUid, memberId, aliasMemberId);
    } catch {
      joinedHandledRef.current = wasJoinedHandled;
      setGuestPickerBusy(false);
      setGuestPickerMessage(
        'Dieser Gast wurde bereits übernommen oder ist nicht mehr frei. Bitte wähle einen anderen Gast oder fahre ohne Gast fort.',
      );
      return;
    }
    setGuestPickerBusy(false);
    setGuestPickerPending(groupId, false);
    setGuestPickerPendingState(false);
    freshJoinRef.current = false;
    setClaimedGuestMemberId(groupId, aliasMemberId);
    setMemberId(aliasMemberId);
    setMemberIdState(aliasMemberId);
    // Name prompt next, prefilled with the guest name (Q6): saving
    // overwrites, skipping keeps the name stored on the member record.
    claimedPromptPendingRef.current = aliasName.trim().length > 0;
    joinedHandledRef.current = false;
    joinPromptPendingRef.current = true;
    setPromptDismissed(false);
    setPromptDraft(aliasName);
    setDisplayNameDraft(aliasName);
  };

  const handleDisplayNameSave = async (): Promise<void> => {
    const stored = setStoredDisplayName(displayNameDraft || null);
    setStoredDisplayNameState(stored);
    await runSave(() => repositories.members.setDisplayName(memberId, stored));
  };

  const handleCopyLink = async (): Promise<void> => {
    setCopyMessage(null);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(inviteLink);
      setCopyMessage('Link kopiert.');
    } catch {
      setCopyMessage(
        'Das Kopieren hat nicht geklappt. Bitte kopiere den Link oben manuell.',
      );
    }
  };

  const handleExportGroup = async (): Promise<void> => {
    setError(null);
    setExportMessage(null);
    try {
      if (typeof repositories.group.exportGroup !== 'function') {
        throw new Error('exportGroup repository method unavailable');
      }
      const envelope = await repositories.group.exportGroup();
      const fileName = groupExportFileName(
        group?.info?.name?.trim() ? group.info.name : groupId,
      );
      downloadTextFile(fileName, serializeGroupExport(envelope));
      setExportMessage('Gruppe exportiert.');
    } catch {
      setError(
        'Die Gruppe konnte nicht exportiert werden. Bitte versuche es erneut.',
      );
    }
  };

  const handleDeleteGroup = async (): Promise<void> => {
    if (!isAdmin) return;
    setError(null);
    setDeleting(true);
    try {
      await repositories.group.deleteGroup();
      unregisterLocalGroup(groupId);
      onNavigateHome();
    } catch {
      setDeleting(false);
      setError('Die Gruppe konnte nicht gelöscht werden. Bitte versuche es erneut.');
    }
  };

  const memberEntries = useMemo(
    () =>
      Object.entries(members).sort(
        ([idA, a], [idB, b]) =>
          a.joinedAt - b.joinedAt || idA.localeCompare(idB),
      ),
    [members],
  );

  const infoName = group?.info?.name ?? '';
  const infoDescription = group?.info?.description ?? '';
  const pendingDeleteMember = memberDeleteId ? members[memberDeleteId] : null;
  const pendingDeleteLabel = pendingDeleteMember?.displayName || (memberDeleteId ? `Ohne Namen (${memberDeleteId.slice(0, 8)})` : 'Ohne Namen');
  const pendingReleaseMember = memberReleaseId ? members[memberReleaseId] : null;
  const pendingReleaseLabel = pendingReleaseMember?.displayName || 'Ohne Namen';
  const adminCount = Object.values(admins).filter((value) => value === true).length;
  const isLastAdmin = admins[memberId] === true && adminCount <= 1;

  const toggleAllDisclosures = (): void => {
    const disclosures = Array.from(
      document.querySelectorAll<HTMLDetailsElement>('.group-shell details:not(.global-disclosure-exempt)'),
    );
    // A mixed state always collapses first; expansion happens only when
    // every disclosure is currently closed.
    const shouldExpand = !disclosures.some((disclosure) => disclosure.open);
    disclosures.forEach((disclosure) => {
      disclosure.open = shouldExpand;
    });
  };

  const handleLeaveGroup = async (): Promise<void> => {
    leavingGroupRef.current = true;
    setError(null);
    setLeaving(true);
    try {
      await repositories.members.leaveGroup(memberId, memberId);
      unregisterLocalGroup(groupId);
      onNavigateHome();
    } catch {
      leavingGroupRef.current = false;
      setLeaving(false);
      setError('Die Gruppe konnte nicht verlassen werden. Bitte versuche es erneut.');
    }
  };

  const handleDeleteMember = async (): Promise<void> => {
    if (!memberDeleteId || !pendingDeleteMember || memberDeleteName.trim() !== pendingDeleteLabel) return;
    setMemberDeleting(true);
    await runSave(async () => {
      await repositories.members.deleteMember(memberDeleteId, memberId);
      setMemberDeleteId(null);
      setMemberDeleteStage(1);
      setMemberDeleteName('');
    });
    setMemberDeleting(false);
  };

  const handleReleaseMember = async (): Promise<void> => {
    if (!memberReleaseId || !pendingReleaseMember) return;
    if (typeof repositories.members.releaseAlias !== 'function') {
      setError('Die Verknüpfung konnte nicht getrennt werden. Bitte versuche es erneut.');
      return;
    }
    await runSave(async () => {
      await repositories.members.releaseAlias(memberReleaseId);
      setMemberReleaseId(null);
    });
  };

  const handleGuestRenameSubmit = async (
    event: FormEvent<HTMLFormElement>,
    targetMemberId: string,
  ): Promise<void> => {
    event.preventDefault();
    const name = guestRenameDraft.trim();
    if (!name || guestRenameBusy || guestRenameId !== targetMemberId) return;
    setGuestRenameBusy(true);
    try {
      await runSave(async () => {
        await repositories.members.renameGuestAlias(targetMemberId, name);
        setGuestRenameId(null);
        setGuestRenameDraft('');
      });
    } finally {
      setGuestRenameBusy(false);
    }
  };

  return (
    <main className="group-shell">
      <header className="group-header">
        <div className="group-header-row">
          <button className="brand-mark" type="button" onClick={onNavigateHome} aria-label="TravelHub Startseite">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" /></svg>
          </button>
          <div className="group-heading">
            <h1>{infoName || 'Gruppe'}</h1>
          </div>
          <button
            type="button"
            className={`connection-pill is-${pillState === 'sync-fail' ? 'sync-fail' : pillState === 'offline' ? 'offline' : pillState === 'connecting' ? 'connecting' : 'online'}`}
            onClick={() => setConnectionDetailsOpen((open) => !open)}
            aria-expanded={connectionDetailsOpen}
            aria-controls="connection-details"
            aria-label={
              pillState === 'sync-fail'
                ? 'Sync-Fail: Synchronisierung fehlgeschlagen — Details anzeigen'
                : `Verbindungsstatus: ${connectionPillText(pillState)}`
            }
          >
            <span className="connection-dot" aria-hidden="true" />
            <span>{connectionPillText(pillState)}</span>
          </button>
        </div>
        {infoDescription && <p className="group-description">{infoDescription}</p>}
        {connectionDetailsOpen && (
          <div className="connection-details" id="connection-details" role="group" aria-label="Verbindungsdetails">
            {syncError === true && (
              <div className="connection-sync-error" role="alert">
                <p>
                  <strong>Synchronisierung fehlgeschlagen.</strong> Eine
                  Änderung konnte nicht mit dem Server übertragen werden.
                  Sie wird automatisch erneut versucht.
                </p>
                <p>
                  Seite aktualisieren (F5) oder bei Mobilgeräten nach
                  unten ziehen (Pull-to-Refresh), falls die
                  Verbindung bereits wieder hergestellt ist.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    onDismissSyncError?.();
                    setConnectionDetailsOpen(false);
                  }}
                >
                  Quittieren
                </Button>
              </div>
            )}
            <p><strong>Browser:</strong> {browserOnline ? 'online' : 'offline'}</p>
            <p><strong>Firebase:</strong> {connected === true ? 'verbunden' : connected === false ? 'getrennt' : 'wird ermittelt …'}</p>
            <p>
              <strong>Effektiver Status:</strong>{' '}
              {effectiveConnected === true
                ? syncError === true
                  ? 'Eine Änderung wurde nicht gesendet. Der Rest ist synchronisiert.'
                  : 'Änderungen werden sofort synchronisiert.'
                : effectiveConnected === false
                  ? 'Du siehst den zuletzt synchronisierten Stand. Änderungen werden lokal gesammelt und beim nächsten Verbinden übermittelt.'
                  : 'Die Verbindung wird noch ermittelt …'}
            </p>
          </div>
        )}
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {needsJoin && (
        <section className="panel guest-picker" aria-labelledby="pre-join-heading">
          <h2 id="pre-join-heading">Der Gruppe beitreten</h2>
          <LegalLinks />
          <p>
            Gib deinen Namen an und wähle den passenden freien Gastzugang.
            {joinOptions?.joinClosed
              ? ' Neue Mitglieder ohne vorab angelegten Gast können dieser Gruppe nicht beitreten.'
              : ' Alternativ kannst du als neues Mitglied beitreten.'}
          </p>
          <label htmlFor="pre-join-display-name">Dein Anzeigename</label>
          <input
            id="pre-join-display-name"
            type="text"
            maxLength={LIMITS.displayNameMaxLength}
            autoComplete="nickname"
            value={joinDisplayName}
            onChange={(event) => {
              setJoinDisplayName(event.target.value);
              setJoinMessage(null);
            }}
            placeholder="Vor- und Nachname"
          />
          {joinOptions === null ? (
            <p>Beitrittsoptionen werden geladen …</p>
          ) : !joinOptions.ready ? (
            <p>Die Gastliste wurde noch nicht eingerichtet. Bitte wende dich an einen Gruppenadministrator.</p>
          ) : (
            <>
              {Object.keys(joinOptions.guests).length > 0 ? (
                <>
                  <p>Freie Gastzugänge:</p>
                  <ul className="guest-picker-list">
                    {Object.entries(joinOptions.guests)
                      .sort(([, nameA], [, nameB]) => nameA.localeCompare(nameB, 'de', { sensitivity: 'base' }))
                      .map(([guestId, guestName]) => (
                        <li key={guestId}>
                          <Button
                            variant="primary"
                            type="button"
                            disabled={guestPickerBusy}
                            onClick={() => void handlePreJoin(guestId)}
                          >
                            Als „{guestName}“ beitreten
                          </Button>
                        </li>
                      ))}
                  </ul>
                </>
              ) : joinOptions.joinClosed ? (
                <p>Es sind keine freien Gastzugänge mehr verfügbar. Bitte wende dich an einen Gruppenadministrator.</p>
              ) : null}
              {!joinOptions.joinClosed && (
                <Button
                  variant="secondary"
                  type="button"
                  disabled={guestPickerBusy}
                  onClick={() => void handlePreJoin()}
                >
                  Als neues Mitglied beitreten
                </Button>
              )}
            </>
          )}
          {guestPickerBusy && <p>Beitritt wird eingerichtet …</p>}
          {joinMessage && <p role="alert">{joinMessage}</p>}
        </section>
      )}

      {showGuestPicker && (
        <section className="panel guest-picker" aria-labelledby="guest-picker-heading">
          <h2 id="guest-picker-heading">Bist du bereits als Gast angelegt?</h2>
          <LegalLinks />
          <p>
            Wenn dich ein Administrator als Gast ohne eigenes Konto hinzugefügt
            hat, wähle deinen Namen aus. Sonst kannst du als neues Mitglied
            beitreten.
          </p>
          <ul className="guest-picker-list">
            {freeGuestEntries.map(([aliasId, guest]) => (
              <li key={aliasId}>
                <Button variant="primary"
                  type="button"
                  disabled={guestPickerBusy}
                  onClick={() => void handleClaimGuest(aliasId)}
                >
                  {guest.displayName || 'Ohne Namen'}
                </Button>
              </li>
            ))}
          </ul>
          {guestPickerMessage && <p aria-live="polite">{guestPickerMessage}</p>}
          {!isJoinClosed && (
            <Button variant="secondary"
              type="button"
              disabled={guestPickerBusy}
              onClick={() => void handleGuestPickerSkip()}
            >
              Als neues Mitglied beitreten
            </Button>
          )}
        </section>
      )}

      {isJoinClosed && guestPickerPending && !showGuestPicker && (
        <section className="panel guest-picker" aria-labelledby="join-closed-heading">
          <h2 id="join-closed-heading">Gruppe ist für neue Zugänge geschlossen</h2>
          <LegalLinks />
          <p>
            Neue Mitglieder können derzeit nicht als neues Mitglied beitreten,
            um Dubletten zu vermeiden. Wähle einen bestehenden Gast aus der
            obigen Liste oder bitte einen Administrator, dir einen Gastzugang
            anzulegen oder deinen Zugang wiederherzustellen.
          </p>
          {freeGuestEntries.length === 0 && (
            <p>
              Derzeit sind keine freien Gastzugänge verfügbar. Wende dich an
              einen Administrator der Gruppe.
            </p>
          )}
        </section>
      )}

      {showNamePrompt && (
        <section className="panel" aria-labelledby="name-prompt-heading">
          <h2 id="name-prompt-heading">Dein Anzeigename (optional)</h2>
          <LegalLinks />
          <p>
            Wie sollen dich die anderen in der Gruppe sehen? Du kannst
            auch ohne Namen weitermachen.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handlePromptSave();
            }}
          >
            <label htmlFor="prompt-display-name">Anzeigename</label>
            <input
              id="prompt-display-name"
              type="text"
              maxLength={LIMITS.displayNameMaxLength}
              value={promptDraft}
              onChange={(event) => setPromptDraft(event.target.value)}
              placeholder="Dein Name in der Gruppe"
            />
            <Button variant="primary" type="submit">Speichern</Button>{' '}
            <Button variant="secondary" type="button" onClick={() => void handlePromptSkip()}>
              Ohne Namen weiter
            </Button>
          </form>
        </section>
      )}

      

      {!needsJoin && <aside className={`group-sidebar${mobileMenuOpen ? ' mobile-menu-open' : ''}`}>
        <div className="group-menu-toolbar">
          <button
            className="mobile-menu-toggle"
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="group-navigation"
            aria-label={`Navigation, aktuell: ${GROUP_SECTIONS.find((item) => item.id === section)?.label ?? ''}`}
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              {mobileMenuOpen ? <path d="m6 6 12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
            <span>{GROUP_SECTIONS.find((item) => item.id === section)?.label}</span>
          </button>
          <nav id="group-navigation" className="group-nav" aria-label="Gruppenmenü">
            {GROUP_SECTIONS.map((item) => (
              <button key={item.id} type="button" aria-current={section === item.id ? 'page' : undefined} onClick={() => { setSection(item.id); setMobileMenuOpen(false); setHelpOpen(false); }}>
                <NavIcon name={item.icon} /><span>{item.label}</span>
                {section === item.id && <i aria-hidden="true" />}
              </button>
            ))}
          </nav>
          <div className="group-menu-actions">
            <button
              type="button"
              className="section-help-toggle"
              onClick={() => {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                setHelpOpen((open) => !open);
              }}
              aria-expanded={helpOpen}
              aria-controls="section-help-panel"
              aria-label={`Hilfe zu ${GROUP_SECTIONS.find((item) => item.id === section)?.label ?? ''}`}
              title={`Hilfe zu ${GROUP_SECTIONS.find((item) => item.id === section)?.label ?? ''}`}
            >
              <HelpIcon />
            </button>
            {section !== 'start' && (
              <GlobalDisclosureToggle onClick={toggleAllDisclosures} />
            )}
          </div>
        </div>
      </aside>}

      {helpOpen && (
        <SectionHelpPanel
          section={section}
          label={GROUP_SECTIONS.find((item) => item.id === section)?.label ?? ''}
        />
      )}

      {/* Content sections (and their subscriptions) only mount once the
          join handshake established membership (WP1 member-only reads). */}
      {identityReady && section === 'start' && (
        <StartScreen
          repositories={repositories}
          catalog={catalog}
          params={group?.params ?? DEFAULT_TRIP_PARAMS}
          memberId={memberId}
          memberCount={Object.keys(members).length}
          eligibleMemberIds={eligibleMemberIds}
          onOpenSection={(nextSection) => {
            setSection(nextSection as GroupSection);
            setMobileMenuOpen(false);
            setHelpOpen(false);
          }}
        />
      )}

      {identityReady && section === 'auswahl' && (
        <PlanningScreen
          repositories={repositories}
          catalog={catalog}
          params={group?.params ?? DEFAULT_TRIP_PARAMS}
          onWriteError={handlePlanningWriteError}
        />
      )}

      {identityReady && section === 'einkaufsliste' && (
        <ShoppingScreen
          repositories={repositories}
          catalog={catalog}
          params={group?.params ?? DEFAULT_TRIP_PARAMS}
          groupName={infoName}
          memberId={memberId}
          displayName={storedDisplayName ?? ownMember?.displayName ?? null}
          onWriteError={handlePlanningWriteError}
        />
      )}

      {identityReady && section === 'uebergabe' && (
        <HandoverScreen
          repositories={repositories}
          catalog={catalog}
          groupName={infoName}
          onWriteError={handlePlanningWriteError}
        />
      )}

      {identityReady && section === 'umfrage' && (
        <SurveyScreen
          repositories={repositories}
          catalog={catalog}
          memberId={memberId}
          memberCount={Object.keys(members).length}
          eligibleMemberIds={eligibleMemberIds}
          onWriteError={handlePlanningWriteError}
          mitbringenSlot={
            <BringListScreen repositories={repositories} members={members} memberId={memberId} onWriteError={handlePlanningWriteError} />
          }
        />
      )}

      {identityReady && section === 'kasse' && (
        <ExpensesScreen
          repositories={repositories}
          members={members}
          memberId={memberId}
          displayName={storedDisplayName ?? ownMember?.displayName ?? null}
          onWriteError={handlePlanningWriteError}
        />
      )}

      {identityReady && section === 'anleitungen' && (
        <RecipeInstructionsScreen repositories={repositories} catalog={catalog} params={group?.params ?? DEFAULT_TRIP_PARAMS} />
      )}

      {identityReady && section === 'einstellungen' && (
        <>
          <AccountSecurityPanel
            displayName={displayNameDraft}
            onDisplayNameChange={setDisplayNameDraft}
            onSaveDisplayName={handleDisplayNameSave}
            showNamePrompt={showNamePrompt}
          />
          <ThemeSettingsPanel />
          <section className="panel settings-panel" aria-labelledby="group-settings-heading">
        <details className="category-section"><summary className="category-summary"><h2 id="group-settings-heading">🧭 Gruppe und Reise</h2><DisclosureToggle /></summary>
        <label htmlFor="group-name">Gruppenname</label>
        <input
          key={`name-${infoName}-${resetNonce}`}
          id="group-name"
          type="text"
          maxLength={100}
          defaultValue={infoName}
          onBlur={handleNameBlur}
        />
        <label htmlFor="group-description">Gruppenbeschreibung (optional)</label>
        <input
          key={`description-${infoDescription}-${resetNonce}`}
          id="group-description"
          type="text"
          maxLength={100}
          defaultValue={infoDescription}
          onBlur={handleDescriptionBlur}
        />
        {isAdmin && (
          <div className="join-closed-toggle">
            <label htmlFor="join-closed-toggle">
              <input
                id="join-closed-toggle"
                type="checkbox"
                checked={isJoinClosed}
                onChange={(event) => {
                  void runSave(() =>
                    repositories.group.setJoinClosed(event.currentTarget.checked),
                  );
                }}
              />
              Gruppe für neue Zugänge schließen
            </label>
            <p className="muted">
              Beim Schließen können neue Mitglieder nur noch einen freien
              Gastzugang beanspruchen. Der Beitritt als neues Mitglied ist
              gesperrt; bestehende Zugänge bleiben erhalten.
            </p>
            {joinOptions?.ready === false && (
              <>
                <p className="muted">
                  Die Gastliste für den Pre-Join wurde noch nicht aufgebaut.
                </p>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => void runSave(() => repositories.group.setJoinClosed(isJoinClosed))}
                >
                  Gastliste jetzt aufbauen
                </Button>
              </>
            )}
          </div>
        )}
        <label htmlFor="param-personen">Personen</label>
        <input
          key={`personen-${group?.params.personen ?? ''}-${resetNonce}`}
          id="param-personen"
          type="number"
          inputMode="numeric"
          min={1}
          max={200}
          defaultValue={group?.params.personen ?? ''}
          onBlur={(event) => handleParamBlur('personen', event)}
        />
        <label htmlFor="param-tage">Tage</label>
        <input
          key={`tage-${group?.params.tage ?? ''}-${resetNonce}`}
          id="param-tage"
          type="number"
          inputMode="numeric"
          min={1}
          max={365}
          defaultValue={group?.params.tage ?? ''}
          onBlur={(event) => handleParamBlur('tage', event)}
        />
        <label htmlFor="param-antialkoholiker">Antialkoholiker</label>
        <input
          key={`antialkoholiker-${group?.params.antialkoholiker ?? ''}-${resetNonce}`}
          id="param-antialkoholiker"
          type="number"
          inputMode="numeric"
          min={0}
          max={200}
          defaultValue={group?.params.antialkoholiker ?? ''}
          onBlur={(event) => handleParamBlur('antialkoholiker', event)}
        />
      </details></section>
          <section className="panel settings-panel" aria-labelledby="invite-heading">
        <details className="category-section"><summary className="category-summary"><h2 id="invite-heading">🔗 Einladungslink</h2><DisclosureToggle /></summary>
        <label htmlFor="invite-link">Link zu dieser Gruppe</label>
        <input
          id="invite-link"
          type="text"
          readOnly
          value={inviteLink}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button variant="primary" type="button" onClick={() => void handleCopyLink()}>
          Link kopieren
        </Button>
        {copyMessage && <p aria-live="polite">{copyMessage}</p>}
        <figure className="invite-qr">
          <QRCodeSVG
            value={inviteLink}
            size={200}
            level="M"
            marginSize={4}
            bgColor="#ffffff"
            fgColor="#000000"
            title="QR-Code: Link zu dieser Gruppe"
            role="img"
            aria-label="QR-Code zum Scannen, um der Gruppe beizutreten"
          />
          <figcaption>QR-Code – scannen, um der Gruppe beizutreten</figcaption>
        </figure>
      </details></section>
          <section className="panel settings-panel" aria-labelledby="members-heading">
        <details className="category-section"><summary className="category-summary"><h2 id="members-heading">👥 Mitglieder</h2><DisclosureToggle /></summary>
        <p>{isAdmin ? 'Du bist Administrator dieser Gruppe und kannst Mitglieder verwalten sowie verlorene Gerätezugänge wiederherstellen. Freie Gastzugänge (noch nicht übernommen) können dabei umbenannt werden.' : 'Du bist Mitglied dieser Gruppe. Administratorrechte hast du derzeit nicht.'}</p>
        {memberEntries.length === 0 ? (
          <p>Noch keine Mitglieder.</p>
        ) : (
          <ul className="member-list">
            {memberEntries.map(([memberIdKey, member]) => {
              const memberLabel = member.displayName || 'Ohne Namen';
              return (
              <li key={memberIdKey} className="member-row">
                <details className="member-details">
                  <summary className="member-info">
                    <span>{memberLabel}{memberIdKey === memberId ? ' (du)' : ''}</span>
                    {(member.isAlias || admins[memberIdKey]) && (
                      <span className="member-badges">{member.isAlias ? ' · Gast' : ''}{admins[memberIdKey] ? ' · Admin' : ''}</span>
                    )}
                    <ChevronDisclosureToggle />
                  </summary>
                  <div className="member-details-content">
                    {member.joinedAt > 0 && (
                      <p className="member-joined">
                        Beigetreten am {new Date(member.joinedAt).toLocaleDateString('de-DE')}
                      </p>
                    )}
                    <div className="member-factor-control">
                      <label htmlFor={`member-factor-${memberIdKey}`}>Kostenfaktor</label>
                      {isAdmin ? <input id={`member-factor-${memberIdKey}`} type="number" inputMode="decimal" min={0} max={10} step={0.1}
                        key={`member-factor-${memberIdKey}-${member.costFactor ?? 1}-${resetNonce}`} defaultValue={member.costFactor ?? 1}
                        onBlur={(event) => {
                          const value = event.currentTarget.valueAsNumber;
                          if (!Number.isFinite(value) || value < 0 || value > 10) { event.currentTarget.value = String(member.costFactor ?? 1); return; }
                          const normalized = Math.round(value * 10) / 10;
                          if (normalized !== (member.costFactor ?? 1)) void runSave(() => repositories.members.setCostFactor(memberIdKey, normalized));
                        }} /> : <span>{String(member.costFactor ?? 1).replace('.', ',')}</span>}
                      <span className="muted">(0 = kostenfrei, 1 = voller Anteil)</span>
                    </div>
                    {memberIdKey === memberId && (isLastAdmin ? (
                      <p className="hint">Du bist der letzte Administrator dieser Gruppe und kannst sie deshalb nicht verlassen. Übertrage die Adminrechte zuerst an ein anderes Mitglied.</p>
                    ) : (
                      <span className="member-actions">
                        <Button variant="danger" type="button" onClick={() => setConfirmingLeave(true)}>Gruppe verlassen</Button>
                      </span>
                    ))}
                    {isAdmin && memberIdKey !== memberId && member.isAlias === true && (
                      <form className="guest-rename-form" onSubmit={(event) => void handleGuestRenameSubmit(event, memberIdKey)}>
                        <label htmlFor={`guest-rename-${memberIdKey}`}>Gastname ändern</label>
                        <input
                          id={`guest-rename-${memberIdKey}`}
                          value={guestRenameId === memberIdKey ? guestRenameDraft : (member.displayName ?? '')}
                          maxLength={LIMITS.displayNameMaxLength}
                          onChange={(event) => {
                            setGuestRenameId(memberIdKey);
                            setGuestRenameDraft(event.target.value);
                          }}
                          disabled={guestRenameBusy}
                          autoComplete="off"
                        />
                        <Button
                          variant="primary"
                          type="submit"
                          disabled={
                            guestRenameBusy ||
                            guestRenameId !== memberIdKey ||
                            !guestRenameDraft.trim() ||
                            guestRenameDraft.trim() === (member.displayName ?? '')
                          }
                        >
                          {guestRenameBusy ? 'Wird gespeichert …' : 'Speichern'}
                        </Button>
                      </form>
                    )}
                    {isAdmin && memberIdKey !== memberId && member.wasAlias && (
                      <span className="member-actions">
                        <Button variant="primary" type="button" onClick={() => setMemberReleaseId(memberIdKey)}>Verknüpfung trennen & Gast freigeben</Button>
                      </span>
                    )}
                    {isAdmin && memberIdKey !== memberId && <span className="member-actions">
                      <Button variant="primary" type="button" onClick={() => void runSave(() => repositories.members.setAdmin(memberIdKey, !admins[memberIdKey]))}>{admins[memberIdKey] ? 'Admin entfernen' : 'Zum Admin machen'}</Button>
                      <TrashButton label={`${memberLabel} löschen`}
                        onClick={() => { setMemberDeleteId(memberIdKey); setMemberDeleteStage(1); setMemberDeleteName(''); }} />
                    </span>}
                  </div>
                </details>
              </li>
              );
            })}
          </ul>
        )}
        {confirmingLeave && (
          <div className="danger member-leave-confirmation" role="alertdialog" aria-labelledby="member-leave-heading">
            <h3 id="member-leave-heading">Gruppe wirklich verlassen?</h3>
            <p>Du wirst aus dieser Gruppe entfernt. Deine Umfrageantworten und Mitbring-Zuweisungen werden gelöscht; bereits abgeschlossene Einkaufsaktionen bleiben als historische Angaben erhalten. Die Gruppe verschwindet von diesem Gerät — mit dem Einladungslink kannst du später als neues Mitglied wieder beitreten. Diese Aktion kann nicht rückgängig gemacht werden.</p>
            <Button variant="danger" type="button" disabled={leaving} onClick={() => void handleLeaveGroup()}>
              {leaving ? 'Wird verlassen …' : 'Ja, Gruppe verlassen'}
            </Button>{' '}
            <Button variant="secondary" type="button" disabled={leaving} onClick={() => setConfirmingLeave(false)}>Abbrechen</Button>
          </div>
        )}
        {isAdmin && memberDeleteId && pendingDeleteMember && (
          <div className="danger member-delete-confirmation" role="alertdialog" aria-labelledby="member-delete-heading">
            {memberDeleteStage === 1 ? (
              <>
                <h3 id="member-delete-heading">Mitglied wirklich löschen?</h3>
                <p><strong>{pendingDeleteLabel}</strong> wird aus dieser Gruppe entfernt. Die Gerätezuordnungen, Adminrechte, Mitbring-Zuweisungen und Umfrageantworten dieses Mitglieds werden gelöscht. Bereits abgeschlossene Einkaufsaktionen bleiben als historische Angaben erhalten. Diese Aktion kann nicht rückgängig gemacht werden.</p>
                <Button variant="primary" type="button" onClick={() => setMemberDeleteStage(2)}>Weiter zur zweiten Bestätigung</Button>{' '}
                <Button variant="secondary" type="button" onClick={() => setMemberDeleteId(null)}>Abbrechen</Button>
              </>
            ) : (
              <>
                <h3 id="member-delete-heading">Löschen endgültig bestätigen</h3>
                <p>Gib zur Bestätigung den Namen <strong>{pendingDeleteLabel}</strong> exakt ein.</p>
                <label htmlFor="member-delete-name">Name des Mitglieds</label>
                <input id="member-delete-name" value={memberDeleteName} onChange={(event) => setMemberDeleteName(event.target.value)} autoComplete="off" />
                <Button variant="danger" type="button" disabled={memberDeleting || memberDeleteName.trim() !== pendingDeleteLabel} onClick={() => void handleDeleteMember()}>
                  {memberDeleting ? 'Wird gelöscht …' : 'Unwiderruflich löschen'}
                </Button>{' '}
                <Button variant="secondary" type="button" disabled={memberDeleting} onClick={() => { setMemberDeleteStage(1); setMemberDeleteName(''); }}>Zurück</Button>{' '}
                <Button variant="secondary" type="button" disabled={memberDeleting} onClick={() => setMemberDeleteId(null)}>Abbrechen</Button>
              </>
            )}
          </div>
        )}
        {isAdmin && memberReleaseId && pendingReleaseMember && (
          <div className="danger member-release-confirmation" role="alertdialog" aria-labelledby="member-release-heading">
            <h3 id="member-release-heading">Gast-Verknüpfung wirklich trennen?</h3>
            <p><strong>{pendingReleaseLabel}</strong> wird wieder freier Gast: Die Gerätezuordnung wird entfernt, Name und bisherige Daten bleiben am Mitgliedseintrag erhalten. Die betroffene Person erhält beim nächsten Öffnen des Einladungslinks eine neue eigene Mitgliedschaft.</p>
            <Button variant="danger" type="button" onClick={() => void handleReleaseMember()}>Verknüpfung trennen & Gast freigeben</Button>{' '}
            <Button variant="secondary" type="button" onClick={() => setMemberReleaseId(null)}>Abbrechen</Button>
          </div>
        )}
        {isAdmin && (
          <form className="recovery-form" onSubmit={(event) => {
            event.preventDefault();
            const uid = recoveryUid.trim();
            if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !recoveryMemberId) {
              setError('Bitte gib eine gültige Firebase-UID ein und wähle ein Mitglied aus.');
              return;
            }
            void runSave(async () => {
              await repositories.members.assignIdentity(uid, recoveryMemberId);
              setRecoveryUid('');
              setRecoveryMemberId('');
              setError('Zugang wurde dem ausgewählten Gruppenmitglied zugeordnet.');
            });
          }}>
            <h3>Verlorenen Zugang wiederherstellen</h3>
            <p>Der Nutzer kann seine Geräte-ID bereits auf der Startseite anzeigen und Dir vor dem Beitritt schicken. Du kannst sie hier vorab einer bestehenden Mitgliedschaft zuordnen. Beim anschließenden Öffnen des Einladungslinks wird diese Mitgliedschaft direkt verwendet.</p>
            <label htmlFor="recovery-uid">Firebase-UID des neuen Zugangs</label>
            <input id="recovery-uid" value={recoveryUid} onChange={event => setRecoveryUid(event.target.value)} required />
            <label htmlFor="recovery-member">Bestehendes Gruppenmitglied</label>
            <select id="recovery-member" value={recoveryMemberId} onChange={event => setRecoveryMemberId(event.target.value)} required>
              <option value="">Mitglied auswählen</option>
              {memberEntries.map(([id, person]) => <option key={id} value={id}>{person.displayName || 'Ohne Namen'}</option>)}
            </select>
            <Button variant="primary" type="submit" disabled={!recoveryUid.trim() || !recoveryMemberId}>Zugang zuordnen</Button>
          </form>
        )}
        {isAdmin && (
          <form className="alias-form" onSubmit={(event) => {
            event.preventDefault();
            const name = aliasName.trim();
            if (!name) return;
            void runSave(async () => {
              await repositories.members.createAlias(crypto.randomUUID(), name);
              setAliasName('');
            });
          }}>
            <h3 id="alias-name-heading">Person ohne eigenes Konto hinzufügen</h3>
            <input id="alias-name" aria-labelledby="alias-name-heading" value={aliasName} maxLength={LIMITS.displayNameMaxLength} onChange={(event) => setAliasName(event.target.value)} placeholder="z. B. Kind oder Gast" />
            <Button variant="primary" type="submit" disabled={!aliasName.trim()}>Person hinzufügen</Button>
          </form>
        )}
      </details></section>
          <section className="panel settings-panel" aria-labelledby="export-heading">
        <details className="category-section"><summary className="category-summary"><h2 id="export-heading">💾 Sicherung</h2><DisclosureToggle /></summary>
        <p>
          Lade alle Daten dieser Gruppe als JSON-Datei herunter — zum
          Sichern oder um sie auf der Startseite in eine neue Gruppe zu
          importieren.
        </p>
        <Button variant="primary" type="button" onClick={() => void handleExportGroup()}>
          Gruppe exportieren (JSON)
        </Button>
        {exportMessage && <p aria-live="polite">{exportMessage}</p>}
      </details></section>
          {isAdmin && (
            <section className="panel settings-panel" aria-labelledby="archive-heading">
              <details className="category-section">
                <summary className="category-summary">
                  <h2 id="archive-heading">
                    🗄️ Gruppe {isArchived ? 'aktivieren' : 'archivieren'}
                  </h2>
                  <DisclosureToggle />
                </summary>
                <p>
                  {isArchived
                    ? 'Die Gruppe wird wieder oben auf der Startseite angezeigt.'
                    : 'Die Gruppe bleibt für alle Mitglieder geöffnet, wird auf der Startseite aber in die archivierte Liste verschoben.'}
                </p>
                {confirmingArchive ? (
                  <div role="alertdialog" aria-label="Archivieren bestätigen">
                    <p>
                      {isArchived
                        ? 'Gruppe wirklich wieder aktivieren?'
                        : 'Gruppe wirklich archivieren?'}
                    </p>
                    <Button
                      variant="primary"
                      type="button"
                      onClick={() => void handleArchiveToggle()}
                      disabled={archiving}
                    >
                      {archiving
                        ? 'Wird gespeichert …'
                        : isArchived
                          ? 'Ja, wieder aktivieren'
                          : 'Ja, archivieren'}
                    </Button>{' '}
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={() => setConfirmingArchive(false)}
                      disabled={archiving}
                    >
                      Abbrechen
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant={isArchived ? 'primary' : 'secondary'}
                    type="button"
                    onClick={() => setConfirmingArchive(true)}
                  >
                    {isArchived ? 'Gruppe aktivieren' : 'Gruppe archivieren'}
                  </Button>
                )}
              </details>
            </section>
          )}
          {isAdmin && (
            <section className="panel danger settings-panel" aria-labelledby="delete-heading">
              <details className="category-section"><summary className="category-summary"><h2 id="delete-heading">🗑️ Gruppe löschen</h2><DisclosureToggle /></summary>
                <p>
                  Das Löschen entfernt diese Gruppe unwiderruflich für alle, die
                  den Link haben.
                </p>
                {confirmingDelete ? (
                  <div role="alertdialog" aria-label="Löschen bestätigen">
                    <p>Gruppe wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden.</p>
                    <Button variant="danger" type="button" onClick={() => void handleDeleteGroup()} disabled={deleting}>
                      Ja, löschen
                    </Button>{' '}
                    <Button variant="secondary" type="button" onClick={() => setConfirmingDelete(false)} disabled={deleting}>
                      Abbrechen
                    </Button>
                  </div>
                ) : (
                  <Button variant="danger" type="button" onClick={() => setConfirmingDelete(true)}>
                    Gruppe löschen
                  </Button>
                )}
              </details></section>
          )}
        </>
      )}

      

      

      

      
    </main>
  );
}
