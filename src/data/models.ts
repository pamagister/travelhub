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
  groupDescriptionMaxLength: 100,
  displayNameMaxLength: 20,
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
  expenseAmountCents: { min: 1, max: 10_000_000 },
  expenseCategoryMaxLength: 50,
  expenseDescriptionMaxLength: 100,
  expenseNameMaxLength: 50,
  costFactor: { min: 0, max: 10 },
} as const;

/** `groups/{groupId}/info/` (§8). */
export interface GroupInfo {
  name: string;
  /**
   * Optional short group description (max 100 chars; D3): set when the
   * group is created or edited in the group settings. Missing = none.
   */
  description?: string;
  /**
   * When `true`, fresh identities cannot create new member records and
   * must claim a free guest alias or be pre-assigned by an admin.
   * Missing/`false` means open for new members. The narrow `joinOptions`
   * branch exposes the admission state and free guest labels pre-join.
   */
  joinClosed?: boolean;
  /** Archived groups stay accessible, but are demoted on the local landing page. */
  archived?: boolean;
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
  /** Relative share weight for future expense bookings; missing means 1. */
  costFactor?: number;
  isAlias?: boolean;
  /** Set when a guest alias was claimed by a real user (#59); no UI badge. */
  wasAlias?: boolean;
}

/** Public, non-member onboarding data only; never includes group content. */
export interface JoinOptions {
  /** False until an admin has populated the pre-join guest index. */
  ready: boolean;
  joinClosed: boolean;
  guests: Record<string, string>;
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

/** Personal diet preference; missing means "not answered". */
export type SurveyDiet = 'all' | 'vegetarian' | 'vegan';

/**
 * Optional personal extras in the Ernährung card. These are toggles, not
 * mandatory answers, so a missing flag means "not set" (not "no").
 */
export type SurveyDietaryFlag = 'lactoseFree' | 'glutenFree' | 'nutAllergy';

/** Beverage amount preference; missing means no selection (weight 0). */
export type DrinkPreference = 'little' | 'medium' | 'much';

/** Dish vote; missing means neutral (no vote). */
export type DishVote = 'prefer' | 'veto';

/** One member's personal survey answers. Sparse maps: neutral/cleared leaves are missing. */
export interface SurveyResponse {
  diet?: SurveyDiet;
  dietaryFlags?: Partial<Record<SurveyDietaryFlag, boolean>>;
  beverages?: Record<string, DrinkPreference>;
  dishVotes?: Record<string, DishVote>;
}

/** All survey answers keyed by memberId. */
export type SurveyResponses = Record<string, SurveyResponse>;

/**
 * `groups/{groupId}/shoppingOverrides/{itemKey}` (D9, §8): Vorcrew
 * quantity subtracted before pack rounding, and the exclude flag.
 */
export interface ShoppingOverride {
  vorcrewQty?: number;
  excluded?: boolean;
}

export type ShoppingOverrides = Record<string, ShoppingOverride>;

/**
 * One shared-cash booking (`groups/{groupId}/expenses/{expenseId}`, Gruppenkasse).
 *
 * Money is integer cents only — never floats. `shares` maps every
 * participating member ID to their exact cent share (including a possible
 * 0 share); the invariant `sum(shares) === amountCents` is enforced by
 * the calc layer, the write-side sanitizers and the snapshot parser
 * (an expense breaking it is dropped on read instead of corrupting
 * balances). `names` is a snapshot of display names for the payer and
 * all participants at booking time, so renamed/deleted members keep a
 * readable label in balances and in the booking log. `date` is the
 * local expense day (`YYYY-MM-DD`) and is distinct from the audit
 * timestamps: `createdBy*`/`createdAt` record who entered the booking
 * when, `updatedBy*`/`updatedAt` the last edit.
 */
export interface Expense {
  id: string;
  amountCents: number;
  category: string;
  description?: string;
  date: string;
  payerId: string;
  shares: Record<string, number>;
  names: Record<string, string>;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  updatedBy: string;
  updatedByName: string;
  updatedAt: number;
}

/** Input for creating/replacing one expense record. */
export type ExpenseInput = Expense;

/**
 * One recorded compensation payment between two people
 * (`groups/{groupId}/settlements/{settlementId}`): `fromId` paid
 * `amountCents` to `toId` on `date`. Settlements are real bookings
 * that offset balances; merely ticking a suggested transfer without
 * storing it would let recomputed suggestions contradict reality.
 */
export interface ExpenseSettlement {
  id: string;
  fromId: string;
  toId: string;
  amountCents: number;
  date: string;
  fromName: string;
  toName: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
}

/** Kinds of entries in the append-only booking log (`bookingLog/`). */
export type BookingLogKind =
  | 'expense-created'
  | 'expense-updated'
  | 'expense-deleted'
  | 'settlement-created'
  | 'settlement-deleted';

/**
 * One append-only audit entry (`groups/{groupId}/bookingLog/{logId}`):
 * who did what to which booking when — visible to the whole crew and
 * kept even after the booking itself is edited or deleted (the entry
 * carries the amount/category/date snapshot of the action).
 */
export interface BookingLogEntry {
  id: string;
  kind: BookingLogKind;
  refId: string;
  amountCents: number;
  date: string;
  category?: string;
  payerName?: string;
  fromName?: string;
  toName?: string;
  actorId: string;
  actorName: string;
  at: number;
}

/** Input for creating a group (P3-W02): name plus the trip parameters. */
export interface CreateGroupInput {
  name: string;
  /** Optional group description (max 100 chars); omitted/empty means none. */
  description?: string;
  personen: number;
  tage: number;
  antialkoholiker: number;
}

/** Unsubscribe function returned by every repository subscription. */
export type Unsubscribe = () => void;
