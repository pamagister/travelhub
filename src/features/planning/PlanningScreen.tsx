/**
 * Planning UI on the group screen (Phase 4, P4-W02–P4-W05; §9/§10).
 *
 * Subscribes to the plan selections via the injected plan repository
 * (params come from the group screen's own subscription), renders
 * the recipe catalogs with count steppers, the beverages screen and
 * the drinks screen, and feeds params + selections + effective
 * beverage values (stored ?? seed default, never written back) into
 * `calculateTrip` for the live checks panel. Every edit writes
 * exactly one leaf through the repository; the subscription state
 * stays the single source of truth, so remote changes update live.
 * UI text is German (D12); no shopping-list UI here (Phase 5).
 */

import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { calculateTrip } from '../../calc/calculate';
import type { Food, Recipe, ShoppingItem } from '../../data/catalog';
import {
  EMPTY_SELECTIONS,
  type PlanSelections,
  type TripParams,
} from '../../data/models';
import type { SelectionBucket } from '../../data/paths';
import { DisclosureToggle } from '../../components/DisclosureToggle';
import type { GroupRepositories } from '../../data/repositories';
import StatsPanel from '../shopping/StatsPanel';
import BeveragesSection from './BeveragesSection';
import SnackBeveragesSection from './SnackBeveragesSection';
import NonFoodSection, { effectiveNonFoodValues } from './NonFoodSection';
import ChecksPanel from './ChecksPanel';
import { CATEGORY_ICONS } from './categoryIcons';
import { sanitizeCount } from './format';
import RecipeRow from './RecipeRow';

/**
 * Structural catalog view used by the planning UI. `CatalogRepository`
 * satisfies it; tests may pass smaller fakes with the same shape.
 */
export interface PlanningCatalog {
  foods: readonly Food[];
  recipes: readonly Recipe[];
  shoppingItems: readonly ShoppingItem[];
}

export interface PlanningScreenProps {
  /** Repositories for this group; only the plan repository is used. */
  repositories: Pick<GroupRepositories, 'plan'>;
  catalog: PlanningCatalog;
  params: TripParams;
  /** Called when a single-leaf write fails (German error in parent). */
  onWriteError?: () => void;
}

/**
 * Effective beverage values for calc/UI: stored selection when set,
 * otherwise the seed default. Defaults are displayed/computed with
 * but never persisted on load (§13 handoff note).
 */
export function effectiveBeverageValues(
  items: readonly ShoppingItem[],
  stored: Record<string, number>,
): Record<string, number> {
  const effective: Record<string, number> = {};
  for (const item of items) {
    if (item.beverage !== null) {
      effective[item.id] = stored[item.id] ?? item.beverage.defaultValue;
    }
  }
  return effective;
}

