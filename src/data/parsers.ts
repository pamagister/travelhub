/**
 * Pure snapshot parsers: raw RTDB values (`unknown`) -> typed models.
 *
 * Contract (§8): a missing node yields documented defaults, and malformed
 * values (wrong types, out-of-range numbers, non-finite numbers) are
 * coerced to safe defaults instead of throwing — a group written by an
 * older client or a stray write must never crash the UI. Parsers never
 * mutate their input. Numbers are clamped into the same ranges the
 * security rules enforce (`models.ts` / `database.rules.json`).
 */

import { isValidDateKey } from '../calc/expenses';
import {
  DEFAULT_TRIP_PARAMS,
  LIMITS,
  SCHEMA_VERSION,
  type BookingLogEntry,
  type BookingLogKind,
  type Expense,
  type ExpenseSettlement,
  type GroupInfo,
  type ManualItem,
  type Member,
  type Plan,
  type PlanSelections,
  type ShoppingOverride,
  type ShoppingOverrides,
  type ShoppingState,
  type ShoppingStateEntry,
  type SurveyDiet,
  type SurveyDietaryFlag,
  type SurveyResponse,
  type SurveyResponses,
  type DishVote,
  type DrinkPreference,
  type TripParams,
} from './models';

/** True for plain JSON objects (not arrays, not null). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Finite number or `fallback`; clamps into `[min, max]` when given. */
export function toBoundedNumber(
  value: unknown,
  fallback: number,
  min?: number,
  max?: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  let result = value;
  if (min !== undefined) {
    result = Math.max(min, result);
  }
  if (max !== undefined) {
    result = Math.min(max, result);
  }
  return result;
}

/** String (optionally length-capped) or `fallback` for non-strings. */
export function toBoundedString(
  value: unknown,
  fallback: string,
  maxLength?: number,
): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  return maxLength !== undefined ? value.slice(0, maxLength) : value;
}

function clampToRange(value: number, range: { min: number; max: number }): number {
  return Math.min(range.max, Math.max(range.min, value));
}

/**
 * Trim + cap a group description; empty means "not set" (`undefined`).
 */
function parseGroupDescription(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim().slice(0, LIMITS.groupDescriptionMaxLength);
  return trimmed ? trimmed : undefined;
}

/**
 * Parse the `info/` node. Returns `null` when the node is missing or not
 * an object (group does not exist); individual malformed fields fall
 * back to safe defaults (`''` name, current schema version, 0 times).
 * `description` and `archived` are optional and omitted when absent,
 * malformed or false (backwards compatible with earlier group records).
 */
export function parseGroupInfo(value: unknown): GroupInfo | null {
  if (!isRecord(value)) {
    return null;
  }
  const description = parseGroupDescription(value.description);
  return {
    name: toBoundedString(value.name, '', LIMITS.groupNameMaxLength),
    ...(description !== undefined ? { description } : {}),
    ...(value.joinClosed === true ? { joinClosed: true } : {}),
    ...(value.archived === true ? { archived: true } : {}),
    schemaVersion: toBoundedNumber(value.schemaVersion, SCHEMA_VERSION, 1),
    createdAt: toBoundedNumber(value.createdAt, 0, 0),
    updatedAt: toBoundedNumber(value.updatedAt, 0, 0),
  };
}

/**
 * Parse the `params/` node. Missing node or missing/invalid fields use
 * `DEFAULT_TRIP_PARAMS`; present numbers are clamped to the rule ranges
 * and must be integers for the count parameters.
 */
export function parseTripParams(value: unknown): TripParams {
  const source = isRecord(value) ? value : {};
  return {
    personen: Math.round(
      clampToRange(
        toBoundedNumber(source.personen, DEFAULT_TRIP_PARAMS.personen),
        LIMITS.personen,
      ),
    ),
    tage: Math.round(
      clampToRange(
        toBoundedNumber(source.tage, DEFAULT_TRIP_PARAMS.tage),
        LIMITS.tage,
      ),
    ),
    antialkoholiker: Math.round(
      clampToRange(
        toBoundedNumber(source.antialkoholiker, DEFAULT_TRIP_PARAMS.antialkoholiker),
        LIMITS.antialkoholiker,
      ),
    ),
  };
}

/**
 * Parse one sparse `{id: count}` map. Non-object nodes become `{}`;
 * entries that are not finite non-negative numbers are dropped (a
 * missing key means 0), the rest are clamped to the rule maximum.
 */
