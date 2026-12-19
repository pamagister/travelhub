/**
 * Pure group export/import helpers (Phase 6, P6-W02; §2 export
 * guarantee, backup/restore per §9).
 *
 * Export envelope (versioned JSON):
 *
 * ```
 * { "format": "travelhub-group", "version": 1,
 *   "exportedAt": "<ISO timestamp>",
 *   "group": { ...whole groups/{groupId} subtree... } }
 * ```
 *
 * Import validates and sanitizes the envelope before anything is
 * written: `format`/`version` must match, `info.schemaVersion` must
 * be 1, `info/` and `params/` must be present records, unknown fields
 * and unknown top-level namespaces are dropped, dynamic keys that are
 * not safe RTDB path segments (`.`, `$`, `#`, `[`, `]`, `/`) are
 * dropped, and every known namespace is coerced through the existing
 * parsers in `parsers.ts` so the result satisfies the deployed rules
 * in `database.rules.json`. The database-facing functions
 * (`exportGroupWith` / `importGroupWith`) live in `rtdb.ts`.
 */

import {
  SCHEMA_VERSION,
  type BookingLogEntry,
  type Expense,
  type ExpenseSettlement,
  type ManualItem,
} from './models';
import {
  isRecord,
  parseBookingLog,
  parseExpenseSettlements,
  parseExpenses,
  parseGroupInfo,
  parseManualItems,
  parseMembers,
  parseSelections,
  parseShoppingOverrides,
  parseShoppingState,
  parseSurveyResponses,
  parseTripParams,
} from './parsers';

/** Envelope format marker for TravelHub group export files. */
export const GROUP_EXPORT_FORMAT = 'travelhub-group';

/** Envelope version; only version 1 exists (and is accepted) in v1. */
export const GROUP_EXPORT_VERSION = 1;

/** Versioned export envelope for one whole group subtree. */
export interface GroupExportEnvelope {
  format: typeof GROUP_EXPORT_FORMAT;
  version: typeof GROUP_EXPORT_VERSION;
  exportedAt: string;
  group: Record<string, unknown>;
}

/** Result of a successful import: the new group ID and its name. */
export interface ImportGroupResult {
  groupId: string;
  name: string;
}

/** Error type for malformed export files (callers show German text). */
export class GroupExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GroupExportError';
  }
}

const FORBIDDEN_SEGMENT_CHARS = /[/.$#[\]]/;

/**
 * True when `key` is safe to use as one RTDB path segment: non-empty,
 * no surrounding whitespace, and none of `.` `$` `#` `[` `]` `/`.
 * Mirrors the segment rules in `paths.ts` / the deployed rules.
 */
export function isSafePathSegment(key: string): boolean {
  return (
    key.length > 0 &&
    key.trim() === key &&
    !FORBIDDEN_SEGMENT_CHARS.test(key) &&
    key !== '__proto__'
  );
}

function filterSafeKeys<T>(
  record: Record<string, T>,
): Record<string, T> {
  const result: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (isSafePathSegment(key)) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Wrap a raw group subtree (as read via `db.once(groups/{id})`) in a
 * versioned export envelope. Throws `GroupExportError` for a missing
 * or non-object subtree (empty/missing group).
 */
export function createGroupExportEnvelope(
  subtree: unknown,
  now: number = Date.now(),
): GroupExportEnvelope {
  if (!isRecord(subtree)) {
    throw new GroupExportError('Group subtree is missing or not an object');
  }
  return {
    format: GROUP_EXPORT_FORMAT,
    version: GROUP_EXPORT_VERSION,
    exportedAt: new Date(now).toISOString(),
    group: subtree,
  };
}

/** Serialize an export envelope to its downloadable JSON string. */
export function serializeGroupExport(envelope: GroupExportEnvelope): string {
  return JSON.stringify(envelope, null, 2);
}

/** Parse an export file's text; throws `GroupExportError` on bad JSON. */
export function parseGroupExportJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new GroupExportError('Export file is not valid JSON');
  }
}

