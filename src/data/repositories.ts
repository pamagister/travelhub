/**
 * Repository interfaces and the low-level database port (Phase 3,
 * P3-W01; §5/§8).
 *
 * The UI talks only to these repositories; it never imports
 * `firebase/database`. `GroupDatabase` is the small port the RTDB
 * adapters (`rtdb.ts`) depend on: path-addressed `set`/`update`/`remove`,
 * one-shot `once` reads and `onValue` subscriptions delivering raw
 * (`unknown`) snapshots. The production implementation wraps the
 * Firebase SDK; tests substitute an in-memory fake implementing the
 * same port, which proves the adapters' per-record write behaviour
 * without any network.
 *
 * Write contract (§8, "written per-record, never whole-document
 * overwrites"): setters normally write only their own leaf/record path.
 * Atomic group-root updates are reserved for group creation/deletion,
 * membership and guest admission, and coupled money/audit mutations.
 */

import type {
  BookingLogEntry,
  CreateGroupInput,
  Expense,
  ExpenseSettlement,
  Group,
  GroupInfo,
  JoinOptions,
  ManualItem,
  ManualItemInput,
  Member,
  Plan,
  PlanSelections,
  ShoppingOverride,
  ShoppingState,
  ShoppingStateEntry,
  SurveyResponses,
  SurveyDiet,
  SurveyDietaryFlag,
  DrinkPreference,
  DishVote,
  TripParams,
  Unsubscribe,
} from './models';
import type { SelectionBucket } from './paths';
import type {
  GroupExportEnvelope,
  ImportGroupResult,
} from './exportImport';

/**
 * Minimal path-addressed database port used by the RTDB adapters.
 * Paths are RTDB-style (`groups/{groupId}/params/personen`); `null` /
 * `undefined` snapshot values mean "node does not exist".
 */
export interface GroupDatabase {
  /** Write one value at exactly `path` (`null` deletes, as in RTDB). */
  set(path: string, value: unknown): Promise<void>;
  /**
   * One atomic multi-path update at `path`: each key of `updates` is a
   * relative leaf path below `path`. Multi-record updates are used only
   * for explicit atomic group creation and membership operations.
   */
  update(path: string, updates: Record<string, unknown>): Promise<void>;
  /** Remove the subtree at `path`. */
  remove(path: string): Promise<void>;
  /** One-shot read of the raw value at `path` (`null` when missing). */
  once(path: string): Promise<unknown>;
  /**
   * Subscribe to the raw value at `path`; the callback fires immediately
   * with the current value and on every change below `path`.
   */
  onValue(path: string, callback: (value: unknown) => void): Unsubscribe;
}

/** Group identity + trip params (`info/` and `params/` namespaces). */
export interface GroupRepository {
  readonly groupId: string;
  subscribeInfo(callback: (info: GroupInfo | null) => void): Unsubscribe;
  subscribeParams(callback: (params: TripParams) => void): Unsubscribe;
  /** Combined info+params snapshot for the group screen. */
  subscribeGroup(callback: (group: Group) => void): Unsubscribe;
  /** Write `info/name` (+ `info/updatedAt`) only. */
  setName(name: string): Promise<void>;
  /** Write `info/description` (+ `info/updatedAt`) only; empty removes the leaf. */
  setGroupDescription(description: string): Promise<void>;
  /** Update the closed flag and rebuild the minimal pre-join guest index. */
  setJoinClosed(joinClosed: boolean): Promise<void>;
  /** Archive or reactivate the group (admin-only in database rules). */
  setArchived(archived: boolean): Promise<void>;
  /** Rebuild and publish the limited pre-join guest list and closed flag. */
  subscribeJoinOptions(callback: (options: JoinOptions) => void): Unsubscribe;
  /** Write only the `params/personen` leaf. */
  setPersonen(personen: number): Promise<void>;
  /** Write only the `params/tage` leaf. */
  setTage(tage: number): Promise<void>;
  /** Write only the `params/antialkoholiker` leaf. */
  setAntialkoholiker(antialkoholiker: number): Promise<void>;
  /** Write only the given params leaves (never the whole `params/`). */
  setParams(patch: Partial<TripParams>): Promise<void>;
  /** Delete the whole group subtree (the only whole-subtree write, D10). */
  deleteGroup(): Promise<void>;
  /**
   * Read the whole group subtree once and wrap it in a versioned
   * export envelope (P6-W02, §2 export guarantee). Rejects when the
   * group does not exist.
   */
  exportGroup(): Promise<GroupExportEnvelope>;
}