export function parseNumberMap(value: unknown): Record<string, number> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'number' || !Number.isFinite(entry) || entry < 0) {
      continue;
    }
    result[key] = Math.min(entry, LIMITS.selectionCount.max);
  }
  return result;
}

/** Parse the `selections/` node into its six buckets (§8, + nonFood DRAFT). */
export function parseSelections(value: unknown): PlanSelections {
  const source = isRecord(value) ? value : {};
  return {
    breakfast: parseNumberMap(source.breakfast),
    snacks: parseNumberMap(source.snacks),
    dinners: parseNumberMap(source.dinners),
    drinkRounds: parseNumberMap(source.drinkRounds),
    beverages: parseNumberMap(source.beverages),
    nonFood: parseNumberMap(source.nonFood),
  };
}

/** Combine raw `params/` + `selections/` snapshots into a calc-ready plan. */
export function parsePlan(paramsValue: unknown, selectionsValue: unknown): Plan {
  const params = parseTripParams(paramsValue);
  const selections = parseSelections(selectionsValue);
  return { ...params, ...selections };
}

/** Parse one `members/{memberId}` record; `null` for non-objects. */
export function parseMember(value: unknown): Member | null {
  if (!isRecord(value)) {
    return null;
  }
  const member: Member = {
    joinedAt: toBoundedNumber(value.joinedAt, 0, 0),
  };
  if (typeof value.displayName === 'string') {
    member.displayName = value.displayName.slice(
      0,
      LIMITS.displayNameMaxLength,
    );
  }
  if (typeof value.costFactor === 'number' && Number.isFinite(value.costFactor)) {
    member.costFactor = Math.min(LIMITS.costFactor.max, Math.max(LIMITS.costFactor.min, value.costFactor));
  }
  if (value.isAlias === true) member.isAlias = true;
  if (value.wasAlias === true) member.wasAlias = true;
  return member;
}

/** Parse the `members/` node into `{memberId: Member}`. */
export function parseMembers(value: unknown): Record<string, Member> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, Member> = {};
  for (const [memberId, entry] of Object.entries(value)) {
    const member = parseMember(entry);
    if (member) {
      result[memberId] = member;
    }
  }
  return result;
}

/** Parse one `manualItems/{itemId}` record (key becomes `id`). */
export function parseManualItem(id: string, value: unknown): ManualItem | null {
  if (!isRecord(value)) {
    return null;
  }
  const item: ManualItem = {
    id,
    name: toBoundedString(value.name, '', LIMITS.manualItemNameMaxLength),
    amount: toBoundedNumber(value.amount, 0, 0),
    unit: toBoundedString(value.unit, '', LIMITS.manualItemUnitMaxLength),
    category: toBoundedString(
      value.category,
      '',
      LIMITS.manualItemCategoryMaxLength,
    ),
    createdBy: toBoundedString(value.createdBy, ''),
    createdAt: toBoundedNumber(value.createdAt, 0, 0),
  };
  if (
    typeof value.packSize === 'number' &&
    Number.isFinite(value.packSize) &&
    value.packSize > 0
  ) {
    item.packSize = value.packSize;
  }
  if (typeof value.note === 'string') {
    item.note = value.note.slice(0, LIMITS.manualItemNoteMaxLength);
  }
  return item;
}

/** Parse the `manualItems/` node into `{itemId: ManualItem}`. */
export function parseManualItems(value: unknown): Record<string, ManualItem> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, ManualItem> = {};
  for (const [itemId, entry] of Object.entries(value)) {
    const item = parseManualItem(itemId, entry);
    if (item) {
      result[itemId] = item;
    }
  }
  return result;
}

/** Parse one `shoppingState/{itemKey}` record. */
export function parseShoppingStateEntry(
  value: unknown,
): ShoppingStateEntry | null {
  if (!isRecord(value)) {
    return null;
  }
  const entry: ShoppingStateEntry = { completed: value.completed === true };
  if (typeof value.completedBy === 'string') {
    entry.completedBy = value.completedBy.slice(
      0,
      LIMITS.shoppingCompletedByMaxLength,
    );
  }
  if (typeof value.completedByName === 'string') {
    entry.completedByName = value.completedByName.slice(
      0,
      LIMITS.shoppingCompletedByNameMaxLength,
    );
  }
  if (typeof value.completedAt === 'number' && Number.isFinite(value.completedAt)) {
    entry.completedAt = Math.max(0, value.completedAt);
  }
  return entry;
}