/**
 * Validate the envelope shape (no sanitization yet): record with the
 * exact format marker, version 1, and a `group` record carrying
 * record-shaped `info/` and `params/` whose `info.schemaVersion`
 * is exactly 1. Returns the envelope or throws `GroupExportError`.
 */
export function validateGroupExportEnvelope(
  value: unknown,
): GroupExportEnvelope {
  if (!isRecord(value)) {
    throw new GroupExportError('Export envelope is not an object');
  }
  if (value.format !== GROUP_EXPORT_FORMAT) {
    throw new GroupExportError('Export format is not "travelhub-group"');
  }
  if (value.version !== GROUP_EXPORT_VERSION) {
    throw new GroupExportError(
      `Unsupported export version: ${JSON.stringify(value.version)}`,
    );
  }
  if (!isRecord(value.group)) {
    throw new GroupExportError('Exported group is missing or not an object');
  }
  const group = value.group;
  if (!isRecord(group.info)) {
    throw new GroupExportError('Exported group has no info/ node');
  }
  if (!isRecord(group.params)) {
    throw new GroupExportError('Exported group has no params/ node');
  }
  if (group.info.schemaVersion !== SCHEMA_VERSION) {
    throw new GroupExportError(
      `Unsupported group schemaVersion: ${JSON.stringify(group.info.schemaVersion)}`,
    );
  }
  return {
    format: GROUP_EXPORT_FORMAT,
    version: GROUP_EXPORT_VERSION,
    exportedAt: typeof value.exportedAt === 'string' ? value.exportedAt : '',
    group,
  };
}

/** RTDB-shaped Gruppenkasse records (the parser's `id` is the key). */
function expenseToRecord(expense: Expense): Record<string, unknown> {
  const record: Record<string, unknown> = {
    amountCents: expense.amountCents,
    category: expense.category,
    date: expense.date,
    payerId: expense.payerId,
    shares: expense.shares,
    names: expense.names,
    createdBy: expense.createdBy,
    createdByName: expense.createdByName,
    createdAt: expense.createdAt,
    updatedBy: expense.updatedBy,
    updatedByName: expense.updatedByName,
    updatedAt: expense.updatedAt,
  };
  if (expense.description !== undefined) {
    record.description = expense.description;
  }
  return record;
}

function settlementToRecord(settlement: ExpenseSettlement): Record<string, unknown> {
  return {
    fromId: settlement.fromId,
    toId: settlement.toId,
    amountCents: settlement.amountCents,
    date: settlement.date,
    fromName: settlement.fromName,
    toName: settlement.toName,
    createdBy: settlement.createdBy,
    createdByName: settlement.createdByName,
    createdAt: settlement.createdAt,
  };
}

function bookingLogToRecord(entry: BookingLogEntry): Record<string, unknown> {
  const record: Record<string, unknown> = {
    kind: entry.kind,
    refId: entry.refId,
    amountCents: entry.amountCents,
    date: entry.date,
    actorId: entry.actorId,
    actorName: entry.actorName,
    at: entry.at,
  };
  if (entry.category !== undefined) record.category = entry.category;
  if (entry.payerName !== undefined) record.payerName = entry.payerName;
  if (entry.fromName !== undefined) record.fromName = entry.fromName;
  if (entry.toName !== undefined) record.toName = entry.toName;
  return record;
}

/** RTDB-shaped manual item record (the parser's `id` is the key). */
function manualItemToRecord(item: ManualItem): Record<string, unknown> {
  const record: Record<string, unknown> = {
    name: item.name,
    amount: item.amount,
    unit: item.unit,
    category: item.category,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
  };
  if (item.packSize !== undefined) {
    record.packSize = item.packSize;
  }
  if (item.note !== undefined) {
    record.note = item.note;
  }
  return record;
}