/**
 * Import a previously exported group under a NEW random group ID
 * (P6-W02). Implemented by `importGroupWith` in `rtdb.ts`; input is
 * the parsed export envelope (unknown JSON, validated/sanitized
 * there) and the result carries the new group ID plus its name.
 */
export interface GroupImporter {
  importGroup(input: unknown): Promise<ImportGroupResult>;
}

/**
 * Create a brand-new group. Implemented by the adapter factory in
 * `rtdb.ts` (`createGroupWith`); the generated/provided ID is returned.
 */
export interface GroupCreator {
  createGroup(input: CreateGroupInput): Promise<string>;
}

/** Planning inputs: trip params + `selections/` buckets (§8, D2). */
export interface PlanRepository {
  readonly groupId: string;
  subscribeSelections(
    callback: (selections: PlanSelections) => void,
  ): Unsubscribe;
  /** Combined params+selections snapshot, calc-ready. */
  subscribePlan(callback: (plan: Plan) => void): Unsubscribe;
  /** Write only `selections/{bucket}/{itemId}`. */
  setSelection(
    bucket: SelectionBucket,
    itemId: string,
    value: number,
  ): Promise<void>;
  setBreakfastCount(recipeId: string, count: number): Promise<void>;
  setSnackCount(recipeId: string, count: number): Promise<void>;
  setDinnerCount(recipeId: string, count: number): Promise<void>;
  setDrinkRounds(recipeId: string, rounds: number): Promise<void>;
  setBeverageValue(itemId: string, value: number): Promise<void>;
}