function PlanningScreen({
  repositories,
  catalog,
  params,
  onWriteError,
}: PlanningScreenProps) {
  const [selections, setSelections] = useState<PlanSelections>(EMPTY_SELECTIONS);
  const planRepository = repositories.plan;

  useEffect(() => {
    return planRepository.subscribeSelections(setSelections);
  }, [planRepository]);

  const foodsById = useMemo(
    () => new Map(catalog.foods.map((food) => [food.id, food])),
    [catalog.foods],
  );

  const beverageItems = useMemo(
    () => catalog.shoppingItems.filter((item) => item.beverage !== null),
    [catalog.shoppingItems],
  );
  const nonFoodItems = useMemo(
    () => catalog.shoppingItems.filter((item) => item.category === 'Non-Food'),
    [catalog.shoppingItems],
  );
  const effectiveNonFood = useMemo(
    () => effectiveNonFoodValues(nonFoodItems, selections.nonFood ?? {}, params.personen, params.tage),
    [nonFoodItems, selections.nonFood, params.personen, params.tage],
  );
  const effectiveBeverages = useMemo(
    () => effectiveBeverageValues(beverageItems, selections.beverages),
    [beverageItems, selections.beverages],
  );

  const calculation = useMemo(() => {
    const result = calculateTrip(
      {
        personen: params.personen,
        tage: params.tage,
        antialkoholiker: params.antialkoholiker,
        breakfast: selections.breakfast,
        snacks: selections.snacks,
        dinners: selections.dinners,
        drinkRounds: selections.drinkRounds,
        beverages: effectiveBeverages,
        nonFood: effectiveNonFood,
      },
      {
        foods: catalog.foods,
        recipes: catalog.recipes,
        shopping: catalog.shoppingItems,
      },
      {},
    );
    return result;
  }, [params, selections, effectiveBeverages, effectiveNonFood, catalog]);
  const warnings = calculation.warnings;

  const setSelection = useCallback(
    (bucket: SelectionBucket, itemId: string, value: number): void => {
      void planRepository
        .setSelection(bucket, itemId, sanitizeCount(value))
        .catch(() => {
          onWriteError?.();
        });
    },
    [planRepository, onWriteError],
  );

  const setBeverageValue = useCallback(
    (itemId: string, value: number): void => {
      void planRepository
        .setBeverageValue(itemId, Number.isFinite(value) && value > 0 ? value : 0)
        .catch(() => {
          onWriteError?.();
        });
    },
    [planRepository, onWriteError],
  );

  const handleNonFoodCount = useCallback(
    (itemId: string, value: number) => setSelection('nonFood', itemId, value),
    [setSelection],
  );

  // Stable per-bucket handlers so memoized RecipeRows stay cheap.
  const handleBreakfastCount = useCallback(
    (recipeId: string, value: number) => setSelection('breakfast', recipeId, value),
    [setSelection],
  );
  const handleSnackCount = useCallback(
    (recipeId: string, value: number) => setSelection('snacks', recipeId, value),
    [setSelection],
  );
  const handleDinnerCount = useCallback(
    (recipeId: string, value: number) => setSelection('dinners', recipeId, value),
    [setSelection],
  );
  const handleDrinkRounds = useCallback(
    (recipeId: string, value: number) => setSelection('drinkRounds', recipeId, value),
    [setSelection],
  );

  const byKind = (kind: Recipe['kind']): Recipe[] =>
    catalog.recipes.filter((recipe) => recipe.kind === kind);

  const renderRecipes = (
    bucket: SelectionBucket,
    recipes: readonly Recipe[],
    onCountChange: (recipeId: string, value: number) => void,
  ) => (
    <ul className="recipe-list">
      {/* Count-only pseudo-item (Restaurantbesuch) always first; the
          sort is stable, so all other rows keep their catalog order. */}
      {[...recipes]
        .sort((a, b) => Number(b.countOnly) - Number(a.countOnly))
        .map((recipe) => (
          <RecipeRow
            key={recipe.id}
            recipe={recipe}
            count={sanitizeCount(selections[bucket][recipe.id] ?? 0)}
            onCountChange={onCountChange}
            foodsById={foodsById}
            personCount={params.personen}
            drinkerCount={Math.max(0, params.personen - params.antialkoholiker)}
          />
        ))}
    </ul>
  );

  return (
    <div className="planning">
      <ChecksPanel
        warnings={warnings}
        checks={calculation.checks}
        tage={params.tage}
        personen={params.personen}
        kjPerPersonDay={calculation.totals.kjPerPersonDay}
      >
        <StatsPanel
          totals={calculation.totals}
          personen={params.personen}
          tage={params.tage}
          nested
        />
      </ChecksPanel>

      <section className="panel" aria-labelledby="breakfast-heading">
        <details className="category-section">
          <summary
            className="category-summary"
            aria-label="Frühstück ein- oder ausklappen"
          >
            <h2 id="breakfast-heading">
              <span aria-hidden="true">{CATEGORY_ICONS.Frühstück} </span>
              Frühstück
            </h2>
            <DisclosureToggle />
          </summary>
          <h3>Basic</h3>
          {renderRecipes('breakfast', byKind('breakfast-basic'), handleBreakfastCount)}
          <h3>Hauptfrühstücke</h3>
          {renderRecipes('breakfast', byKind('breakfast-main'), handleBreakfastCount)}
          <h3>Extras</h3>
          {renderRecipes('breakfast', byKind('breakfast-addon'), handleBreakfastCount)}
        </details>
      </section>

      <section className="panel" aria-labelledby="snacks-heading">
        <details className="category-section">
          <summary
            className="category-summary"
            aria-label="Zwischenmahlzeit ein- oder ausklappen"
          >
            <h2 id="snacks-heading">
              <span aria-hidden="true">{CATEGORY_ICONS.Zwischenmahlzeit} </span>
              Zwischenmahlzeit
            </h2>
            <DisclosureToggle />
          </summary>
          {renderRecipes(
            'snacks',
            byKind('snack').filter((recipe) => recipe.category !== 'gebaech'),
            handleSnackCount,
          )}
        </details>
      </section>

      <section className="panel" aria-labelledby="dinners-heading">
        <details className="category-section">
          <summary
            className="category-summary"
            aria-label="Abendessen ein- oder ausklappen"
          >
            <h2 id="dinners-heading">
              <span aria-hidden="true">{CATEGORY_ICONS.Abendessen} </span>
              Abendessen
            </h2>
            <DisclosureToggle />
          </summary>
          {renderRecipes('dinners', byKind('dinner'), handleDinnerCount)}
        </details>
      </section>

      {catalog.recipes.some((recipe) => recipe.category === 'gebaech') && (
        <section className="panel" aria-labelledby="gebaech-heading">
          <details className="category-section">
            <summary
              className="category-summary"
              aria-label="Gebäck ein- oder ausklappen"
            >
              <h2 id="gebaech-heading">
                <span aria-hidden="true">{CATEGORY_ICONS.Gebäck} </span>
                Gebäck
              </h2>
              <DisclosureToggle />
            </summary>
            {renderRecipes(
              'snacks',
              catalog.recipes.filter((recipe) => recipe.category === 'gebaech'),
              handleSnackCount,
            )}
          </details>
        </section>
      )}

      <SnackBeveragesSection
        items={beverageItems}
        values={selections.beverages}
        onValueChange={setBeverageValue}
      />

      <BeveragesSection
        items={beverageItems}
        values={selections.beverages}
        onValueChange={setBeverageValue}
      />

      <section className="panel" aria-labelledby="drinks-heading">
        <details className="category-section">
          <summary
            className="category-summary"
            aria-label="Drinks ein- oder ausklappen"
          >
            <h2 id="drinks-heading">
              <span aria-hidden="true">{CATEGORY_ICONS.Drinks} </span>
              Drinks
            </h2>
            <DisclosureToggle />
          </summary>
          <p>Eine Runde versorgt alle Trinker einmal.</p>
          {renderRecipes('drinkRounds', byKind('drink'), handleDrinkRounds)}
        </details>
      </section>

      <NonFoodSection
        items={nonFoodItems}
        values={effectiveNonFood}
        onValueChange={handleNonFoodCount}
      />

    </div>
  );
}

/**
 * Memoized: group-screen re-renders that do not change params,
 * selections, catalog or repositories must not re-render the whole
 * planning catalog.
 */
export default memo(PlanningScreen);