/** Parse the `shoppingState/` node into `{itemKey: entry}`. */
export function parseShoppingState(value: unknown): ShoppingState {
  if (!isRecord(value)) {
    return {};
  }
  const result: ShoppingState = {};
  for (const [itemKey, entryValue] of Object.entries(value)) {
    const entry = parseShoppingStateEntry(entryValue);
    if (entry) {
      result[itemKey] = entry;
    }
  }
  return result;
}

/** Parse one `shoppingOverrides/{itemKey}` record. */
export function parseShoppingOverride(value: unknown): ShoppingOverride | null {
  if (!isRecord(value)) {
    return null;
  }
  const override: ShoppingOverride = {};
  if (
    typeof value.vorcrewQty === 'number' &&
    Number.isFinite(value.vorcrewQty) &&
    value.vorcrewQty >= 0
  ) {
    override.vorcrewQty = value.vorcrewQty;
  }
  if (typeof value.excluded === 'boolean') {
    override.excluded = value.excluded;
  }
  return override;
}

/** Parse the `shoppingOverrides/` node into `{itemKey: override}`. */
export function parseShoppingOverrides(value: unknown): ShoppingOverrides {
  if (!isRecord(value)) {
    return {};
  }
  const result: ShoppingOverrides = {};
  for (const [itemKey, entryValue] of Object.entries(value)) {
    const override = parseShoppingOverride(entryValue);
    if (override) {
      result[itemKey] = override;
    }
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Gruppenkasse parsers (expenses / settlements / bookingLog)             */
/*                                                                     */
/* Money records are stricter than the rest of the app: a record     */
/* that breaks an invariant (non-integer cents, shares not summing   */
/* to the total, invalid day, self-settlement) is dropped entirely   */
/* instead of being clamped — showing wrong money is worse than      */
/* hiding a corrupt record, and the rules + write sanitizers keep    */
/* well-formed clients from ever producing one.                      */
/* ------------------------------------------------------------------ */

/** True when `key` is safe to use as a member/expense ID map key. */
function isSafeIdKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.trim() === key &&
    !/[/.$#[\]]/.test(key) &&
    key !== '__proto__'
  );
}

/** Fallback label for a person without any stored display name. */
export function fallbackPersonLabel(personId: string): string {
  return `Ohne Namen (${personId.slice(0, 8)})`;
}

function parseBoundedName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const name = value.slice(0, LIMITS.expenseNameMaxLength);
  return name.trim() ? name : fallback;
}

function parsePositiveCents(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
    return null;
  }
  if (value < LIMITS.expenseAmountCents.min || value > LIMITS.expenseAmountCents.max) {
    return null;
  }
  return value;
}

function parseShareCents(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
    return null;
  }
  if (value < 0 || value > LIMITS.expenseAmountCents.max) {
    return null;
  }
  return value;
}

