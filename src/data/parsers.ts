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

import {
  DEFAULT_TRIP_PARAMS,
  LIMITS,
  SCHEMA_VERSION,
  type GroupInfo,
  type ManualItem,
  type Member,
  type Plan,
  type PlanSelections,
  type ShoppingOverride,
  type ShoppingOverrides,
  type ShoppingState,
  type ShoppingStateEntry,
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
 * Parse the `info/` node. Returns `null` when the node is missing or not
 * an object (group does not exist); individual malformed fields fall
 * back to safe defaults (`''` name, current schema version, 0 times).
 */
export function parseGroupInfo(value: unknown): GroupInfo | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    name: toBoundedString(value.name, '', LIMITS.groupNameMaxLength),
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
  if (value.isAlias === true) member.isAlias = true;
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