/**
 * Sanitize a validated group subtree into the exact RTDB shape to
 * write on import (P6-W02):
 *
 * - only the known namespaces (`info`, `params`, `members`,
 *   `selections`, `manualItems`, `shoppingState`, `shoppingOverrides`,
 *   `survey`, `expenses`, `settlements`, `bookingLog`)
 *   survive; unknown namespaces/fields are dropped,
 * - `info/` keeps its `createdAt`, gets `updatedAt = now`, the name
 *   is trimmed (empty name rejects, the rules require length > 0),
 * - everything else is coerced through the `parsers.ts` sanitizers,
 * - dynamic keys that are not safe path segments are dropped,
 * - manual items without a name are dropped (rules require one).
 *
 * Always writes `info/` + `params/`; optionally-present namespaces
 * are included only when they sanitize to a non-empty record.
 */
export function sanitizeGroupSubtree(
  group: Record<string, unknown>,
  now: number = Date.now(),
): Record<string, unknown> {
  const info = parseGroupInfo(group.info);
  if (!info || info.schemaVersion !== SCHEMA_VERSION) {
    throw new GroupExportError('Exported group info is invalid');
  }
  const name = info.name.trim();
  if (!name) {
    throw new GroupExportError('Exported group has no name');
  }
  const result: Record<string, unknown> = {
    info: {
      name,
      schemaVersion: SCHEMA_VERSION,
      createdAt: info.createdAt,
      updatedAt: now,
      ...(info.description !== undefined ? { description: info.description } : {}),
      ...(info.joinClosed === true ? { joinClosed: true } : {}),
    },
    params: parseTripParams(group.params),
  };

  const members = filterSafeKeys(parseMembers(group.members));
  if (Object.keys(members).length > 0) {
    const memberRecords: Record<string, unknown> = {};
    for (const [memberId, member] of Object.entries(members)) {
      const record: Record<string, unknown> = { joinedAt: member.joinedAt };
      if (member.displayName !== undefined) {
        record.displayName = member.displayName;
      }
      if (member.isAlias === true) {
        // Aliases matter for the Gruppenkasse (guests/children without a
        // device); dropping the flag on import would silently turn
        // them into regular app members.
        record.isAlias = true;
      }
      if (member.wasAlias === true) {
        // Claimed former aliases keep their provenance so an admin can
        // still release the link (and restore guest state) after import.
        record.wasAlias = true;
      }
      memberRecords[memberId] = record;
    }
    result.members = memberRecords;
  }

  const selections = parseSelections(group.selections);
  const selectionRecords: Record<string, unknown> = {};
  for (const bucket of [
    'breakfast',
    'snacks',
    'dinners',
    'drinkRounds',
    'beverages',
    'nonFood',
  ] as const) {
    const entries = filterSafeKeys(selections[bucket]);
    if (Object.keys(entries).length > 0) {
      selectionRecords[bucket] = entries;
    }
  }
  if (Object.keys(selectionRecords).length > 0) {
    result.selections = selectionRecords;
  }

  const manualItems = filterSafeKeys(parseManualItems(group.manualItems));
  const manualRecords: Record<string, unknown> = {};
  for (const [itemId, item] of Object.entries(manualItems)) {
    if (!item.name.trim()) {
      continue;
    }
    manualRecords[itemId] = manualItemToRecord(item);
  }
  if (Object.keys(manualRecords).length > 0) {
    result.manualItems = manualRecords;
  }

  const shoppingState = filterSafeKeys(parseShoppingState(group.shoppingState));
  if (Object.keys(shoppingState).length > 0) {
    result.shoppingState = shoppingState;
  }

  const shoppingOverrides = filterSafeKeys(
    parseShoppingOverrides(group.shoppingOverrides),
  );
  const overrideRecords: Record<string, unknown> = {};
  for (const [itemKey, override] of Object.entries(shoppingOverrides)) {
    const record: Record<string, unknown> = {};
    if (override.vorcrewQty !== undefined) {
      record.vorcrewQty = override.vorcrewQty;
    }
    if (override.excluded !== undefined) {
      record.excluded = override.excluded;
    }
    if (Object.keys(record).length > 0) {
      overrideRecords[itemKey] = record;
    }
  }
  if (Object.keys(overrideRecords).length > 0) {
    result.shoppingOverrides = overrideRecords;
  }

  const survey = parseSurveyResponses(group.survey);
  const surveyRecords: Record<string, unknown> = {};
  for (const [memberId, response] of Object.entries(survey)) {
    const record: Record<string, unknown> = {};
    if (response.diet !== undefined) {
      record.diet = response.diet;
    }
    if (response.dietaryFlags) {
      const dietaryFlags = filterSafeKeys(response.dietaryFlags);
      if (Object.keys(dietaryFlags).length > 0) {
        record.dietaryFlags = dietaryFlags;
      }
    }
    if (response.beverages) {
      const beverages = filterSafeKeys(response.beverages);
      if (Object.keys(beverages).length > 0) {
        record.beverages = beverages;
      }
    }
    if (response.dishVotes) {
      const dishVotes = filterSafeKeys(response.dishVotes);
      if (Object.keys(dishVotes).length > 0) {
        record.dishVotes = dishVotes;
      }
    }
    if (Object.keys(record).length > 0) {
      surveyRecords[memberId] = record;
    }
  }
  if (Object.keys(surveyRecords).length > 0) {
    result.survey = surveyRecords;
  }

  // Gruppenkasse: money records and their audit log must survive the
  // export/import round-trip byte-for-byte (semantically) — balances
  // after an import have to match balances before the export. The
  // strict parsers drop corrupt records, so an import can never
  // smuggle in an expense whose shares do not sum to its total.
  const expenses = filterSafeKeys(parseExpenses(group.expenses));
  if (Object.keys(expenses).length > 0) {
    const expenseRecords: Record<string, unknown> = {};
    for (const [expenseId, expense] of Object.entries(expenses)) {
      expenseRecords[expenseId] = expenseToRecord(expense);
    }
    result.expenses = expenseRecords;
  }

  const settlements = filterSafeKeys(parseExpenseSettlements(group.settlements));
  if (Object.keys(settlements).length > 0) {
    const settlementRecords: Record<string, unknown> = {};
    for (const [settlementId, settlement] of Object.entries(settlements)) {
      settlementRecords[settlementId] = settlementToRecord(settlement);
    }
    result.settlements = settlementRecords;
  }

  const bookingLog = filterSafeKeys(parseBookingLog(group.bookingLog));
  if (Object.keys(bookingLog).length > 0) {
    const logRecords: Record<string, unknown> = {};
    for (const [logId, entry] of Object.entries(bookingLog)) {
      logRecords[logId] = bookingLogToRecord(entry);
    }
    result.bookingLog = logRecords;
  }

  return result;
}