/** Parse one `expenses/{expenseId}` record; `null` when invalid. */
export function parseExpense(id: string, value: unknown): Expense | null {
  if (!isRecord(value) || !isSafeIdKey(id)) {
    return null;
  }
  const amountCents = parsePositiveCents(value.amountCents);
  if (amountCents === null) {
    return null;
  }
  const category =
    typeof value.category === 'string'
      ? value.category.trim().slice(0, LIMITS.expenseCategoryMaxLength)
      : '';
  if (!category) {
    return null;
  }
  if (typeof value.date !== 'string' || !isValidDateKey(value.date)) {
    return null;
  }
  const payerId = value.payerId;
  if (typeof payerId !== 'string' || !isSafeIdKey(payerId)) {
    return null;
  }
  if (!isRecord(value.shares)) {
    return null;
  }
  const shares: Record<string, number> = {};
  let sharesTotal = 0;
  for (const [personId, centsValue] of Object.entries(value.shares)) {
    if (!isSafeIdKey(personId)) {
      return null;
    }
    const cents = parseShareCents(centsValue);
    if (cents === null) {
      return null;
    }
    shares[personId] = cents;
    sharesTotal += cents;
  }
  if (Object.keys(shares).length === 0 || sharesTotal !== amountCents) {
    return null;
  }
  const rawNames = isRecord(value.names) ? value.names : {};
  const names: Record<string, string> = {};
  for (const [personId, nameValue] of Object.entries(rawNames)) {
    if (isSafeIdKey(personId) && typeof nameValue === 'string') {
      names[personId] = nameValue.slice(0, LIMITS.expenseNameMaxLength);
    }
  }
  for (const personId of [payerId, ...Object.keys(shares)]) {
    names[personId] = parseBoundedName(names[personId], fallbackPersonLabel(personId));
  }
  const createdBy = value.createdBy;
  const updatedBy = value.updatedBy;
  if (typeof createdBy !== 'string' || !isSafeIdKey(createdBy)) {
    return null;
  }
  if (typeof updatedBy !== 'string' || !isSafeIdKey(updatedBy)) {
    return null;
  }
  const expense: Expense = {
    id,
    amountCents,
    category,
    date: value.date,
    payerId,
    shares,
    names,
    createdBy,
    createdByName: parseBoundedName(value.createdByName, fallbackPersonLabel(createdBy)),
    createdAt: toBoundedNumber(value.createdAt, 0, 0),
    updatedBy,
    updatedByName: parseBoundedName(value.updatedByName, fallbackPersonLabel(updatedBy)),
    updatedAt: toBoundedNumber(value.updatedAt, 0, 0),
  };
  if (typeof value.description === 'string') {
    const description = value.description.trim().slice(0, LIMITS.expenseDescriptionMaxLength);
    if (description) {
      expense.description = description;
    }
  }
  return expense;
}

/** Parse the `expenses/` node, dropping invalid records. */
export function parseExpenses(value: unknown): Record<string, Expense> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, Expense> = {};
  for (const [id, entryValue] of Object.entries(value)) {
    const expense = parseExpense(id, entryValue);
    if (expense) {
      result[id] = expense;
    }
  }
  return result;
}

/** Parse one `settlements/{settlementId}` record; `null` when invalid. */
export function parseExpenseSettlement(
  id: string,
  value: unknown,
): ExpenseSettlement | null {
  if (!isRecord(value) || !isSafeIdKey(id)) {
    return null;
  }
  const amountCents = parsePositiveCents(value.amountCents);
  if (amountCents === null) {
    return null;
  }
  const fromId = value.fromId;
  const toId = value.toId;
  if (typeof fromId !== 'string' || !isSafeIdKey(fromId)) {
    return null;
  }
  if (typeof toId !== 'string' || !isSafeIdKey(toId) || fromId === toId) {
    return null;
  }
  if (typeof value.date !== 'string' || !isValidDateKey(value.date)) {
    return null;
  }
  const createdBy = value.createdBy;
  if (typeof createdBy !== 'string' || !isSafeIdKey(createdBy)) {
    return null;
  }
  return {
    id,
    fromId,
    toId,
    amountCents,
    date: value.date,
    fromName: parseBoundedName(value.fromName, fallbackPersonLabel(fromId)),
    toName: parseBoundedName(value.toName, fallbackPersonLabel(toId)),
    createdBy,
    createdByName: parseBoundedName(value.createdByName, fallbackPersonLabel(createdBy)),
    createdAt: toBoundedNumber(value.createdAt, 0, 0),
  };
}

/** Parse the `settlements/` node, dropping invalid records. */
export function parseExpenseSettlements(
  value: unknown,
): Record<string, ExpenseSettlement> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, ExpenseSettlement> = {};
  for (const [id, entryValue] of Object.entries(value)) {
    const settlement = parseExpenseSettlement(id, entryValue);
    if (settlement) {
      result[id] = settlement;
    }
  }
  return result;
}

const BOOKING_LOG_KINDS: ReadonlySet<string> = new Set<BookingLogKind>([
  'expense-created',
  'expense-updated',
  'expense-deleted',
  'settlement-created',
  'settlement-deleted',
]);