/** Per-device members (`members/{memberId}`, §8/D3). */
export interface MembersRepository {
  readonly groupId: string;
  subscribeMembers(
    callback: (members: Record<string, Member>) => void,
  ): Unsubscribe;
  /**
   * Ensure the member record exists and (when `displayName` is given)
   * carries that name. `joinedAt` is set exactly once, at creation;
   * later calls with an unchanged name perform no write at all.
   * `displayName: null` clears the stored name leaf.
   */
  upsertMember(
    memberId: string,
    displayName?: string | null,
  ): Promise<void>;
  /** Alias expressing intent at display-name edit call sites. */
  setDisplayName(memberId: string, displayName: string | null): Promise<void>;
  /** Admin-only cost weight for future expense splits; 1 is the default. */
  setCostFactor(memberId: string, costFactor: number): Promise<void>;
  /** Register a new UID mapping without overwriting an established identity. */
  registerIdentity(uid: string, memberId: string): Promise<void>;
  /** Remove a fresh identity mapping that has no member record yet. */
  unregisterIdentity(uid: string, memberId: string): Promise<void>;
  /** Create a named member for a fresh device in an open group. */
  joinAsNew(uid: string, memberId: string, displayName: string): Promise<void>;
  /**
   * Map a fresh UID to a free named guest and consume that guest, as two
   * sequential writes (mapping first) — the security rules bind the
   * member/guest leaves via the pre-write mapping, so one atomic
   * multi-location update is denied (see `rtdb.ts`).
   */
  claimGuest(uid: string, guestId: string, displayName: string): Promise<void>;
  findMemberId(uid: string): Promise<string | null>;
  /** Subscribe to mapping changes so an admin recovery is applied immediately. */
  subscribeIdentity(uid: string, callback: (memberId: string | null) => void): Unsubscribe;
  /** Admin-only operation: attach a new Firebase UID to an existing member. */
  assignIdentity(uid: string, memberId: string): Promise<void>;
  /** Admin-only removal of a member, its UID mappings, roles, bring-list assignments and survey answers. */
  deleteMember(memberId: string, currentMemberId: string): Promise<void>;
  /**
   * Self-service leave: remove the caller's own membership with the same
   * cleanup as {@link deleteMember} (member record, survey answers,
   * bring-list assignments, admin flag/count, UID mappings). Rejects
   * leaving on behalf of someone else and leaving as the last administrator.
   */
  leaveGroup(memberId: string, currentMemberId: string): Promise<void>;
  createAlias(memberId: string, displayName: string): Promise<void>;
  /**
   * Self-service guest claim (#59): remap `uid` from the auto-created
   * placeholder member to a free guest alias, clear its `isAlias` flag,
   * mark `wasAlias`, and delete the placeholder (two sequential writes,
   * like {@link claimGuest}).
   */
  claimAlias(uid: string, placeholderMemberId: string, aliasMemberId: string): Promise<void>;
  /**
   * Admin-only inverse of {@link claimAlias}: remove every UID mapping
   * to a former guest and restore it to a free alias (`isAlias`).
   */
  releaseAlias(memberId: string): Promise<void>;
  /**
   * Admin-only rename of a free guest alias that has not been claimed by
   * a real user yet. Updates the member display name and the pre-join
   * guest index atomically so the picker cannot show a stale name.
   * Rejects claimed guests (`isAlias !== true`) and aliases that are
   * still mapped to a Firebase UID.
   */
  renameGuestAlias(memberId: string, displayName: string): Promise<void>;
  /** All UID -> member mappings (member-only read); lets the UI tell free guests from pre-assigned ones. */
  subscribeUidMembers(callback: (uidMembers: Record<string, string>) => void): Unsubscribe;
  setAdmin(memberId: string, enabled: boolean): Promise<void>;
  subscribeAdmins(callback: (admins: Record<string, boolean>) => void): Unsubscribe;
}

/** Shared bring-list items and contributions. */
export interface BringItemsRepository {
  readonly groupId: string;
  subscribeBringItems(callback: (items: Record<string, import('./models').BringItem>) => void): Unsubscribe;
  createBringItem(item: Omit<import('./models').BringItem, 'assignments'>): Promise<void>;
  setBringItemActive(itemId: string, active: boolean): Promise<void>;
  setBringAssignment(itemId: string, memberId: string, quantity: number | null): Promise<void>;
}

/** Manual extra items (`manualItems/{itemId}`, §8). */
export interface ManualItemsRepository {
  readonly groupId: string;
  subscribeManualItems(
    callback: (items: Record<string, ManualItem>) => void,
  ): Unsubscribe;
  /** Write only the one `manualItems/{id}` record. */
  upsertManualItem(item: ManualItemInput): Promise<void>;
  /** Remove only the one `manualItems/{id}` record. */
  deleteManualItem(itemId: string): Promise<void>;
}

/** Shopping checkoffs (`shoppingState/{itemKey}`, §8). */
export interface ShoppingStateRepository {
  readonly groupId: string;
  subscribeShoppingState(
    callback: (state: ShoppingState) => void,
  ): Unsubscribe;
  /**
   * Write only the one `shoppingState/{itemKey}` record; `null` removes
   * that record (the item returns to the derived default: unchecked).
   */
  setShoppingState(
    itemKey: string,
    entry: ShoppingStateEntry | null,
  ): Promise<void>;
  /** Convenience for the Phase 5 checkoff UI: completed + attribution. */
  setCompleted(
    itemKey: string,
    completed: boolean,
    attribution?: { memberId?: string; displayName?: string; at?: number },
  ): Promise<void>;
}

/**
 * Personal survey answers (`survey/{memberId}`, sparse leaf maps).
 * Each setter writes only its own leaf; `null` removes it (neutral /
 * unanswered again). Members may write only their own entry (rules).
 */
