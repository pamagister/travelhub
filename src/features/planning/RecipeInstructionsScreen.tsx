/**
 * Compact, collapsed cooking instructions for selected recipes/drinks.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Recipe } from '../../data/catalog';
import { DEFAULT_TRIP_PARAMS, EMPTY_SELECTIONS, type PlanSelections, type TripParams } from '../../data/models';
import type { SelectionBucket } from '../../data/paths';
import type { GroupRepositories } from '../../data/repositories';
import { formatIngredientAmount, formatNumber, instructionSteps } from './format';
import type { PlanningCatalog } from './PlanningScreen';
import { recipeEnergy } from './RecipeRow';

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
  kinds: readonly Recipe['kind'][];
}

const KIND_GROUPS: readonly KindGroup[] = [
  { heading: 'Frühstück', kinds: ['breakfast-basic', 'breakfast-main', 'breakfast-addon'] },
  { heading: 'Snacks', kinds: ['snack'] },
  { heading: 'Abendessen', kinds: ['dinner'] },
  { heading: 'Drinks', kinds: ['drink'] },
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
    recipes: catalog.recipes.filter((recipe) => group.kinds.includes(recipe.kind) && countFor(recipe) > 0),
  })).filter((group) => group.recipes.length > 0);
  const totalSelected = groups.reduce((sum, group) => sum + group.recipes.length, 0);
  const drinkers = Math.max(0, params.personen - params.antialkoholiker);

  return (
    <section className="panel" aria-labelledby="instructions-heading">
      <h2 id="instructions-heading">Rezept-Anleitungen</h2>
      <p>Nur die ausgewählten Gerichte und Drinks – mit Zutaten und Zubereitung. Die Auswahl selbst erfolgt unter „Einkaufsplanung“.</p>
      {totalSelected === 0 ? <p>Noch keine Gerichte ausgewählt.</p> : groups.map((group) => (
        <div key={group.heading} className="instructions-group">
          <h3>{group.heading}</h3>
          <ul className="recipe-list">
            {group.recipes.map((recipe) => {
              const isDrink = recipe.kind === 'drink';
              const ingredientPeople = isDrink ? drinkers : params.personen;
              const energy = recipe.countOnly ? null : recipeEnergy(recipe, foodsById);
              return (
                <li key={recipe.id} className="recipe-row">
                  <details className="recipe-detail">
                    <summary>
                      <span className="recipe-title">{recipe.title}</span>{' '}
                      <span className="hint">
                        {isDrink ? `${formatNumber(countFor(recipe), 0)}× Runden geplant` : `${formatNumber(countFor(recipe), 0)}× geplant`}
                      </span>
                    </summary>
                    {recipe.countOnly ? <p>Kein Rezept – Restaurantbesuch (nur Zählung).</p> : (
                      <>
                        {recipe.description && <p>{recipe.description}</p>}
                        {recipe.instructions && (
                          <>
                            <h4>Zubereitung</h4>
                            <ol>
                              {instructionSteps(recipe.instructions).map((step, index) => <li key={index}>{step}</li>)}
                            </ol>
                          </>
                        )}
                        <h4>{isDrink
                          ? `Zutaten für ${formatNumber(ingredientPeople, 0)} Trinker`
                          : `Zutaten für ${formatNumber(ingredientPeople, 0)} Personen`}</h4>
                        <ul>
                          {recipe.ingredients.map((ingredient, index) => {
                            const baseAmount = isDrink
                              ? (ingredient.amountPerDrinker ?? 0)
                              : (ingredient.amountPerPerson ?? 0);
                            const unit = ingredient.unit ?? ingredient.basis ?? '';
                            return (
                              <li key={`${ingredient.foodName}-${index}`}>
                                {ingredient.foodName}: {formatIngredientAmount(baseAmount * ingredientPeople, unit)}{unit ? ` ${unit}` : ''}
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
                      </>
                    )}
                  </details>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
