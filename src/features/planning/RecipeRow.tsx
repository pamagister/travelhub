/**
 * One recipe (or drink) row with count stepper and read-only detail
 * (Phase 4, P4-W02/P4-W04; §9 recipe detail view).
 *
 * The detail is a native `<details>` element: description and
 * instructions when the seed carries them, ingredients per person
 * (drinks: per drinker), and the per-person energy computed with the
 * §7 Excel convention `kjPerBasis * amount / 100` per ingredient.
 * Ingredients without nutrition data contribute no energy and mark
 * the total as approximate. The count-only restaurantbesuch
 * pseudo-item has no detail/ingredient list at all.
 */

import { memo } from 'react';

import type { Food, Recipe } from '../../data/catalog';
import CountStepper from './CountStepper';
import { formatNumber } from './format';

export interface RecipeRowProps {
  recipe: Recipe;
  count: number;
  /** Stable bucket handler from the parent (keeps memoized rows cheap). */
  onCountChange(recipeId: string, value: number): void;
  foodsById: ReadonlyMap<string, Food>;
}

interface RecipeEnergy {
  kj: number;
  hasMissingNutrition: boolean;
}

/**
 * Per-person (per-drinker for drinks) energy of one recipe using the
 * §7 convention: food.kjPerBasis * amount / 100 per ingredient.
 */
export function recipeEnergy(
  recipe: Recipe,
  foodsById: ReadonlyMap<string, Food>,
): RecipeEnergy {
  let kj = 0;
  let hasMissingNutrition = false;
  for (const ingredient of recipe.ingredients) {
    const amount =
      recipe.kind === 'drink'
        ? (ingredient.amountPerDrinker ?? 0)
        : (ingredient.amountPerPerson ?? 0);
    const food =
      ingredient.foodId !== null ? foodsById.get(ingredient.foodId) : undefined;
    if (!food) {
      hasMissingNutrition = true;
      continue;
    }
    kj += (food.kjPerBasis * amount) / 100;
  }
  return { kj, hasMissingNutrition };
}

function RecipeRow({
  recipe,
  count,
  onCountChange,
  foodsById,
}: RecipeRowProps) {
  const isDrink = recipe.kind === 'drink';
  const energy = recipe.countOnly ? null : recipeEnergy(recipe, foodsById);
  const perPersonLabel = isDrink ? 'pro Trinker' : 'pro Person';

  return (
    <li className="recipe-row">
      <div className="recipe-row-head">
        <span className="recipe-title">{recipe.title}</span>
        <CountStepper
          label={recipe.title}
          value={count}
          onChange={(value) => onCountChange(recipe.id, value)}
        />
      </div>
      {!recipe.countOnly && (
        <details className="recipe-detail">
          <summary>Zutaten und Zubereitung</summary>
          {recipe.description && <p>{recipe.description}</p>}
          {recipe.instructions && (
            <>
              <h4>Zubereitung</h4>
              <p>{recipe.instructions}</p>
            </>
          )}
          <h4>{`Zutaten ${perPersonLabel}`}</h4>
          <ul>
            {recipe.ingredients.map((ingredient, index) => {
              const amount = isDrink
                ? (ingredient.amountPerDrinker ?? 0)
                : (ingredient.amountPerPerson ?? 0);
              const unit = ingredient.unit ?? ingredient.basis ?? '';
              return (
                <li key={`${ingredient.foodName}-${index}`}>
                  {`${ingredient.foodName}: ${formatNumber(amount)}${unit ? ` ${unit}` : ''}`}
                </li>
              );
            })}
          </ul>
          {energy && (
            <p className="recipe-energy">
              {isDrink
                ? `Energie pro Trinker: ${energy.hasMissingNutrition ? 'ca. ' : ''}${formatNumber(Math.round(energy.kj), 0)} kJ`
                : `Energie pro Person: ${energy.hasMissingNutrition ? 'ca. ' : ''}${formatNumber(Math.round(energy.kj), 0)} kJ`}
              {energy.hasMissingNutrition &&
                ' (ungefähre Angabe, da für einzelne Zutaten keine Nährwerte vorliegen)'}
            </p>
          )}
        </details>
      )}
    </li>
  );
}

/** Memoized: a selection change elsewhere must not re-render every row. */
export default memo(RecipeRow);
