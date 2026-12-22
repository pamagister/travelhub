/**
 * Realtime Database adapters for the repository interfaces (P3-W01; §5/§8).
 *
 * `RtdbGroupDatabase` is the production `GroupDatabase` port backed by
 * the Firebase JS SDK (`firebase/database`); the `Rtdb*Repository`
 * classes are adapters that depend only on the port, so tests can drive
 * them against an in-memory fake with no network.
 *
 * Write discipline (§8): every setter writes exactly its own leaf or
 * record path. Multi-leaf writes happen only as one `update()` call:
 * ordinary updates stay within a record, while specific membership
 * transactions use the group root. Setters sanitize values into
 * the ranges the security rules enforce before writing.
 *
 * Deliberate multi-location exceptions, all one atomic `update()` at
 * the group root: member deletion (no dangling references, see
 * `deleteMember`), fresh-device admission (named open joins or direct
 * guest claims), free-guest index maintenance, every Gruppenkasse mutation
 * (expense/settlement record + its append-only booking-log entry in
 * the same update, so money and audit trail can never diverge), and
 * guest claiming/releasing (#59: UID remap + alias flags + placeholder
 * removal in a single commit, so a guest can never end up claimed by
 * two devices).
 */

import {
  get as rtdbGet,
  onValue as rtdbOnValue,
  ref,
  remove as rtdbRemove,
  set as rtdbSet,
  update as rtdbUpdate,
  type Database,
} from 'firebase/database';

import { isValidDateKey } from '../calc/expenses';
import { generateGroupId, isValidGroupId } from './groupId';
import {
  LIMITS,
  SCHEMA_VERSION,
  type BookingLogEntry,
  type CreateGroupInput,
  type Expense,
  type ExpenseSettlement,
  type GroupInfo,
  type JoinOptions,
  type ManualItemInput,
  type Member,
  type BringItem,
  type ShoppingOverride,
  type ShoppingStateEntry,
  type SurveyResponses,
  type SurveyDiet,
  type SurveyDietaryFlag,
  type DishVote,
  type DrinkPreference,
  type TripParams,
  type Unsubscribe,
} from './models';
import {
  parseBookingLog,
  parseExpenseSettlements,
  parseExpenses,
  parseGroupInfo,
  parseManualItems,
  parseMember,
  parseMembers,
  parsePlan,
  parseSelections,
  parseShoppingOverrides,
  parseSurveyResponses,
  parseShoppingState,
  parseTripParams,
} from './parsers';
import {
  createGroupExportEnvelope,
  flattenLeaves,
  parseGroupExportJson,
  sanitizeGroupExport,
  validateGroupExportEnvelope,
  type GroupExportEnvelope,
  type ImportGroupResult,
} from './exportImport';
import {
  assertPathSegment,
  bookingLogPath,
  expensesPath,
  groupInfoPath,
  joinOptionsPath,
  groupParamsPath,
  groupPath,
  manualItemPath,
  manualItemsPath,
  bringItemPath,
  bringItemsPath,
  memberPath,
  membersPath,
  selectionPath,
  selectionsPath,
  settlementsPath,
  surveyBeveragePath,
  surveyDietPath,
  surveyDietaryFlagPath,
  surveyDishVotePath,
  surveyPath,
  shoppingOverrideItemPath,
  shoppingOverridesPath,
  shoppingStateItemPath,
  shoppingStatePath,
  tripParamPath,
  type SelectionBucket,
} from './paths';
import type {
  GroupDatabase,
  GroupCreator,
  GroupImporter,
  GroupRepositories,
  GroupRepository,
  BringItemsRepository,
  ExpensesRepository,
  ManualItemsRepository,
  MembersRepository,
  PlanRepository,
  ShoppingOverridesRepository,
  ShoppingStateRepository,
  SurveyRepository,
} from './repositories';

/* ------------------------------------------------------------------ */
/* Sanitizers (write-side, mirror the rules ranges)                    */
/* ------------------------------------------------------------------ */