/** Parse one `bookingLog/{logId}` record; `null` when invalid. */
export function parseBookingLogEntry(
  id: string,
  value: unknown,
): BookingLogEntry | null {
  if (!isRecord(value) || !isSafeIdKey(id)) {
    return null;
  }
  if (typeof value.kind !== 'string' || !BOOKING_LOG_KINDS.has(value.kind)) {
    return null;
  }
  const amountCents = parsePositiveCents(value.amountCents);
  if (amountCents === null) {
    return null;
  }
  const refId = value.refId;
  const actorId = value.actorId;
  if (typeof refId !== 'string' || !isSafeIdKey(refId)) {
    return null;
  }
  if (typeof actorId !== 'string' || !isSafeIdKey(actorId)) {
    return null;
  }
  if (typeof value.date !== 'string' || !isValidDateKey(value.date)) {
    return null;
  }
  const entry: BookingLogEntry = {
    id,
    kind: value.kind as BookingLogKind,
    refId,
    amountCents,
    date: value.date,
    actorId,
    actorName: parseBoundedName(value.actorName, fallbackPersonLabel(actorId)),
    at: toBoundedNumber(value.at, 0, 0),
  };
  const optionalString = (field: 'category' | 'payerName' | 'fromName' | 'toName'): void => {
    const raw = value[field];
    if (typeof raw === 'string' && raw.trim()) {
      entry[field] = raw.slice(0, LIMITS.expenseNameMaxLength);
    }
  };
  optionalString('category');
  optionalString('payerName');
  optionalString('fromName');
  optionalString('toName');
  return entry;
}

/** Parse the `bookingLog/` node, dropping invalid entries. */
export function parseBookingLog(value: unknown): Record<string, BookingLogEntry> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, BookingLogEntry> = {};
  for (const [id, entryValue] of Object.entries(value)) {
    const entry = parseBookingLogEntry(id, entryValue);
    if (entry) {
      result[id] = entry;
    }
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Survey parsers (personal preferences / votes)                       */
/*                                                                     */
/* The survey is sparse: neutral dish votes and cleared preferences   */
/* are missing leaves, so the parsers must not invent defaults.        */
/* Unknown enum values and unsafe map keys are dropped, never coerced. */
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

/** Parse a map of string enums, dropping invalid values/keys. */
function parseEnumMap<T extends string>(
  value: unknown,
  allowed: ReadonlySet<string>,
): Record<string, T> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const result: Record<string, T> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!isSafeIdKey(key)) {
      continue;
    }
    if (typeof raw !== 'string' || !allowed.has(raw)) {
      continue;
    }
    result[key] = raw as T;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** Parse a sparse boolean flag map, keeping only valid keys/true values. */
function parseBooleanFlagMap(
  value: unknown,
  allowed: ReadonlySet<string>,
): Partial<Record<string, boolean>> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const result: Record<string, boolean> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!isSafeIdKey(key) || typeof raw !== 'boolean' || !allowed.has(key)) {
      continue;
    }
    if (raw) {
      result[key] = true;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** Parse one `survey/{memberId}` node; missing/invalid -> empty response. */
export function parseSurveyResponse(value: unknown): SurveyResponse {
  if (!isRecord(value)) {
    return {};
  }
  const response: SurveyResponse = {};
  if (typeof value.diet === 'string' && SURVEY_DIETS.has(value.diet)) {
    response.diet = value.diet as SurveyDiet;
  }
  const beverages = parseEnumMap<DrinkPreference>(
    value.beverages,
    SURVEY_DRINK_PREFERENCES,
  );
  if (beverages) {
    response.beverages = beverages;
  }
  const dietaryFlags = parseBooleanFlagMap(
    value.dietaryFlags,
    SURVEY_DIETARY_FLAGS,
  );
  if (dietaryFlags) {
    response.dietaryFlags = dietaryFlags as Partial<
      Record<SurveyDietaryFlag, boolean>
    >;
  }
  const dishVotes = parseEnumMap<DishVote>(
    value.dishVotes,
    SURVEY_DISH_VOTES,
  );
  if (dishVotes) {
    response.dishVotes = dishVotes;
  }
  return response;
}

/** Parse `survey/` into `{memberId: response}`, dropping empty/stale nodes. */
export function parseSurveyResponses(value: unknown): SurveyResponses {
  if (!isRecord(value)) {
    return {};
  }
  const result: SurveyResponses = {};
  for (const [memberId, raw] of Object.entries(value)) {
    if (!isSafeIdKey(memberId)) {
      continue;
    }
    const response = parseSurveyResponse(raw);
    if (
      response.diet !== undefined ||
      response.dietaryFlags !== undefined ||
      response.beverages !== undefined ||
      response.dishVotes !== undefined
    ) {
      result[memberId] = response;
    }
  }
  return result;
}
