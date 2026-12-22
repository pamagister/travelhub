/**
 * Compact, collapsed cooking instructions for selected recipes/drinks.
 */
import { useEffect, useMemo, useState } from 'react';
import { RESTAURANT_KJ_PER_PERSON, type Recipe } from '../../data/catalog';
import { DEFAULT_TRIP_PARAMS, EMPTY_SELECTIONS, type PlanSelections, type TripParams } from '../../data/models';
import type { SelectionBucket } from '../../data/paths';
import type { GroupRepositories } from '../../data/repositories';
import { formatIngredientAmount, formatNumber, instructionSteps } from './format';
import type { PlanningCatalog } from './PlanningScreen';
import { RecipeNutritionLine, recipeNutrition } from './RecipeRow';
import { DisclosureToggle } from '../../components/DisclosureToggle';

export interface RecipeInstructionsScreenProps {
  repositories: Pick<GroupRepositories, 'plan'>;
  catalog: PlanningCatalog;
  params?: TripParams;
}

function bucketForKind(kind: Recipe['kind']): SelectionBucket {
  switch (kind) {
    case 'breakfast-basic':
    case 'breakfast-main':
    case 'breakfast-addon': return 'breakfast';
    case 'snack': return 'snacks';
    case 'dinner': return 'dinners';
    case 'drink': return 'drinkRounds';
  }
}

interface KindGroup {
  heading: string;
  match: (recipe: Recipe) => boolean;
}

const KIND_GROUPS: readonly KindGroup[] = [
  {
    heading: 'Frühstück',
    match: (recipe) =>
      recipe.kind === 'breakfast-basic' ||
      recipe.kind === 'breakfast-main' ||
      recipe.kind === 'breakfast-addon',
  },
  {
    heading: 'Zwischenmahlzeit',
    match: (recipe) => recipe.kind === 'snack' && recipe.category !== 'gebaech',
  },
  { heading: 'Abendessen', match: (recipe) => recipe.kind === 'dinner' },
  { heading: 'Gebäck', match: (recipe) => recipe.category === 'gebaech' },
  { heading: 'Drinks', match: (recipe) => recipe.kind === 'drink' },
];

export default function RecipeInstructionsScreen({
  repositories, catalog, params = DEFAULT_TRIP_PARAMS,
}: RecipeInstructionsScreenProps) {
  const [selections, setSelections] = useState<PlanSelections>(EMPTY_SELECTIONS);
  const planRepository = repositories.plan;
  useEffect(() => planRepository.subscribeSelections(setSelections), [planRepository]);

  const foodsById = useMemo(
    () => new Map(catalog.foods.map((food) => [food.id, food])),
    [catalog.foods],
  );
  const countFor = (recipe: Recipe): number => {
    const bucket = selections[bucketForKind(recipe.kind)] ?? {};
    const count = bucket[recipe.id] ?? 0;
    return Number.isFinite(count) && count > 0 ? count : 0;
  };
  const groups = KIND_GROUPS.map((group) => ({
    heading: group.heading,
    // Restaurantbesuch (count-only) first, like in the planning list.
    recipes: catalog.recipes
      .filter((recipe) => group.match(recipe) && countFor(recipe) > 0)
      .sort((a, b) => Number(b.countOnly) - Number(a.countOnly)),
  })).filter((group) => group.recipes.length > 0);
  const totalSelected = groups.reduce((sum, group) => sum + group.recipes.length, 0);
  const drinkers = Math.max(0, params.personen - params.antialkoholiker);

  return (
    <div className="recipe-instructions">
      {totalSelected === 0 ? (
        <section className="panel"><p>Noch keine Gerichte ausgewählt.</p></section>
      ) : groups.map((group) => (
        <section className="panel instructions-category" key={group.heading}>
          <details className="category-section">
            <summary className="category-summary" aria-label={`${group.heading} ein- oder ausklappen`}>
              <h2>{group.heading === 'Frühstück' ? '🥣' : group.heading === 'Zwischenmahlzeit' ? '🥪' : group.heading === 'Abendessen' ? '🍽️' : group.heading === 'Gebäck' ? '🥐': group.heading === 'Drinks' ? '🍹' : ''} {group.heading}</h2>
              <DisclosureToggle />
            </summary>
            <ul className="recipe-list">
              {group.recipes.map((recipe) => {
                const isDrink = recipe.kind === 'drink';
                const scalesWithPersons = recipe.scaleWithPersons !== false;
                const ingredientPeople = scalesWithPersons
                  ? (isDrink ? drinkers : params.personen)
                  : 1;
                const nutrition = recipe.countOnly ? null : recipeNutrition(recipe, foodsById);
                const ingredientLabel = !scalesWithPersons
                  ? 'Zutaten (Rezeptmenge)'
                  : isDrink
                    ? `Zutaten für ${formatNumber(ingredientPeople, 0)} Trinker`
                    : `Zutaten für ${formatNumber(ingredientPeople, 0)} Personen`;
                const nutritionScope = !scalesWithPersons
                  ? 'recipe'
                  : isDrink
                    ? 'drinker'
                    : 'portion';
                return (
                  <li key={recipe.id} className="recipe-row">
                    <details className="recipe-detail global-disclosure-exempt">
                      <summary>
                        <span className="recipe-title">{recipe.title}</span>{' '}
                        <span className="hint">
                          {isDrink ? `${formatNumber(countFor(recipe), 0)}× Runden geplant` : `${formatNumber(countFor(recipe), 0)}× geplant`}
                        </span>
                      </summary>
                      {recipe.countOnly ? <p className="hint">{`Kein Rezept – wird mit ${formatNumber(RESTAURANT_KJ_PER_PERSON, 0)} kJ pro Person in der Energiebilanz verbucht (kein Einkauf).`}</p> : (
                        <>
                          {recipe.description && <p>{recipe.description}</p>}
                          {nutrition && <RecipeNutritionLine nutrition={nutrition} scope={nutritionScope} />}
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
                        </>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
          </details>
        </section>
      ))}
    </div>
  );
}