function requireFinite(value: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number`);
  }
  return value;
}

function sanitizeIntInRange(
  value: number,
  range: { min: number; max: number },
  label: string,
): number {
  const rounded = Math.round(requireFinite(value, label));
  return Math.min(range.max, Math.max(range.min, rounded));
}

function sanitizeNonNegative(value: number, label: string): number {
  return Math.max(0, requireFinite(value, label));
}

function sanitizeCount(value: number, label: string): number {
  const count = sanitizeNonNegative(value, label);
  return Math.min(count, LIMITS.selectionCount.max);
}

function sanitizeGroupName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new RangeError('Group name must not be empty');
  }
  if (trimmed.length > LIMITS.groupNameMaxLength) {
    throw new RangeError(
      `Group name must be at most ${LIMITS.groupNameMaxLength} characters`,
    );
  }
  return trimmed;
}

/** Trim + cap a group description; empty means "no description" (`null`). */
function sanitizeGroupDescription(description: string): string | null {
  const trimmed = description.trim().slice(0, LIMITS.groupDescriptionMaxLength);
  return trimmed ? trimmed : null;
}

/** Trim + cap a display name; empty result means "no name" (`null`). */
function sanitizeDisplayName(name: string): string | null {
  const trimmed = name.trim().slice(0, LIMITS.displayNameMaxLength);
  return trimmed ? trimmed : null;
}

function requireDisplayName(name: string): string {
  if (typeof name !== 'string') {
    throw new TypeError('Display name must be a string');
  }
  const trimmed = name.trim();
  if (!trimmed) {
    throw new RangeError('Display name must not be empty');
  }
  if (trimmed.length > LIMITS.displayNameMaxLength) {
    throw new RangeError(
      `Display name must be at most ${LIMITS.displayNameMaxLength} characters`,
    );
  }
  return trimmed;
}

/* ------------------------------------------------------------------ */
/* Survey sanitizers: the enums are the rules contract; invalid values */
/* are rejected rather than silently stored as a different answer.     */
/* ------------------------------------------------------------------ */

const SURVEY_DIETS: ReadonlySet<string> = new Set(['all', 'vegetarian', 'vegan']);
const SURVEY_DIETARY_FLAGS: ReadonlySet<string> = new Set([
  'lactoseFree',
  'glutenFree',
  'nutAllergy',
]);
const SURVEY_DRINK_PREFERENCES: ReadonlySet<string> = new Set([
  'little',
  'medium',
  'much',
]);
const SURVEY_DISH_VOTES: ReadonlySet<string> = new Set(['prefer', 'veto']);

function sanitizeSurveyDiet(
  diet: SurveyDiet | null,
): SurveyDiet | null {
  if (diet === null) return null;
  if (typeof diet !== 'string' || !SURVEY_DIETS.has(diet)) {
    throw new RangeError('Invalid survey diet');
  }
  return diet;
}

function sanitizeDietaryFlag(flag: SurveyDietaryFlag): SurveyDietaryFlag {
  if (typeof flag !== 'string' || !SURVEY_DIETARY_FLAGS.has(flag)) {
    throw new RangeError('Invalid survey dietary flag');
  }
  return flag;
}

function sanitizeDrinkPreference(
  preference: DrinkPreference | null,
): DrinkPreference | null {
  if (preference === null) return null;
  if (
    typeof preference !== 'string' ||
    !SURVEY_DRINK_PREFERENCES.has(preference)
  ) {
    throw new RangeError('Invalid drink preference');
  }
  return preference;
}

function sanitizeDishVote(vote: DishVote | null): DishVote | null {
  if (vote === null) return null;
  if (typeof vote !== 'string' || !SURVEY_DISH_VOTES.has(vote)) {
    throw new RangeError('Invalid dish vote');
  }
  return vote;
}

/* ------------------------------------------------------------------ */
/* Gruppenkasse sanitizers: refuse to write money records that break    */
/* the invariants the parsers and rules rely on. Throwing here is    */
/* deliberate — a silently "repaired" amount would falsify balances. */
/* ------------------------------------------------------------------ */

function sanitizeCentsAmount(value: number, label: string): number {
  const cents = requireFinite(value, label);
  if (
    !Number.isInteger(cents) ||
    cents < LIMITS.expenseAmountCents.min ||
    cents > LIMITS.expenseAmountCents.max
  ) {
    throw new RangeError(
      `${label} must be integer cents between ${LIMITS.expenseAmountCents.min} and ${LIMITS.expenseAmountCents.max}`,
    );
  }
  return cents;
}

function sanitizeMoneyName(value: string, label: string): string {
  const clean = value.trim().slice(0, LIMITS.expenseNameMaxLength);
  if (!clean) {
    throw new RangeError(`${label} must not be empty`);
  }
  return clean;
}

function sanitizeExpenseRecord(expense: Expense): Record<string, unknown> {
  assertPathSegment(expense.id, 'expense ID');
  assertPathSegment(expense.payerId, 'payer ID');
  assertPathSegment(expense.createdBy, 'createdBy ID');
  assertPathSegment(expense.updatedBy, 'updatedBy ID');
  const amountCents = sanitizeCentsAmount(expense.amountCents, 'Expense amount');
  const category = expense.category.trim();
  if (!category || category.length > LIMITS.expenseCategoryMaxLength) {
    throw new RangeError('Expense category is missing or too long');
  }
  if (!isValidDateKey(expense.date)) {
    throw new RangeError(`Invalid expense date: ${JSON.stringify(expense.date)}`);
  }
  const participantIds = Object.keys(expense.shares);
  if (participantIds.length === 0) {
    throw new RangeError('Expense needs at least one participant');
  }
  const shares: Record<string, number> = {};
  let sharesTotal = 0;
  for (const personId of participantIds) {
    assertPathSegment(personId, 'participant ID');
    const cents = expense.shares[personId]!;
    if (!Number.isInteger(cents) || cents < 0 || cents > LIMITS.expenseAmountCents.max) {
      throw new RangeError(`Invalid share for participant ${personId}`);
    }
    shares[personId] = cents;
    sharesTotal += cents;
  }
  if (sharesTotal !== amountCents) {
    throw new RangeError(
      `Expense shares (${sharesTotal}) must sum exactly to the total (${amountCents})`,
    );
  }
  const names: Record<string, string> = {};
  for (const personId of [expense.payerId, ...participantIds]) {
    const snapshot = expense.names[personId];
    if (snapshot === undefined) {
      throw new RangeError(`Missing name snapshot for ${personId}`);
    }
    names[personId] = sanitizeMoneyName(snapshot, `Name snapshot for ${personId}`);
  }
  const record: Record<string, unknown> = {
    amountCents,
    category,
    date: expense.date,
    payerId: expense.payerId,
    shares,
    names,
    createdBy: expense.createdBy,
    createdByName: sanitizeMoneyName(expense.createdByName, 'createdByName'),
    createdAt: Math.round(sanitizeNonNegative(expense.createdAt, 'expense createdAt')),
    updatedBy: expense.updatedBy,
    updatedByName: sanitizeMoneyName(expense.updatedByName, 'updatedByName'),
    updatedAt: Math.round(sanitizeNonNegative(expense.updatedAt, 'expense updatedAt')),
  };
  const description = (expense.description ?? '').trim();
  if (description.length > LIMITS.expenseDescriptionMaxLength) {
    throw new RangeError('Expense description is too long');
  }
  if (description) {
    record.description = description;
  }
  return record;
}

function sanitizeSettlementRecord(settlement: ExpenseSettlement): Record<string, unknown> {
  assertPathSegment(settlement.id, 'settlement ID');
  assertPathSegment(settlement.fromId, 'settlement from ID');
  assertPathSegment(settlement.toId, 'settlement to ID');
  assertPathSegment(settlement.createdBy, 'createdBy ID');
  if (settlement.fromId === settlement.toId) {
    throw new RangeError('Settlement must involve two different people');
  }
  const amountCents = sanitizeCentsAmount(settlement.amountCents, 'Settlement amount');
  if (!isValidDateKey(settlement.date)) {
    throw new RangeError(`Invalid settlement date: ${JSON.stringify(settlement.date)}`);
  }
  return {
    fromId: settlement.fromId,
    toId: settlement.toId,
    amountCents,
    date: settlement.date,
    fromName: sanitizeMoneyName(settlement.fromName, 'fromName'),
    toName: sanitizeMoneyName(settlement.toName, 'toName'),
    createdBy: settlement.createdBy,
    createdByName: sanitizeMoneyName(settlement.createdByName, 'createdByName'),
    createdAt: Math.round(sanitizeNonNegative(settlement.createdAt, 'settlement createdAt')),
  };
}

const BOOKING_LOG_KINDS = new Set<string>([
  'expense-created',
  'expense-updated',
  'expense-deleted',
  'settlement-created',
  'settlement-deleted',
]);

function sanitizeBookingLogRecord(entry: BookingLogEntry): Record<string, unknown> {
  assertPathSegment(entry.id, 'booking log ID');
  assertPathSegment(entry.refId, 'booking log ref ID');
  assertPathSegment(entry.actorId, 'booking log actor ID');
  if (!BOOKING_LOG_KINDS.has(entry.kind)) {
    throw new RangeError(`Unknown booking log kind: ${JSON.stringify(entry.kind)}`);
  }
  const amountCents = sanitizeCentsAmount(entry.amountCents, 'Booking log amount');
  if (!isValidDateKey(entry.date)) {
    throw new RangeError(`Invalid booking log date: ${JSON.stringify(entry.date)}`);
  }
  const record: Record<string, unknown> = {
    kind: entry.kind,
    refId: entry.refId,
    amountCents,
    date: entry.date,
    actorId: entry.actorId,
    actorName: sanitizeMoneyName(entry.actorName, 'booking log actorName'),
    at: Math.round(sanitizeNonNegative(entry.at, 'booking log timestamp')),
  };
  const optional = (field: 'category' | 'payerName' | 'fromName' | 'toName', value?: string): void => {
    if (value === undefined) return;
    const clean = value.trim().slice(0, LIMITS.expenseNameMaxLength);
    if (clean) record[field] = clean;
  };
  optional('category', entry.category);
  optional('payerName', entry.payerName);
  optional('fromName', entry.fromName);
  optional('toName', entry.toName);
  return record;
}

function sanitizeParams(input: {
  personen: number;
  tage: number;
  antialkoholiker: number;
}): TripParams {
  return {
    personen: sanitizeIntInRange(input.personen, LIMITS.personen, 'personen'),
    tage: sanitizeIntInRange(input.tage, LIMITS.tage, 'tage'),
    antialkoholiker: sanitizeIntInRange(
      input.antialkoholiker,
      LIMITS.antialkoholiker,
      'antialkoholiker',
    ),
  };
}

/** Combine two subscriptions, emitting only once both have fired. */
function combineLatest<A, B, R>(
  subscribeA: (callback: (value: A) => void) => Unsubscribe,
  subscribeB: (callback: (value: B) => void) => Unsubscribe,
  combine: (a: A, b: B) => R,
  callback: (value: R) => void,
): Unsubscribe {
  let latestA: A | undefined;
  let latestB: B | undefined;
  let hasA = false;
  let hasB = false;
  const emit = (): void => {
    if (hasA && hasB) {
      callback(combine(latestA as A, latestB as B));
    }
  };
  const unsubscribeA = subscribeA((value) => {
    latestA = value;
    hasA = true;
    emit();
  });
  const unsubscribeB = subscribeB((value) => {
    latestB = value;
    hasB = true;
    emit();
  });
  return () => {
    unsubscribeA();
    unsubscribeB();
  };
}

/* ------------------------------------------------------------------ */
/* Production GroupDatabase backed by the Firebase SDK                 */
/* ------------------------------------------------------------------ */

/** `GroupDatabase` implementation over a Firebase Realtime Database. */
export class RtdbGroupDatabase implements GroupDatabase {
  constructor(private readonly database: Database) {}

  async set(path: string, value: unknown): Promise<void> {
    await rtdbSet(ref(this.database, path), value);
  }

  async update(
    path: string,
    updates: Record<string, unknown>,
  ): Promise<void> {
    const defined: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined) {
        defined[key] = value;
      }
    }
    if (Object.keys(defined).length === 0) {
      return;
    }
    await rtdbUpdate(ref(this.database, path), defined);
  }

  async remove(path: string): Promise<void> {
    await rtdbRemove(ref(this.database, path));
  }

  async once(path: string): Promise<unknown> {
    const snapshot = await rtdbGet(ref(this.database, path));
    return snapshot.val() as unknown;
  }

  onValue(path: string, callback: (value: unknown) => void): Unsubscribe {
    return rtdbOnValue(ref(this.database, path), (snapshot) => {
      callback(snapshot.val() as unknown);
    });
  }
}

/* ------------------------------------------------------------------ */
/* Group creation (the one atomic root write, P3-W02)                  */
/* ------------------------------------------------------------------ */

export interface CreateGroupOptions {
  /** Explicit ID (tests / restorations); must be well-formed. */
  groupId?: string;
  /** Clock override for deterministic tests. */
  now?: number;
  /** ID generator override for deterministic tests. */
  generateId?: () => string;
  /** Authenticated Firebase UID of the initial group administrator. */
  ownerUid?: string;
  ownerMemberId?: string;
}

/**
 * Create a group with ONE atomic `update()` at `groups/{groupId}`
 * carrying the initial `info/` and `params/` leaves:
 *
 * ```
 * groups/{groupId}            <- update() here, exactly once
 *   info/name, info/description (optional), info/schemaVersion,
 *   info/createdAt, info/updatedAt
 *   params/personen, params/tage, params/antialkoholiker
 * ```
 *
 * Atomicity matters for the P3-W03 rules: the prospective group node
 * (and `info/` node) already carries every required child when the
 * `.validate` rules run, so the write passes `hasChildren` checks.
 */
export async function createGroupWith(
  db: GroupDatabase,
  input: CreateGroupInput,
  options: CreateGroupOptions = {},
): Promise<string> {
  const name = sanitizeGroupName(input.name);
  const description =
    input.description === undefined
      ? null
      : sanitizeGroupDescription(input.description);
  const params = sanitizeParams(input);
  const groupId = options.groupId ?? options.generateId?.() ?? generateGroupId();
  if (!isValidGroupId(groupId)) {
    throw new TypeError(`Invalid group ID: ${JSON.stringify(groupId)}`);
  }
  const now = options.now ?? Date.now();
  const updates: Record<string, unknown> = {
    'info/name': name,
    'info/schemaVersion': SCHEMA_VERSION,
    'info/createdAt': now,
    'info/updatedAt': now,
    'params/personen': params.personen,
    'params/tage': params.tage,
    'params/antialkoholiker': params.antialkoholiker,
    'joinOptions/ready': true,
    'joinOptions/joinClosed': false,
    'joinOptions/guests': {},
  };
  if (description !== null) {
    updates['info/description'] = description;
  }
  if (options.ownerUid) {
    const ownerMemberId = options.ownerMemberId ?? options.ownerUid;
    updates[`members/${ownerMemberId}/joinedAt`] = now;
    updates[`uidMembers/${options.ownerUid}`] = ownerMemberId;
    updates[`admins/${ownerMemberId}`] = true;
    updates['admins/_count'] = 1;
  }
  await db.update(groupPath(groupId), updates);
  return groupId;
}

/** `GroupCreator` backed by a `GroupDatabase` port. */
export function createGroupCreator(db: GroupDatabase): GroupCreator {
  return {
    createGroup: (input) => createGroupWith(db, input),
  };
}

/* ------------------------------------------------------------------ */
/* Group export / import (P6-W02, §2/§9)                               */
/* ------------------------------------------------------------------ */

export interface ExportGroupOptions {
  /** Clock override for deterministic tests. */
  now?: number;
}

/**
 * Read the whole `groups/{groupId}` subtree once and return it as a
 * versioned export envelope. Throws when the group is missing or not
 * an object (callers show a German error, never crash).
 */
export async function exportGroupWith(
  db: GroupDatabase,
  groupId: string,
  options: ExportGroupOptions = {},
): Promise<GroupExportEnvelope> {
  const subtree = await db.once(groupPath(groupId));
  return createGroupExportEnvelope(subtree, options.now);
}

export interface ImportGroupOptions {
  /** Explicit ID (tests); must be well-formed. Default: fresh random ID. */
  groupId?: string;
  /** Clock override for deterministic tests (sets `info/updatedAt`). */
  now?: number;
  /** ID generator override for deterministic tests. */
  generateId?: () => string;
  /** Authenticated Firebase UID of the importing group administrator. */
  ownerUid?: string;
  /** Stable browser-local member ID. */
  ownerMemberId?: string;
}

/**
 * Import an exported group under a NEW random group ID with ONE
 * atomic `update()` at the new group root carrying every sanitized
 * leaf (like `createGroupWith`, so the prospective node satisfies
 * the rules' `hasChildren` checks). Input may be the parsed envelope
 * or its JSON string; it is validated and sanitized by
 * `exportImport.ts` before writing. `info/createdAt` is preserved,
 * `info/updatedAt` is set to now.
 */
export async function importGroupWith(
  db: GroupDatabase,
  input: unknown,
  options: ImportGroupOptions = {},
): Promise<ImportGroupResult> {
  const envelope = validateGroupExportEnvelope(
    typeof input === 'string' ? parseGroupExportJson(input) : input,
  );
  const now = options.now ?? Date.now();
  const sanitized = sanitizeGroupExport(envelope, now);
  const groupId = options.groupId ?? options.generateId?.() ?? generateGroupId();
  if (!isValidGroupId(groupId)) {
    throw new TypeError(`Invalid group ID: ${JSON.stringify(groupId)}`);
  }
  const leaves = flattenLeaves(sanitized);
  const importedMembers =
    sanitized.members && typeof sanitized.members === 'object' && !Array.isArray(sanitized.members)
      ? sanitized.members as Record<string, unknown>
      : {};
  const importedUidMembers =
    sanitized.uidMembers && typeof sanitized.uidMembers === 'object' && !Array.isArray(sanitized.uidMembers)
      ? sanitized.uidMembers as Record<string, unknown>
      : {};
  const mappedIds = new Set(
    Object.values(importedUidMembers)
      .filter((id): id is string => typeof id === 'string'),
  );
  if (options.ownerUid) {
    mappedIds.add(options.ownerMemberId ?? options.ownerUid);
  }
  const guests: Record<string, string> = {};
  for (const [memberId, rawMember] of Object.entries(
    importedMembers,
  )) {
    if (!rawMember || typeof rawMember !== 'object' || Array.isArray(rawMember)) continue;
    const member = rawMember as Record<string, unknown>;
    if (member.isAlias === true && !mappedIds.has(memberId) && typeof member.displayName === 'string') {
      const name = sanitizeDisplayName(member.displayName);
      if (name) guests[memberId] = name;
    }
  }
  leaves['joinOptions/joinClosed'] = sanitized.info &&
    typeof sanitized.info === 'object' &&
    (sanitized.info as Record<string, unknown>).joinClosed === true;
  leaves['joinOptions/ready'] = true;
  leaves['joinOptions/guests'] = guests;
  if (options.ownerUid) {
    const ownerMemberId = options.ownerMemberId ?? options.ownerUid;
    leaves[`members/${ownerMemberId}/joinedAt`] = now;
    leaves[`uidMembers/${options.ownerUid}`] = ownerMemberId;
    leaves[`admins/${ownerMemberId}`] = true;
  }
  await db.update(groupPath(groupId), leaves);
  const info = sanitized.info as { name: string };
  return { groupId, name: info.name };
}

/** `GroupImporter` backed by a `GroupDatabase` port. */
export function createGroupImporter(db: GroupDatabase): GroupImporter {
  return {
    importGroup: (input) => importGroupWith(db, input),
  };
}

/* ------------------------------------------------------------------ */
/* Per-group repository adapters                                       */
/* ------------------------------------------------------------------ */

export class RtdbGroupRepository implements GroupRepository {
  readonly groupId: string;

  constructor(
    private readonly db: GroupDatabase,
    groupId: string,
  ) {
    // groupPath() validates the ID format.
    groupPath(groupId);
    this.groupId = groupId;
  }

  subscribeInfo(callback: (info: GroupInfo | null) => void): Unsubscribe {
    return this.db.onValue(groupInfoPath(this.groupId), (value) => {
      callback(parseGroupInfo(value));
    });
  }

  subscribeParams(callback: (params: TripParams) => void): Unsubscribe {
    return this.db.onValue(groupParamsPath(this.groupId), (value) => {
      callback(parseTripParams(value));
    });
  }

  subscribeGroup(
    callback: (group: import('./models').Group) => void,
  ): Unsubscribe {
    return combineLatest<GroupInfo | null, TripParams, import('./models').Group>(
      (cb) => this.subscribeInfo(cb),
      (cb) => this.subscribeParams(cb),
      (info, params) => ({ groupId: this.groupId, info, params }),
      callback,
    );
  }

  async setName(name: string): Promise<void> {
    const clean = sanitizeGroupName(name);
    await this.db.update(groupInfoPath(this.groupId), {
      name: clean,
      updatedAt: Date.now(),
    });
  }

  /**
   * Write only `info/description` (+ `info/updatedAt`); an empty value
   * removes the optional leaf again (groups may have no description).
   */
  async setGroupDescription(description: string): Promise<void> {
    const clean = sanitizeGroupDescription(description);
    if (clean === null) {
      await this.db.remove(`${groupInfoPath(this.groupId)}/description`);
      return;
    }
    await this.db.update(groupInfoPath(this.groupId), {
      description: clean,
      updatedAt: Date.now(),
    });
  }

  /**
   * Update the closed flag and rebuild the deliberately limited
   * pre-join index of free guests. Missing indexes fail closed until an
   * administrator explicitly initializes them.
   */
  async setJoinClosed(joinClosed: boolean): Promise<void> {
    const [rawMembers, rawUidMembers] = await Promise.all([
      this.db.once(membersPath(this.groupId)),
      this.db.once(`${groupPath(this.groupId)}/uidMembers`),
    ]);
    const members =
      rawMembers && typeof rawMembers === 'object' && !Array.isArray(rawMembers)
        ? rawMembers as Record<string, unknown>
        : {};
    const mappedIds = new Set(
      rawUidMembers && typeof rawUidMembers === 'object' && !Array.isArray(rawUidMembers)
        ? Object.values(rawUidMembers as Record<string, unknown>)
            .filter((id): id is string => typeof id === 'string')
        : [],
    );
    const guests: Record<string, string> = {};
    for (const [memberId, rawMember] of Object.entries(members)) {
      if (!rawMember || typeof rawMember !== 'object' || Array.isArray(rawMember)) continue;
      const member = rawMember as Record<string, unknown>;
      if (member.isAlias === true && !mappedIds.has(memberId) && typeof member.displayName === 'string') {
        const name = sanitizeDisplayName(member.displayName);
        if (name) guests[memberId] = name;
      }
    }
    await this.db.update(groupPath(this.groupId), {
      'info/joinClosed': joinClosed === true ? true : null,
      'info/updatedAt': Date.now(),
      'joinOptions/ready': true,
      'joinOptions/joinClosed': joinClosed === true,
      'joinOptions/guests': guests,
    });
  }

  async setArchived(archived: boolean): Promise<void> {
    await this.db.update(groupInfoPath(this.groupId), {
      archived: archived ? true : null,
      updatedAt: Date.now(),
    });
  }

  subscribeJoinOptions(callback: (options: JoinOptions) => void): Unsubscribe {
    return this.db.onValue(joinOptionsPath(this.groupId), (value) => {
      const options: JoinOptions = { ready: false, joinClosed: true, guests: {} };
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        callback(options);
        return;
      }
      const raw = value as Record<string, unknown>;
      options.ready = raw.ready === true;
      options.joinClosed = raw.ready === true ? raw.joinClosed === true : true;
      if (raw.guests && typeof raw.guests === 'object' && !Array.isArray(raw.guests)) {
        for (const [id, name] of Object.entries(raw.guests as Record<string, unknown>)) {
          if (typeof name === 'string' && name.trim()) options.guests[id] = name;
        }
      }
      callback(options);
    });
  }

  async setPersonen(personen: number): Promise<void> {
    await this.db.set(
      tripParamPath(this.groupId, 'personen'),
      sanitizeIntInRange(personen, LIMITS.personen, 'personen'),
    );
  }

  async setTage(tage: number): Promise<void> {
    await this.db.set(
      tripParamPath(this.groupId, 'tage'),
      sanitizeIntInRange(tage, LIMITS.tage, 'tage'),
    );
  }

  async setAntialkoholiker(antialkoholiker: number): Promise<void> {
    await this.db.set(
      tripParamPath(this.groupId, 'antialkoholiker'),
      sanitizeIntInRange(
        antialkoholiker,
        LIMITS.antialkoholiker,
        'antialkoholiker',
      ),
    );
  }

  async setParams(patch: Partial<TripParams>): Promise<void> {
    const updates: Record<string, unknown> = {};
    if (patch.personen !== undefined) {
      updates.personen = sanitizeIntInRange(
        patch.personen,
        LIMITS.personen,
        'personen',
      );
    }
    if (patch.tage !== undefined) {
      updates.tage = sanitizeIntInRange(patch.tage, LIMITS.tage, 'tage');
    }
    if (patch.antialkoholiker !== undefined) {
      updates.antialkoholiker = sanitizeIntInRange(
        patch.antialkoholiker,
        LIMITS.antialkoholiker,
        'antialkoholiker',
      );
    }
    if (Object.keys(updates).length > 0) {
      await this.db.update(groupParamsPath(this.groupId), updates);
    }
  }

  async deleteGroup(): Promise<void> {
    await this.db.remove(groupPath(this.groupId));
  }

  async exportGroup(): Promise<GroupExportEnvelope> {
    return exportGroupWith(this.db, this.groupId);
  }
}

export class RtdbPlanRepository implements PlanRepository {
  readonly groupId: string;

  constructor(
    private readonly db: GroupDatabase,
    groupId: string,
  ) {
    groupPath(groupId);
    this.groupId = groupId;
  }

  subscribeSelections(
    callback: (selections: import('./models').PlanSelections) => void,
  ): Unsubscribe {
    return this.db.onValue(selectionsPath(this.groupId), (value) => {
      callback(parseSelections(value));
    });
  }

  subscribePlan(callback: (plan: import('./models').Plan) => void): Unsubscribe {
    return combineLatest(
      (cb) =>
        this.db.onValue(groupParamsPath(this.groupId), (value) => cb(value)),
      (cb) =>
        this.db.onValue(selectionsPath(this.groupId), (value) => cb(value)),
      (paramsValue, selectionsValue) => parsePlan(paramsValue, selectionsValue),
      callback,
    );
  }

  async setSelection(
    bucket: SelectionBucket,
    itemId: string,
    value: number,
  ): Promise<void> {
    const sanitized =
      bucket === 'beverages'
        ? Math.min(
            sanitizeNonNegative(value, 'beverage value'),
            LIMITS.beverageValue.max,
          )
        : sanitizeCount(value, `${bucket} count`);
    await this.db.set(selectionPath(this.groupId, bucket, itemId), sanitized);
  }

  async setBreakfastCount(recipeId: string, count: number): Promise<void> {
    await this.setSelection('breakfast', recipeId, count);
  }

  async setSnackCount(recipeId: string, count: number): Promise<void> {
    await this.setSelection('snacks', recipeId, count);
  }

  async setDinnerCount(recipeId: string, count: number): Promise<void> {
    await this.setSelection('dinners', recipeId, count);
  }

  async setDrinkRounds(recipeId: string, rounds: number): Promise<void> {
    await this.setSelection('drinkRounds', recipeId, rounds);
  }

  async setBeverageValue(itemId: string, value: number): Promise<void> {
    await this.setSelection('beverages', itemId, value);
  }
}

/** True for an RTDB `PERMISSION_DENIED` rejection from the SDK. */
function isPermissionDeniedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'PERMISSION_DENIED') return true;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.toLowerCase().includes('permission denied');
}

export class RtdbMembersRepository implements MembersRepository {
  readonly groupId: string;

  constructor(
    private readonly db: GroupDatabase,
    groupId: string,
  ) {
    groupPath(groupId);
    this.groupId = groupId;
  }

  subscribeMembers(
    callback: (members: Record<string, Member>) => void,
  ): Unsubscribe {
    return this.db.onValue(membersPath(this.groupId), (value) => {
      callback(parseMembers(value));
    });
  }

  async upsertMember(
    memberId: string,
    displayName?: string | null,
  ): Promise<void> {
    const path = memberPath(this.groupId, memberId);
    // Member-only read rules (WP1): a joining user whose `uidMembers`
    // mapping was just written, but whose member record does not exist
    // yet, cannot read `members/{memberId}` — the read is denied until
    // the record is created. Treat that denial as "not existing yet"
    // and let the creation write below be judged by the write rules
    // (self-write requires `uidMembers` to point at this member, or
    // admin rights), so no group content becomes readable to
    // non-members. The local-first decorator already maps a denied
    // `once` to the cache/`null`; this covers the direct adapter.
    let existing: ReturnType<typeof parseMember>;
    try {
      existing = parseMember(await this.db.once(path));
    } catch (error) {
      if (!isPermissionDeniedError(error)) throw error;
      existing = null;
    }
    const cleanName =
      displayName === undefined
        ? undefined
        : displayName === null
          ? null
          : sanitizeDisplayName(displayName);

    if (!existing) {
      const updates: Record<string, unknown> = { joinedAt: Date.now() };
      if (typeof cleanName === 'string') {
        updates.displayName = cleanName;
      }
      await this.db.update(path, updates);
      return;
    }
    if (cleanName === undefined) {
      return;
    }
    if (cleanName === null) {
      if (existing.displayName !== undefined) {
        await this.db.set(`${path}/displayName`, null);
      }
      return;
    }
    if (existing.displayName !== cleanName) {
      await this.db.set(`${path}/displayName`, cleanName);
    }
    // joinedAt is never rewritten after creation.
  }

  async setDisplayName(memberId: string, displayName: string | null): Promise<void> {
    await this.upsertMember(memberId, displayName);
  }

  async setCostFactor(memberId: string, costFactor: number): Promise<void> {
    if (!Number.isFinite(costFactor) || costFactor < LIMITS.costFactor.min || costFactor > LIMITS.costFactor.max) throw new RangeError('Cost factor must be between 0 and 10');
    if (!parseMember(await this.db.once(memberPath(this.groupId, memberId)))) throw new Error('Cannot update a missing member');
    await this.db.set(`${memberPath(this.groupId, memberId)}/costFactor`, Math.round(costFactor * 10) / 10);
  }

  private identityPath(uid: string): string {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new TypeError('Invalid Firebase UID');
    return `groups/${this.groupId}/uidMembers/${uid}`;
  }

  async registerIdentity(uid: string, memberId: string): Promise<void> {
    if (!memberId) throw new TypeError('Member ID is required');
    const path = this.identityPath(uid);
    const existing = await this.db.once(path);
    if (typeof existing === 'string' && existing.length > 0) {
      if (existing !== memberId) throw new Error('Firebase UID is already assigned to another member');
      return;
    }
    await this.db.set(path, memberId);
  }

  async unregisterIdentity(uid: string, memberId: string): Promise<void> {
    const path = this.identityPath(uid);
    const existing = await this.db.once(path);
    if (existing !== memberId) {
      throw new Error('Firebase UID is not assigned to this member');
    }
    await this.db.remove(path);
  }

  async joinAsNew(uid: string, memberId: string, displayName: string): Promise<void> {
    const name = requireDisplayName(displayName);
    await this.registerIdentity(uid, memberId);
    try {
      await this.upsertMember(memberId, name);
    } catch (error) {
      try {
        await this.unregisterIdentity(uid, memberId);
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'Member creation failed and the new identity mapping could not be removed',
        );
      }
      throw error;
    }
  }

  async claimGuest(uid: string, guestId: string, displayName: string): Promise<void> {
    const name = requireDisplayName(displayName);
    const aliasId = assertPathSegment(guestId, 'guest member ID');
    const identityPathValue = this.identityPath(uid);
    if (await this.db.once(identityPathValue)) {
      throw new Error('This Firebase UID already belongs to a group member');
    }
    const guestName = await this.db.once(`${joinOptionsPath(this.groupId)}/guests/${aliasId}`);
    if (typeof guestName !== 'string' || !guestName.trim()) {
      throw new Error('This guest is no longer available');
    }
    // Two sequential writes, not one atomic update: the member and
    // guest-index rules bind via the pre-write `uidMembers` mapping
    // (`newData.parent()` does not see a sibling `uidMembers` leaf
    // written by the same multi-location update), while the mapping's
    // own rule is root-based. Mapping first, then the transformation +
    // guest-index consumption while the alias is still flagged.
    await this.db.set(identityPathValue, aliasId);
    await this.db.update(groupPath(this.groupId), {
      [`members/${aliasId}/displayName`]: name,
      [`members/${aliasId}/isAlias`]: null,
      [`members/${aliasId}/wasAlias`]: true,
      [`joinOptions/guests/${aliasId}`]: null,
    });
  }

  async findMemberId(uid: string): Promise<string | null> {
    const value = await this.db.once(this.identityPath(uid));
    return typeof value === 'string' && value.length > 0 ? value : null;
  }

  subscribeIdentity(uid: string, callback: (memberId: string | null) => void): Unsubscribe {
    return this.db.onValue(this.identityPath(uid), (value) => {
      callback(typeof value === 'string' && value.length > 0 ? value : null);
    });
  }

  async assignIdentity(uid: string, memberId: string): Promise<void> {
    if (!memberId) throw new TypeError('Member ID is required');
    const existingMember = await this.db.once(memberPath(this.groupId, memberId));
    if (!existingMember || typeof existingMember !== 'object') {
      throw new Error('Cannot assign an identity to a missing member');
    }
    await this.db.set(this.identityPath(uid), memberId);
  }

  async deleteMember(memberId: string, currentMemberId: string): Promise<void> {
    if (!memberId) throw new TypeError('Member ID is required');
    if (memberId === currentMemberId) {
      throw new Error('You cannot delete your own group membership');
    }
    await this.removeMember(memberId, {
      lastAdminError: 'The last group administrator cannot be deleted',
      unlinkInSameUpdate: true,
    });
  }

  async leaveGroup(memberId: string, currentMemberId: string): Promise<void> {
    if (!memberId) throw new TypeError('Member ID is required');
    if (memberId !== currentMemberId) {
      throw new Error('You can only leave the group with your own membership');
    }
    const mappedUids = await this.removeMember(memberId, {
      lastAdminError: 'The last group administrator cannot leave the group',
      unlinkInSameUpdate: false,
    });
    if (mappedUids.length === 0) return;
    // Second write: the rules allow a member to remove their own UID
    // mapping only once the member record no longer exists, so the
    // unlink cannot ride along in the atomic removal above.
    const updates: Record<string, unknown> = {};
    for (const uid of mappedUids) updates[`uidMembers/${uid}`] = null;
    await this.db.update(groupPath(this.groupId), updates);
  }

  /**
   * Shared member-removal cleanup for {@link deleteMember} and
   * {@link leaveGroup}. Returns the UIDs that mapped to the member;
   * with `unlinkInSameUpdate` their mappings are nulled in the same
   * atomic update (admin path), otherwise the caller unlinks them in
   * a follow-up write (self-service path). The last administrator is
   * always refused, with the caller's error wording.
   */
  private async removeMember(
    memberId: string,
    options: { lastAdminError: string; unlinkInSameUpdate: boolean },
  ): Promise<string[]> {
    const existingMember = await this.db.once(memberPath(this.groupId, memberId));
    if (!existingMember || typeof existingMember !== 'object') {
      throw new Error('Cannot delete a missing member');
    }

    const adminsPath = `groups/${this.groupId}/admins`;
    const rawAdmins = await this.db.once(adminsPath);
    const admins: Record<string, unknown> =
      rawAdmins && typeof rawAdmins === 'object' && !Array.isArray(rawAdmins)
        ? rawAdmins as Record<string, unknown>
        : {};
    const adminCount = Object.entries(admins)
      .filter(([id, value]) => id !== '_count' && value === true).length;
    const wasAdmin = admins[memberId] === true;
    if (wasAdmin && adminCount <= 1) {
      throw new Error(options.lastAdminError);
    }
    if (wasAdmin && (typeof admins._count !== 'number' || !Number.isFinite(admins._count) || admins._count !== adminCount)) {
      await this.db.set(`${adminsPath}/_count`, adminCount);
    }

    const updates: Record<string, unknown> = {
      [`members/${memberId}`]: null,
      [`survey/${memberId}`]: null,
    };
    if ((existingMember as Record<string, unknown>).isAlias === true) {
      updates[`joinOptions/guests/${memberId}`] = null;
    }
    if (wasAdmin) {
      updates[`admins/${memberId}`] = null;
      updates['admins/_count'] = adminCount - 1;
    }

    const mappedUids: string[] = [];
    const rawIdentities = await this.db.once(`groups/${this.groupId}/uidMembers`);
    if (rawIdentities && typeof rawIdentities === 'object' && !Array.isArray(rawIdentities)) {
      for (const [uid, assignedMemberId] of Object.entries(rawIdentities as Record<string, unknown>)) {
        if (assignedMemberId === memberId) {
          mappedUids.push(uid);
          if (options.unlinkInSameUpdate) updates[`uidMembers/${uid}`] = null;
        }
      }
    }

    const rawBringItems = await this.db.once(bringItemsPath(this.groupId));
    if (rawBringItems && typeof rawBringItems === 'object' && !Array.isArray(rawBringItems)) {
      for (const [itemId, rawItem] of Object.entries(rawBringItems as Record<string, unknown>)) {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
        const assignments = (rawItem as Record<string, unknown>).assignments;
        if (assignments && typeof assignments === 'object' && !Array.isArray(assignments) &&
            Object.prototype.hasOwnProperty.call(assignments, memberId)) {
          updates[`bringItems/${itemId}/assignments/${memberId}`] = null;
        }
      }
    }

    // One atomic multi-location update: no dangling admin flags,
    // bring-list assignments or (on the admin path) UID mappings.
    await this.db.update(groupPath(this.groupId), updates);
    return mappedUids;
  }
  async createAlias(memberId: string, displayName: string): Promise<void> {
    const clean = sanitizeDisplayName(displayName);
    if (!clean) throw new RangeError('Alias name must not be empty');
    const safeId = assertPathSegment(memberId, 'member ID');
    await this.db.update(groupPath(this.groupId), {
      [`members/${safeId}/displayName`]: clean,
      [`members/${safeId}/joinedAt`]: Date.now(),
      [`members/${safeId}/isAlias`]: true,
      [`joinOptions/guests/${safeId}`]: clean,
    });
  }

  async claimAlias(
    uid: string,
    placeholderMemberId: string,
    aliasMemberId: string,
  ): Promise<void> {
    if (!placeholderMemberId || !aliasMemberId) {
      throw new TypeError('Placeholder and alias member IDs are required');
    }
    if (placeholderMemberId === aliasMemberId) {
      throw new Error('A member cannot claim itself as a guest');
    }
    const identityPathValue = this.identityPath(uid);

    // Client-side guards (UX); the security rules repeat the decisive
    // checks (alias still `isAlias`, placeholder still mapped) against
    // the pre-write tree, so a lost race is rejected server-side too.
    const alias = parseMember(await this.db.once(memberPath(this.groupId, aliasMemberId)));
    if (!alias || alias.isAlias !== true) {
      throw new Error('This guest is no longer available');
    }
    const placeholder = parseMember(await this.db.once(memberPath(this.groupId, placeholderMemberId)));
    if (!placeholder) {
      throw new Error('The joining member record is missing');
    }
    const currentMapping = await this.db.once(identityPathValue);
    if (currentMapping !== placeholderMemberId) {
      throw new Error('This device is not registered as the joining member');
    }
    const rawIdentities = await this.db.once(`groups/${this.groupId}/uidMembers`);
    if (rawIdentities && typeof rawIdentities === 'object' && !Array.isArray(rawIdentities)) {
      for (const [otherUid, assignedMemberId] of Object.entries(rawIdentities as Record<string, unknown>)) {
        if (otherUid !== uid && assignedMemberId === aliasMemberId) {
          throw new Error('This guest is already linked to another device');
        }
      }
    }

    const updates: Record<string, unknown> = {
      [`uidMembers/${uid}`]: aliasMemberId,
      [`members/${placeholderMemberId}`]: null,
    };
    // The placeholder was created moments ago by the join handshake and
    // is picker-first, so it normally has no assignments; sweep any
    // bring-list assignment anyway to leave no dangling reference.
    const rawBringItems = await this.db.once(bringItemsPath(this.groupId));
    if (rawBringItems && typeof rawBringItems === 'object' && !Array.isArray(rawBringItems)) {
      for (const [itemId, rawItem] of Object.entries(rawBringItems as Record<string, unknown>)) {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
        const assignments = (rawItem as Record<string, unknown>).assignments;
        if (assignments && typeof assignments === 'object' && !Array.isArray(assignments) &&
            Object.prototype.hasOwnProperty.call(assignments, placeholderMemberId)) {
          updates[`bringItems/${itemId}/assignments/${placeholderMemberId}`] = null;
        }
      }
    }

    // Two sequential updates: remap + placeholder removal first (their
    // rules are root-based), then the flag flips + guest-index
    // consumption — the member/guest rules bind via the pre-write
    // `uidMembers` mapping, and `newData.parent()` does not see a
    // sibling mapping written by the same update (see `claimGuest`).
    // `survey/{placeholder}` is deliberately not swept (its delete rule
    // is admin-only and would deny the commit for a non-admin
    // claimant); the picker runs before any survey interaction, so no
    // answers can exist yet.
    await this.db.update(groupPath(this.groupId), updates);
    await this.db.update(groupPath(this.groupId), {
      [`members/${aliasMemberId}/isAlias`]: null,
      [`members/${aliasMemberId}/wasAlias`]: true,
      [`joinOptions/guests/${aliasMemberId}`]: null,
    });
  }

  async releaseAlias(memberId: string): Promise<void> {
    if (!memberId) throw new TypeError('Member ID is required');
    const member = parseMember(await this.db.once(memberPath(this.groupId, memberId)));
    if (!member) throw new Error('Cannot release a missing member');
    if (member.wasAlias !== true) {
      throw new Error('This member is not a claimed guest');
    }

    const updates: Record<string, unknown> = {
      [`members/${memberId}/isAlias`]: true,
      [`members/${memberId}/wasAlias`]: null,
      [`joinOptions/guests/${memberId}`]: sanitizeDisplayName(member.displayName ?? ''),
    };
    const rawIdentities = await this.db.once(`groups/${this.groupId}/uidMembers`);
    if (rawIdentities && typeof rawIdentities === 'object' && !Array.isArray(rawIdentities)) {
      for (const [uid, assignedMemberId] of Object.entries(rawIdentities as Record<string, unknown>)) {
        if (assignedMemberId === memberId) updates[`uidMembers/${uid}`] = null;
      }
    }
    // Admin-only: the rules' admin branches authorize both leaves. The
    // member record (name, history, admin flag) stays untouched.
    await this.db.update(groupPath(this.groupId), updates);
  }

  /**
   * Admin-only rename of a free guest alias that has not been claimed by
   * a real user yet. Writes the member display name and the pre-join
   * guest index in one atomic update so the picker and the admin list
   * never disagree. Claimed guests (`isAlias !== true`, e.g. `wasAlias`)
   * and aliases still linked to a Firebase UID are rejected.
   */
  async renameGuestAlias(memberId: string, displayName: string): Promise<void> {
    const clean = sanitizeDisplayName(displayName);
    if (!clean) throw new RangeError('Guest name must not be empty');
    const member = parseMember(await this.db.once(memberPath(this.groupId, memberId)));
    if (!member) throw new Error('Cannot rename a missing member');
    if (member.isAlias !== true || member.wasAlias === true) {
      throw new Error('Only an unclaimed guest alias can be renamed');
    }
    const rawIdentities = await this.db.once(`groups/${this.groupId}/uidMembers`);
    if (rawIdentities && typeof rawIdentities === 'object' && !Array.isArray(rawIdentities)) {
      for (const assignedMemberId of Object.values(rawIdentities as Record<string, unknown>)) {
        if (assignedMemberId === memberId) {
          throw new Error('This guest is already linked to a device');
        }
      }
    }
    await this.db.update(groupPath(this.groupId), {
      [`members/${memberId}/displayName`]: clean,
      [`joinOptions/guests/${memberId}`]: clean,
    });
  }

  subscribeUidMembers(
    callback: (uidMembers: Record<string, string>) => void,
  ): Unsubscribe {
    return this.db.onValue(`groups/${this.groupId}/uidMembers`, (value) => {
      const result: Record<string, string> = {};
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [uid, memberId] of Object.entries(value as Record<string, unknown>)) {
          if (typeof memberId === 'string' && memberId.length > 0) result[uid] = memberId;
        }
      }
      callback(result);
    });
  }

  async setAdmin(memberId: string, enabled: boolean): Promise<void> {
    const adminsPath = `groups/${this.groupId}/admins`;
    const rawAdmins = await this.db.once(adminsPath);
    const admins: Record<string, unknown> = {};
    if (rawAdmins && typeof rawAdmins === 'object' && !Array.isArray(rawAdmins)) {
      Object.assign(admins, rawAdmins);
    }
    const currentCount = Object.entries(admins).filter(([id, value]) => id !== '_count' && value === true).length;
    const wasAdmin = admins[memberId] === true;
    if (typeof admins._count !== 'number' || !Number.isFinite(admins._count)) {
      await this.db.set(`${adminsPath}/_count`, currentCount);
    }
    if (enabled === wasAdmin) return;
    if (!enabled && currentCount <= 1) {
      throw new Error('The last group administrator cannot be removed');
    }
    const nextCount = currentCount + (enabled ? 1 : -1);
    await this.db.update(adminsPath, {
      [memberId]: enabled ? true : null,
      _count: nextCount,
    });
  }

  subscribeAdmins(callback: (admins: Record<string, boolean>) => void): Unsubscribe {
    return this.db.onValue(`groups/${this.groupId}/admins`, (value) => {
      const result: Record<string, boolean> = {};
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [id, enabled] of Object.entries(value as Record<string, unknown>)) {
          if (enabled === true) result[id] = true;
        }
      }
      callback(result);
    });
  }
}

export class RtdbBringItemsRepository implements BringItemsRepository {
  readonly groupId: string;
  constructor(private readonly db: GroupDatabase, groupId: string) { groupPath(groupId); this.groupId = groupId; }
  subscribeBringItems(callback: (items: Record<string, BringItem>) => void): Unsubscribe {
    return this.db.onValue(bringItemsPath(this.groupId), (value) => {
      const result: Record<string, BringItem> = {};
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [id, raw] of Object.entries(value as Record<string, unknown>)) {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
          const row = raw as Record<string, unknown>;
          const assignments: BringItem['assignments'] = {};
          if (row.assignments && typeof row.assignments === 'object' && !Array.isArray(row.assignments)) {
            for (const [key, rawEntry] of Object.entries(row.assignments as Record<string, unknown>)) {
              if (!rawEntry || typeof rawEntry !== 'object') continue;
              const entry = rawEntry as Record<string, unknown>;
              if (typeof entry.quantity === 'number' && entry.quantity > 0) assignments[key] = { memberId: key, quantity: entry.quantity };
            }
          }
          if (typeof row.name === 'string') result[id] = {
            id, name: row.name.slice(0, 100),
            requiredQuantity: typeof row.requiredQuantity === 'number' ? Math.max(1, row.requiredQuantity) : 1,
            unit: typeof row.unit === 'string' ? row.unit.slice(0, 30) : 'Stück',
            active: row.active !== false, createdBy: typeof row.createdBy === 'string' ? row.createdBy : '',
            createdAt: typeof row.createdAt === 'number' ? row.createdAt : 0, assignments,
          };
        }
      }
      callback(result);
    });
  }
  async createBringItem(item: Omit<BringItem, 'assignments'>): Promise<void> {
    const name = item.name.trim().slice(0, 100);
    if (!name) throw new RangeError('Bring item name must not be empty');
    await this.db.update(bringItemPath(this.groupId, item.id), {
      name,
      requiredQuantity: Math.max(1, Math.min(10000, Math.round(item.requiredQuantity))),
      unit: item.unit.trim().slice(0, 30) || 'Stück',
      active: true,
      createdBy: item.createdBy,
      createdAt: item.createdAt,
    });
  }
  async setBringItemActive(itemId: string, active: boolean): Promise<void> {
    await this.db.set(bringItemPath(this.groupId, itemId) + '/active', active);
  }
  async setBringAssignment(itemId: string, memberId: string, quantity: number | null): Promise<void> {
    const path = bringItemPath(this.groupId, itemId) + '/assignments/' + memberId;
    if (quantity === null || quantity <= 0) { await this.db.remove(path); return; }
    await this.db.set(path, { memberId, quantity: Math.min(10000, Math.round(quantity)) });
  }
}

/** Personal survey answers (`survey/{memberId}`), written leaf by leaf. */
export class RtdbSurveyRepository implements SurveyRepository {
  readonly groupId: string;
  constructor(private readonly db: GroupDatabase, groupId: string) {
    groupPath(groupId);
    this.groupId = groupId;
  }

  subscribeSurvey(
    callback: (responses: SurveyResponses) => void,
  ): Unsubscribe {
    return this.db.onValue(surveyPath(this.groupId), (value) => {
      callback(parseSurveyResponses(value));
    });
  }

  async setDiet(memberId: string, diet: SurveyDiet | null): Promise<void> {
    const clean = sanitizeSurveyDiet(diet);
    const path = surveyDietPath(this.groupId, memberId);
    if (clean === null) {
      await this.db.remove(path);
      return;
    }
    await this.db.set(path, clean);
  }

  async setDietaryFlag(
    memberId: string,
    flag: SurveyDietaryFlag,
    value: boolean,
  ): Promise<void> {
    const clean = sanitizeDietaryFlag(flag);
    const path = surveyDietaryFlagPath(this.groupId, memberId, clean);
    if (!value) {
      await this.db.remove(path);
      return;
    }
    await this.db.set(path, true);
  }

  async setBeveragePreference(
    memberId: string,
    beverageKey: string,
    preference: DrinkPreference | null,
  ): Promise<void> {
    const clean = sanitizeDrinkPreference(preference);
    const path = surveyBeveragePath(this.groupId, memberId, beverageKey);
    if (clean === null) {
      await this.db.remove(path);
      return;
    }
    await this.db.set(path, clean);
  }

  async setDishVote(
    memberId: string,
    recipeId: string,
    vote: DishVote | null,
  ): Promise<void> {
    const clean = sanitizeDishVote(vote);
    const path = surveyDishVotePath(this.groupId, memberId, recipeId);
    if (clean === null) {
      await this.db.remove(path);
      return;
    }
    await this.db.set(path, clean);
  }
}

export class RtdbManualItemsRepository implements ManualItemsRepository {
  readonly groupId: string;

  constructor(
    private readonly db: GroupDatabase,
    groupId: string,
  ) {
    groupPath(groupId);
    this.groupId = groupId;
  }

  subscribeManualItems(
    callback: (items: Record<string, import('./models').ManualItem>) => void,
  ): Unsubscribe {
    return this.db.onValue(manualItemsPath(this.groupId), (value) => {
      callback(parseManualItems(value));
    });
  }

  async upsertManualItem(item: ManualItemInput): Promise<void> {
    const path = manualItemPath(this.groupId, item.id);
    const name = item.name.trim().slice(0, LIMITS.manualItemNameMaxLength);
    if (!name) {
      throw new RangeError('Manual item name must not be empty');
    }
    const record: Record<string, unknown> = {
      name,
      amount: sanitizeNonNegative(item.amount, 'manual item amount'),
      unit: item.unit.trim().slice(0, LIMITS.manualItemUnitMaxLength),
      category: item.category
        .trim()
        .slice(0, LIMITS.manualItemCategoryMaxLength),
      createdBy: item.createdBy.slice(
        0,
        LIMITS.shoppingCompletedByMaxLength,
      ),
      createdAt: sanitizeNonNegative(item.createdAt, 'manual item createdAt'),
    };
    if (item.packSize !== undefined) {
      const packSize = requireFinite(item.packSize, 'manual item packSize');
      if (!(packSize > 0)) {
        throw new RangeError('Manual item packSize must be > 0');
      }
      record.packSize = packSize;
    }
    if (item.note !== undefined) {
      record.note = item.note.slice(0, LIMITS.manualItemNoteMaxLength);
    }
    await this.db.set(path, record);
  }

  async deleteManualItem(itemId: string): Promise<void> {
    await this.db.remove(manualItemPath(this.groupId, itemId));
  }
}

export class RtdbShoppingStateRepository implements ShoppingStateRepository {
  readonly groupId: string;

  constructor(
    private readonly db: GroupDatabase,
    groupId: string,
  ) {
    groupPath(groupId);
    this.groupId = groupId;
  }

  subscribeShoppingState(
    callback: (state: import('./models').ShoppingState) => void,
  ): Unsubscribe {
    return this.db.onValue(shoppingStatePath(this.groupId), (value) => {
      callback(parseShoppingState(value));
    });
  }

  async setShoppingState(
    itemKey: string,
    entry: ShoppingStateEntry | null,
  ): Promise<void> {
    const path = shoppingStateItemPath(this.groupId, itemKey);
    if (entry === null) {
      await this.db.remove(path);
      return;
    }
    const record: Record<string, unknown> = {
      completed: entry.completed === true,
    };
    if (entry.completedBy !== undefined) {
      record.completedBy = entry.completedBy.slice(
        0,
        LIMITS.shoppingCompletedByMaxLength,
      );
    }
    if (entry.completedByName !== undefined) {
      record.completedByName = entry.completedByName.slice(
        0,
        LIMITS.shoppingCompletedByNameMaxLength,
      );
    }
    if (entry.completedAt !== undefined) {
      record.completedAt = sanitizeNonNegative(
        entry.completedAt,
        'shopping completedAt',
      );
    }
    await this.db.set(path, record);
  }

  async setCompleted(
    itemKey: string,
    completed: boolean,
    attribution?: { memberId?: string; displayName?: string; at?: number },
  ): Promise<void> {
    await this.setShoppingState(itemKey, {
      completed,
      completedBy: attribution?.memberId,
      completedByName: attribution?.displayName,
      completedAt: attribution?.at ?? Date.now(),
    });
  }
}

export class RtdbShoppingOverridesRepository
  implements ShoppingOverridesRepository
{
  readonly groupId: string;

  constructor(
    private readonly db: GroupDatabase,
    groupId: string,
  ) {
    groupPath(groupId);
    this.groupId = groupId;
  }

  subscribeShoppingOverrides(
    callback: (overrides: Record<string, ShoppingOverride>) => void,
  ): Unsubscribe {
    return this.db.onValue(shoppingOverridesPath(this.groupId), (value) => {
      callback(parseShoppingOverrides(value));
    });
  }

  async setVorcrewQty(itemKey: string, vorcrewQty: number): Promise<void> {
    await this.db.set(
      `${shoppingOverrideItemPath(this.groupId, itemKey)}/vorcrewQty`,
      sanitizeNonNegative(vorcrewQty, 'vorcrewQty'),
    );
  }

  async setExcluded(itemKey: string, excluded: boolean): Promise<void> {
    await this.db.set(
      `${shoppingOverrideItemPath(this.groupId, itemKey)}/excluded`,
      excluded === true,
    );
  }

  async clearAllVorcrewQuantities(): Promise<void> {
    const current = parseShoppingOverrides(
      await this.db.once(shoppingOverridesPath(this.groupId)),
    );
    const updates: Record<string, unknown> = {};
    for (const [itemKey, override] of Object.entries(current)) {
      if (override.vorcrewQty !== undefined && override.vorcrewQty > 0) {
        updates[`shoppingOverrides/${itemKey}/vorcrewQty`] = null;
      }
    }
    if (Object.keys(updates).length > 0) {
      await this.db.update(groupPath(this.groupId), updates);
    }
  }

  async setOverride(
    itemKey: string,
    patch: Partial<ShoppingOverride>,
  ): Promise<void> {
    const updates: Record<string, unknown> = {};
    if (patch.vorcrewQty !== undefined) {
      updates.vorcrewQty = sanitizeNonNegative(
        patch.vorcrewQty,
        'vorcrewQty',
      );
    }
    if (patch.excluded !== undefined) {
      updates.excluded = patch.excluded === true;
    }
    if (Object.keys(updates).length > 0) {
      await this.db.update(
        shoppingOverrideItemPath(this.groupId, itemKey),
        updates,
      );
    }
  }
}

export class RtdbExpensesRepository implements ExpensesRepository {
  readonly groupId: string;

  constructor(
    private readonly db: GroupDatabase,
    groupId: string,
  ) {
    groupPath(groupId);
    this.groupId = groupId;
  }

  subscribeExpenses(
    callback: (expenses: Record<string, Expense>) => void,
  ): Unsubscribe {
    return this.db.onValue(expensesPath(this.groupId), (value) => {
      callback(parseExpenses(value));
    });
  }

  subscribeSettlements(
    callback: (settlements: Record<string, ExpenseSettlement>) => void,
  ): Unsubscribe {
    return this.db.onValue(settlementsPath(this.groupId), (value) => {
      callback(parseExpenseSettlements(value));
    });
  }

  subscribeBookingLog(
    callback: (entries: Record<string, BookingLogEntry>) => void,
  ): Unsubscribe {
    return this.db.onValue(bookingLogPath(this.groupId), (value) => {
      callback(parseBookingLog(value));
    });
  }

  /**
   * One atomic update at the group root carrying exactly the money
   * record leaf (`null` on delete) and its new booking-log leaf.
   * The log entry must belong to the mutated record — a mismatched
   * pair would falsify the audit trail and is rejected here.
   */
  private async writeMoneyAndLog(
    recordPath: string,
    record: Record<string, unknown> | null,
    log: BookingLogEntry,
    expectedKinds: readonly string[],
    refId: string,
  ): Promise<void> {
    if (!expectedKinds.includes(log.kind)) {
      throw new RangeError(`Unexpected booking log kind for this operation: ${log.kind}`);
    }
    if (log.refId !== refId) {
      throw new RangeError('Booking log entry does not belong to the mutated record');
    }
    const logRecord = sanitizeBookingLogRecord(log);
    await this.db.update(groupPath(this.groupId), {
      [recordPath]: record,
      [`bookingLog/${assertPathSegment(log.id, 'booking log ID')}`]: logRecord,
    });
  }

  async saveExpense(expense: Expense, log: BookingLogEntry): Promise<void> {
    const record = sanitizeExpenseRecord(expense);
    await this.writeMoneyAndLog(
      `expenses/${assertPathSegment(expense.id, 'expense ID')}`,
      record,
      log,
      ['expense-created', 'expense-updated'],
      expense.id,
    );
  }

  async deleteExpense(expense: Expense, log: BookingLogEntry): Promise<void> {
    // Validate the snapshot being deleted, then remove it atomically
    // with its deletion log entry (the log entry itself stays).
    sanitizeExpenseRecord(expense);
    await this.writeMoneyAndLog(
      `expenses/${assertPathSegment(expense.id, 'expense ID')}`,
      null,
      log,
      ['expense-deleted'],
      expense.id,
    );
  }

  async saveSettlement(settlement: ExpenseSettlement, log: BookingLogEntry): Promise<void> {
    const record = sanitizeSettlementRecord(settlement);
    await this.writeMoneyAndLog(
      `settlements/${assertPathSegment(settlement.id, 'settlement ID')}`,
      record,
      log,
      ['settlement-created'],
      settlement.id,
    );
  }

  async deleteSettlement(settlement: ExpenseSettlement, log: BookingLogEntry): Promise<void> {
    sanitizeSettlementRecord(settlement);
    await this.writeMoneyAndLog(
      `settlements/${assertPathSegment(settlement.id, 'settlement ID')}`,
      null,
      log,
      ['settlement-deleted'],
      settlement.id,
    );
  }
}

/** Build all per-group repositories over one database port. */
export function repositoriesForGroup(
  db: GroupDatabase,
  groupId: string,
): GroupRepositories {
  return {
    group: new RtdbGroupRepository(db, groupId),
    plan: new RtdbPlanRepository(db, groupId),
    members: new RtdbMembersRepository(db, groupId),
    manualItems: new RtdbManualItemsRepository(db, groupId),
    shoppingState: new RtdbShoppingStateRepository(db, groupId),
    shoppingOverrides: new RtdbShoppingOverridesRepository(db, groupId),
    bringItems: new RtdbBringItemsRepository(db, groupId),
    survey: new RtdbSurveyRepository(db, groupId),
    expenses: new RtdbExpensesRepository(db, groupId),
  };
}
