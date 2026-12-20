/**
 * One recipe (or drink) row with a compact, clickable title disclosure.
 * Ingredient quantities are scaled to the current group size; energy
 * remains explicitly per person / per drinker.
 */
import { memo } from 'react';
import {
  RESTAURANT_KJ_PER_PERSON,
  foodKjPerBasis,
  type Food,
  type Recipe,
} from '../../data/catalog';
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

export interface RecipeNutrition {
  kj: number;
  protein: number;
  fat: number;
  carbs: number;
}

/** Nutrition per portion (per person, or per drinker for drinks). */
export function recipeNutrition(recipe: Recipe, foodsById: ReadonlyMap<string, Food>): RecipeNutrition {
  let kj = 0;
  let protein = 0;
  let fat = 0;
  let carbs = 0;
  for (const ingredient of recipe.ingredients) {
    const amount = recipe.kind === 'drink'
      ? (ingredient.amountPerDrinker ?? 0)
      : (ingredient.amountPerPerson ?? 0);
    const food = ingredient.foodId !== null ? foodsById.get(ingredient.foodId) : undefined;
    if (!food) continue;
    kj += (foodKjPerBasis(food) * amount) / 100;
    protein += (food.proteinPer100 * amount * food.gramsPerBasis) / 100;
    fat += (food.fatPer100 * amount * food.gramsPerBasis) / 100;
    carbs += (food.carbsPer100 * amount * food.gramsPerBasis) / 100;
  }
  return { kj, protein, fat, carbs };
}

export type NutritionScope = 'portion' | 'recipe' | 'drinker';

/**
 * Emoji-only nutrition line per portion, e.g. "🔥 850 kJ 🥚 23 g 🧈 10 g 🌾 55 g".
 * The aria-label spells the values out for screen readers.
 */
export function RecipeNutritionLine({ nutrition, scope = 'portion' }: { nutrition: RecipeNutrition; scope?: NutritionScope }) {
  const kj = formatNumber(Math.round(nutrition.kj), 0);
  const protein = formatNumber(Math.round(nutrition.protein), 0);
  const fat = formatNumber(Math.round(nutrition.fat), 0);
  const carbs = formatNumber(Math.round(nutrition.carbs), 0);
  const scopeLabel = scope === 'recipe' ? 'pro Rezept' : scope === 'drinker' ? 'pro Trinker' : 'pro Portion';
  return (
    <p
      className="recipe-energy"
      aria-label={`${kj} Kilojoule, ${protein} Gramm Protein, ${fat} Gramm Fett, ${carbs} Gramm Kohlenhydrate ${scopeLabel}`}
    >
      {`🔥 ${kj} kJ 🥚 ${protein} g 🧈 ${fat} g 🌾 ${carbs} g`}
    </p>
  );
}

function RecipeRow({
  recipe, count, onCountChange, foodsById, personCount = 4, drinkerCount = personCount,
}: RecipeRowProps) {
  const isDrink = recipe.kind === 'drink';
  const scalesWithPersons = recipe.scaleWithPersons !== false;
  const nutrition = recipe.countOnly ? null : recipeNutrition(recipe, foodsById);
  const ingredientPeople = scalesWithPersons
    ? (isDrink ? drinkerCount : personCount)
    : 1;
  // Unscaled recipes store the absolute recipe amount. The planning display
  // still shows nutrition per person, so divide the full recipe by the
  // group/trip person count. Scaled recipes are already per portion/person.
  const nutritionPeople = scalesWithPersons ? 1 : personCount;
  const displayNutrition = nutrition && nutritionPeople > 0
    ? {
        kj: nutrition.kj / nutritionPeople,
        protein: nutrition.protein / nutritionPeople,
        fat: nutrition.fat / nutritionPeople,
        carbs: nutrition.carbs / nutritionPeople,
      }
    : nutrition;
  const nutritionScope = !scalesWithPersons && personCount > 0
    ? 'portion'
    : !scalesWithPersons
      ? 'recipe'
      : isDrink
        ? 'drinker'
        : 'portion';
  const ingredientLabel = !scalesWithPersons
    ? 'Zutaten (Rezeptmenge)'
    : isDrink
      ? `Zutaten für ${formatNumber(ingredientPeople, 0)} Trinker`
      : `Zutaten für ${formatNumber(ingredientPeople, 0)} Personen`;

  return (
    <li className="recipe-row">
      <div className="recipe-row-head">
        {!recipe.countOnly ? (
          <details className="recipe-detail">
            <summary className="recipe-title">{recipe.title}</summary>
            {recipe.description && <p>{recipe.description}</p>}
            {displayNutrition && <RecipeNutritionLine nutrition={displayNutrition} scope={nutritionScope} />}
            <h4>{ingredientLabel}</h4>
            <ul>
              {recipe.ingredients.map((ingredient, index) => {
                const baseAmount = isDrink
                  ? ingredient.amountPerDrinker
                  : ingredient.amountPerPerson;
                const unit = ingredient.unit ?? '';
                return (
                  <li key={`${ingredient.foodName}-${index}`}>
                    {baseAmount === null
                      ? ingredient.foodName
                      : `${ingredient.foodName}: ${formatIngredientAmount((baseAmount ?? 0) * ingredientPeople, unit)}${unit ? ` ${unit}` : ''}`}
                  </li>
                );
              })}
            </ul>
            {recipe.instructions && (
              <>
                <h4>Zubereitung</h4>
                <ol>
                  {instructionSteps(recipe.instructions).map((step, index) => <li key={index}>{step}</li>)}
                </ol>
              </>
            )}
          </details>
        ) : (
          <details className="recipe-detail">
            <summary className="recipe-title">{recipe.title}</summary>
            <p className="hint">
              {`Wird mit ${formatNumber(RESTAURANT_KJ_PER_PERSON, 0)} kJ pro Person in der Energiebilanz verbucht – kein Einkauf, keine Zutaten.`}
            </p>
          </details>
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