export interface SurveyRepository {
  readonly groupId: string;
  /** Subscribe to all raw survey responses, parsed into safe records. */
  subscribeSurvey(
    callback: (responses: SurveyResponses) => void,
  ): Unsubscribe;
  /** Write or clear the own diet leaf (`null` removes it). */
  setDiet(memberId: string, diet: SurveyDiet | null): Promise<void>;
  /** Write or clear one optional dietary flag (`false` removes it). */
  setDietaryFlag(
    memberId: string,
    flag: SurveyDietaryFlag,
    value: boolean,
  ): Promise<void>;
  /** Write or clear one beverage preference leaf (`null` removes it). */
  setBeveragePreference(
    memberId: string,
    beverageKey: string,
    preference: DrinkPreference | null,
  ): Promise<void>;
  /** Write or clear one dish vote leaf (`null` removes it). */
  setDishVote(
    memberId: string,
    recipeId: string,
    vote: DishVote | null,
  ): Promise<void>;
}

/** Per-item generated-list overrides (`shoppingOverrides/{itemKey}`, D9). */
export interface ShoppingOverridesRepository {
  readonly groupId: string;
  subscribeShoppingOverrides(
    callback: (overrides: Record<string, ShoppingOverride>) => void,
  ): Unsubscribe;
  /** Write only the `vorcrewQty` leaf of the one override record. */
  setVorcrewQty(itemKey: string, vorcrewQty: number): Promise<void>;
  /** Write only the `excluded` leaf of the one override record. */
  setExcluded(itemKey: string, excluded: boolean): Promise<void>;
  /** Write only the given leaves of the one override record. */
  setOverride(
    itemKey: string,
    patch: Partial<ShoppingOverride>,
  ): Promise<void>;
  /**
   * Remove the `vorcrewQty` leaf of every override record in one
   * atomic multi-path update (handover trash reset). `excluded`
   * flags are preserved. Optional in the interface so existing test
   * fakes stay valid; callers fall back to per-item writes.
   */
  clearAllVorcrewQuantities?(): Promise<void>;
}

/**
 * Shared cash (Gruppenkasse): expenses, compensation settlements and the
 * append-only booking log. Every money mutation writes its record
 * AND its log entry in ONE atomic multi-path update at the group
 * root, so a booking can never exist without its audit entry (or
 * vice versa) — the log stays trustworthy even for deletions.
 */
export interface ExpensesRepository {
  readonly groupId: string;
  subscribeExpenses(callback: (expenses: Record<string, Expense>) => void): Unsubscribe;
  subscribeSettlements(
    callback: (settlements: Record<string, ExpenseSettlement>) => void,
  ): Unsubscribe;
  subscribeBookingLog(
    callback: (entries: Record<string, BookingLogEntry>) => void,
  ): Unsubscribe;
  /**
   * Create or replace one expense together with its log entry
   * (`expense-created` / `expense-updated`). Rejects records that
   * break the money invariants (shares not summing to the total,
   * non-positive amounts, invalid dates, …).
   */
  saveExpense(expense: Expense, log: BookingLogEntry): Promise<void>;
  /** Delete one expense together with its `expense-deleted` log entry. */
  deleteExpense(expense: Expense, log: BookingLogEntry): Promise<void>;
  /** Create one settlement together with its `settlement-created` log entry. */
  saveSettlement(settlement: ExpenseSettlement, log: BookingLogEntry): Promise<void>;
  /** Delete one settlement together with its `settlement-deleted` log entry. */
  deleteSettlement(settlement: ExpenseSettlement, log: BookingLogEntry): Promise<void>;
}

/** All per-group repositories bound to one database port + group ID. */
export interface GroupRepositories {
  group: GroupRepository;
  plan: PlanRepository;
  members: MembersRepository;
  manualItems: ManualItemsRepository;
  shoppingState: ShoppingStateRepository;
  shoppingOverrides: ShoppingOverridesRepository;
  bringItems: BringItemsRepository;
  survey: SurveyRepository;
  expenses: ExpensesRepository;
}
