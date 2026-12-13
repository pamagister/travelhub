/**
 * Domain models for the synced group tree (Phase 3, P3-W01; §5/§8).
 *
 * These types are the typed snapshots the repositories deliver to the UI:
 * raw RTDB values are converted by the pure parsers in `parsers.ts` so
 * missing nodes become defaults and malformed values never reach the UI.
 * Field limits here mirror the `.validate` rules in
 * `database.rules.json` (P3-W03) — writes must stay inside them, or the
 * server rejects the write.
 *
 * Note on the rules' cross-field check: there is deliberately NO
 * `antialkoholiker <= personen` rule in `database.rules.json`. A
 * cross-field rule evaluated on a single-leaf params write would use the
 * merged prospective params, which is safe only while all three fields
 * exist together; it would also reject a legitimate intermediate step
 * (lowering `personen` before lowering `antialkoholiker`). The ranges
 * are enforced per field instead, and `calc/` already derives drinkers
 * as `max(personen - antialkoholiker, 0)`.
 */

/** Schema version stored at `info/schemaVersion` ( §8). */
export const SCHEMA_VERSION = 1;

/** Field limits mirroring `database.rules.json` `.validate` rules. */
export const LIMITS = {
  groupNameMaxLength: 100,
  displayNameMaxLength: 50,
  personen: { min: 1, max: 200 },
  tage: { min: 1, max: 365 },
  antialkoholiker: { min: 0, max: 200 },
  selectionCount: { min: 0, max: 100_000 },
  beverageValue: { min: 0, max: 100_000 },
  manualItemNameMaxLength: 100,
  manualItemUnitMaxLength: 30,
  manualItemCategoryMaxLength: 50,
  manualItemNoteMaxLength: 500,
  shoppingCompletedByMaxLength: 100,
  shoppingCompletedByNameMaxLength: 50,
} as const;

/** `groups/{groupId}/info/` (§8). */
export interface GroupInfo {
  name: string;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
}

/** `groups/{groupId}/params/` — trip planning parameters (D3, §8). */
export interface TripParams {
  personen: number;
  tage: number;
  antialkoholiker: number;
}

/** Defaults used when the `params/` node (or a field) is missing. */
export const DEFAULT_TRIP_PARAMS: TripParams = {
  personen: 4,
  tage: 1,
  antialkoholiker: 0,
};

/**
 * A synced group as seen by the UI: identity plus `info/` and `params/`.
 * `info` is `null` while the group node does not exist (yet) in RTDB;
 * `params` always carries usable defaults.
 */
export interface Group {
  groupId: string;
  info: GroupInfo | null;
  params: TripParams;
}

/**
 * Selection counts/values under `groups/{groupId}/selections/` (§8).
 * Sparse maps: a missing key means 0 (calc contract in `calc/types.ts`).
 */
export interface PlanSelections {
  breakfast: Record<string, number>;
  snacks: Record<string, number>;
  dinners: Record<string, number>;
  drinkRounds: Record<string, number>;
  beverages: Record<string, number>;
  /** Non-Food counts per catalog item id (DRAFT bucket, #11). */
  nonFood: Record<string, number>;
}

export const EMPTY_SELECTIONS: PlanSelections = {
  breakfast: {},
  snacks: {},
  dinners: {},
  drinkRounds: {},
  beverages: {},
  nonFood: {},
};

/**
 * The full planning input for `calc/`: trip params plus all selections.
 * This shape intentionally matches the calc `PlanInput` contract
 * (params flattened over the selection buckets, D2 count model).
 */
export interface Plan extends PlanSelections {
  personen: number;
  tage: number;
  antialkoholiker: number;
}

/** Build a `Plan` from params + selections (e.g. for the calc engine). */
export function buildPlan(params: TripParams, selections: PlanSelections): Plan {
  return {
    personen: params.personen,
    tage: params.tage,
    antialkoholiker: params.antialkoholiker,
    breakfast: selections.breakfast,
    snacks: selections.snacks,
    dinners: selections.dinners,
    drinkRounds: selections.drinkRounds,
    beverages: selections.beverages,
    nonFood: selections.nonFood,
  };
}

/** `groups/{groupId}/members/{memberId}` (§8). `displayName` is optional. */
export interface Member {
  displayName?: string;
  joinedAt: number;
  isAlias?: boolean;
}

/** Shared bring-list record with contributions from multiple members. */
export interface BringItem {
  id: string; name: string; requiredQuantity: number; unit: string; active: boolean; createdBy: string; createdAt: number;
  assignments: Record<string, { memberId: string; quantity: number }>;
}

/** `groups/{groupId}/manualItems/{itemId}` (§8), with the key as `id`. */
export interface ManualItem {
  id: string;
  name: string;
  amount: number;
  unit: string;
  category: string;
  packSize?: number;
  note?: string;
  createdBy: string;
  createdAt: number;
}

/** Input for creating/replacing one manual item record. */
export type ManualItemInput = Omit<ManualItem, 'id'> & { id: string };

/**
 * `groups/{groupId}/shoppingState/{itemKey}` (§8). The attribution
 * fields are written together with `completed` by the client but are
 * optional in the model so unchecking can store a bare record.
 */
export interface ShoppingStateEntry {
  completed: boolean;
  completedBy?: string;
  completedByName?: string;
  completedAt?: number;
}

export type ShoppingState = Record<string, ShoppingStateEntry>;

/**
 * `groups/{groupId}/shoppingOverrides/{itemKey}` (D9, §8): Vorcrew
 * quantity subtracted before pack rounding, and the exclude flag.
 */
export interface ShoppingOverride {
  vorcrewQty?: number;
  excluded?: boolean;
}

export type ShoppingOverrides = Record<string, ShoppingOverride>;

/** Input for creating a group (P3-W02): name plus the trip parameters. */
export interface CreateGroupInput {
  name: string;
  personen: number;
  tage: number;
  antialkoholiker: number;
}

/** Unsubscribe function returned by every repository subscription. */
export type Unsubscribe = () => void;