/**
 * Validate + sanitize an import input (parsed export envelope or the
 * raw JSON value from a file) into the RTDB subtree to write.
 */
export function sanitizeGroupExport(
  value: unknown,
  now: number = Date.now(),
): Record<string, unknown> {
  const envelope = validateGroupExportEnvelope(value);
  return sanitizeGroupSubtree(envelope.group, now);
}

/**
 * Flatten a plain-object tree into RTDB multi-path `update()` keys:
 * `{ info: { name: 'X' } }` becomes `{ 'info/name': 'X' }`. Empty
 * objects, `null`/`undefined` leaves and arrays produce no entries
 * (RTDB has no empty nodes; a `null` leaf would delete, which an
 * import into a fresh group never wants). Keys are assumed sanitized
 * (`isSafePathSegment`) by the caller.
 */
export function flattenLeaves(
  value: Record<string, unknown>,
  prefix = '',
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const path = prefix ? `${prefix}/${key}` : key;
    if (isRecord(entry)) {
      Object.assign(result, flattenLeaves(entry, path));
    } else if (
      entry !== null &&
      entry !== undefined &&
      !Array.isArray(entry)
    ) {
      result[path] = entry;
    }
  }
  return result;
}

/**
 * Sanitize a group name (or ID fallback) for use as a download file
 * name: strips path separators and other unsafe file-name characters,
 * then appends `.json`.
 */
export function groupExportFileName(nameOrId: string): string {
  const cleaned = nameOrId
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${cleaned || 'travelhub-gruppe'}.json`;
}
