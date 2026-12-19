/**
 * Realtime Database path builders for the synced group tree (§8).
 *
 * Every repository write targets exactly one of these leaf/record paths
 * (per-record writes, never whole-namespace overwrites). Builders throw
 * on structurally invalid group IDs or path segments so a programming
 * error fails locally instead of writing to a wrong location.
 */

import { isValidGroupId } from './groupId';

/** Selection buckets under `groups/{groupId}/selections/` (§8). */
export type SelectionBucket =
  | 'breakfast'
  | 'snacks'
  | 'dinners'
  | 'drinkRounds'
  | 'beverages'
  | 'nonFood';

export const SELECTION_BUCKETS: readonly SelectionBucket[] = [
  'breakfast',
  'snacks',
  'dinners',
  'drinkRounds',
  'beverages',
  'nonFood',
] as const;

function assertGroupId(groupId: string): string {
  if (!isValidGroupId(groupId)) {
    throw new TypeError(`Invalid group ID: ${JSON.stringify(groupId)}`);
  }
  return groupId;
}

/**
 * Assert a value is usable as a single RTDB path segment (no `/`, `.`,
 * `$`, `#`, `[`, `]` and non-empty). Recipe/item/member IDs in this app
 * are seed IDs or UUIDs, which satisfy this by construction.
 */
export function assertPathSegment(segment: string, label: string): string {
  if (
    !segment ||
    /[/.$#[\]]/.test(segment) ||
    segment.trim() !== segment
  ) {
    throw new TypeError(`Invalid ${label}: ${JSON.stringify(segment)}`);
  }
  return segment;
}

export function groupPath(groupId: string): string {
  return `groups/${assertGroupId(groupId)}`;
}

export function groupInfoPath(groupId: string): string {
  return `${groupPath(groupId)}/info`;
}

export function groupNamePath(groupId: string): string {
  return `${groupInfoPath(groupId)}/name`;
}

export function groupParamsPath(groupId: string): string {
  return `${groupPath(groupId)}/params`;
}

export function tripParamPath(
  groupId: string,
  field: 'personen' | 'tage' | 'antialkoholiker',
): string {
  return `${groupParamsPath(groupId)}/${field}`;
}

export function membersPath(groupId: string): string {
  return `${groupPath(groupId)}/members`;
}

export function joinOptionsPath(groupId: string): string {
  return `${groupPath(groupId)}/joinOptions`;
}

export function memberPath(groupId: string, memberId: string): string {
  return `${membersPath(groupId)}/${assertPathSegment(memberId, 'member ID')}`;
}

export function selectionsPath(groupId: string): string {
  return `${groupPath(groupId)}/selections`;
}

export function selectionBucketPath(
  groupId: string,
  bucket: SelectionBucket,
): string {
  return `${selectionsPath(groupId)}/${bucket}`;
}

export function selectionPath(
  groupId: string,
  bucket: SelectionBucket,
  itemId: string,
): string {
  return `${selectionBucketPath(groupId, bucket)}/${assertPathSegment(itemId, 'selection ID')}`;
}

export function bringItemsPath(groupId: string): string {
  return `${groupPath(groupId)}/bringItems`;
}
export function bringItemPath(groupId: string, itemId: string): string {
  return `${bringItemsPath(groupId)}/${assertPathSegment(itemId, 'bring item ID')}`;
}

export function manualItemsPath(groupId: string): string {
  return `${groupPath(groupId)}/manualItems`;
}

export function manualItemPath(groupId: string, itemId: string): string {
  return `${manualItemsPath(groupId)}/${assertPathSegment(itemId, 'manual item ID')}`;
}

export function shoppingStatePath(groupId: string): string {
  return `${groupPath(groupId)}/shoppingState`;
}

export function shoppingStateItemPath(
  groupId: string,
  itemKey: string,
): string {
  return `${shoppingStatePath(groupId)}/${assertPathSegment(itemKey, 'shopping item key')}`;
}

export function shoppingOverridesPath(groupId: string): string {
  return `${groupPath(groupId)}/shoppingOverrides`;
}

export function shoppingOverrideItemPath(
  groupId: string,
  itemKey: string,
): string {
  return `${shoppingOverridesPath(groupId)}/${assertPathSegment(itemKey, 'shopping item key')}`;
}

export function expensesPath(groupId: string): string {
  return `${groupPath(groupId)}/expenses`;
}
export function expensePath(groupId: string, expenseId: string): string {
  return `${expensesPath(groupId)}/${assertPathSegment(expenseId, 'expense ID')}`;
}

export function settlementsPath(groupId: string): string {
  return `${groupPath(groupId)}/settlements`;
}
export function settlementPath(groupId: string, settlementId: string): string {
  return `${settlementsPath(groupId)}/${assertPathSegment(settlementId, 'settlement ID')}`;
}

export function bookingLogPath(groupId: string): string {
  return `${groupPath(groupId)}/bookingLog`;
}
export function bookingLogEntryPath(groupId: string, logId: string): string {
  return `${bookingLogPath(groupId)}/${assertPathSegment(logId, 'booking log ID')}`;
}

/** Personal survey answers (`groups/{groupId}/survey/{memberId}`). */
export function surveyPath(groupId: string): string {
  return `${groupPath(groupId)}/survey`;
}
export function surveyMemberPath(
  groupId: string,
  memberId: string,
): string {
  return `${surveyPath(groupId)}/${assertPathSegment(memberId, 'member ID')}`;
}
export function surveyDietPath(
  groupId: string,
  memberId: string,
): string {
  return `${surveyMemberPath(groupId, memberId)}/diet`;
}
export function surveyDietaryFlagPath(
  groupId: string,
  memberId: string,
  flag: string,
): string {
  return `${surveyMemberPath(groupId, memberId)}/dietaryFlags/${assertPathSegment(
    flag,
    'dietary flag',
  )}`;
}
export function surveyBeveragePath(
  groupId: string,
  memberId: string,
  beverageKey: string,
): string {
  return `${surveyMemberPath(groupId, memberId)}/beverages/${assertPathSegment(
    beverageKey,
    'beverage key',
  )}`;
}
export function surveyDishVotePath(
  groupId: string,
  memberId: string,
  recipeId: string,
): string {
  return `${surveyMemberPath(groupId, memberId)}/dishVotes/${assertPathSegment(
    recipeId,
    'dish ID',
  )}`;
}
