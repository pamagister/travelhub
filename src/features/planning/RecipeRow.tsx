/**
 * One recipe (or drink) row with a compact, clickable title disclosure.
 * Ingredient quantities are scaled to the current group size; energy
 * remains explicitly per person / per drinker.
 */
import { memo } from 'react';
import type { Food, Recipe } from '../../data/catalog';
import CountStepper from './CountStepper';
import { formatIngredientAmount, formatNumber, instructionSteps } from './format';

export interface RecipeRowProps {
  recipe: Recipe;
  count: number;
  onCountChange(recipeId: string, value: number): void;
  foodsById: ReadonlyMap<string, Food>;
  personCount?: number;
  drinkerCount?: number;
}

interface RecipeEnergy {
  kj: number;
  hasMissingNutrition: boolean;
}

export function recipeEnergy(recipe: Recipe, foodsById: ReadonlyMap<string, Food>): RecipeEnergy {
  let kj = 0;
  let hasMissingNutrition = false;
  for (const ingredient of recipe.ingredients) {
    const amount = recipe.kind === 'drink'
      ? (ingredient.amountPerDrinker ?? 0)
      : (ingredient.amountPerPerson ?? 0);
    const food = ingredient.foodId !== null ? foodsById.get(ingredient.foodId) : undefined;
    if (!food) {
      hasMissingNutrition = true;
      continue;
    }
    kj += (food.kjPerBasis * amount) / 100;
  }
  return { kj, hasMissingNutrition };
}

function RecipeRow({
  recipe, count, onCountChange, foodsById, personCount = 4, drinkerCount = personCount,
}: RecipeRowProps) {
  const isDrink = recipe.kind === 'drink';
  const energy = recipe.countOnly ? null : recipeEnergy(recipe, foodsById);
  const ingredientPeople = isDrink ? drinkerCount : personCount;
  const ingredientLabel = isDrink
    ? `Zutaten für ${formatNumber(ingredientPeople, 0)} Trinker`
    : `Zutaten für ${formatNumber(ingredientPeople, 0)} Personen`;

  return (
    <li className="recipe-row">
      <div className="recipe-row-head">
        {!recipe.countOnly ? (
          <details className="recipe-detail">
            <summary className="recipe-title">{recipe.title}</summary>
            {recipe.description && <p>{recipe.description}</p>}
            {recipe.instructions && (
              <>
                <h4>Zubereitung</h4>
                <ol>
                  {instructionSteps(recipe.instructions).map((step, index) => <li key={index}>{step}</li>)}
                </ol>
              </>
            )}
            <h4>{ingredientLabel}</h4>
            <ul>
              {recipe.ingredients.map((ingredient, index) => {
                const baseAmount = isDrink
                  ? (ingredient.amountPerDrinker ?? 0)
                  : (ingredient.amountPerPerson ?? 0);
                const amount = baseAmount * ingredientPeople;
                const unit = ingredient.unit ?? ingredient.basis ?? '';
                return (
                  <li key={`${ingredient.foodName}-${index}`}>
                    {ingredient.foodName}: {formatIngredientAmount(amount, unit)}{unit ? ` ${unit}` : ''}
                  </li>
                );
              })}
            </ul>
            {energy && (
              <p className="recipe-energy">
                {isDrink
                  ? `Energie pro Trinker: ${energy.hasMissingNutrition ? 'ca. ' : ''}${formatNumber(Math.round(energy.kj), 0)} kJ`
                  : `Energie pro Person: ${energy.hasMissingNutrition ? 'ca. ' : ''}${formatNumber(Math.round(energy.kj), 0)} kJ`}
                {energy.hasMissingNutrition && ' (ungefähre Angabe, da für einzelne Zutaten keine Nährwerte vorliegen)'}
              </p>
            )}
          </details>
        ) : (
          <span className="recipe-title">{recipe.title}</span>
        )}
        <CountStepper
          label={recipe.title}
          value={count}
          onChange={(value) => onCountChange(recipe.id, value)}
        />
      </div>
    </li>
  );
}

export default memo(RecipeRow);
