/**
 * Recipe instructions page (#9): read-only cooking instructions for
 * the preselected recipes/drinks only (selection count > 0), grouped
 * by meal kind. Subscribes to the plan selections via the injected
 * plan repository; the count-only restaurantbesuch pseudo-item is
 * listed without ingredients/instructions. UI text is German (D12).
 */

import { useEffect, useMemo, useState } from 'react';

import type { Recipe } from '../../data/catalog';
import {
  EMPTY_SELECTIONS,
  type PlanSelections,
} from '../../data/models';
import type { SelectionBucket } from '../../data/paths';
import type { GroupRepositories } from '../../data/repositories';
import { formatNumber } from './format';
import type { PlanningCatalog } from './PlanningScreen';
import { recipeEnergy } from './RecipeRow';

export interface RecipeInstructionsScreenProps {
  repositories: Pick<GroupRepositories, 'plan'>;
  catalog: PlanningCatalog;
}

function bucketForKind(kind: Recipe['kind']): SelectionBucket {
  switch (kind) {
    case 'breakfast-basic':
    case 'breakfast-main':
    case 'breakfast-addon':
      return 'breakfast';
    case 'snack':
      return 'snacks';
    case 'dinner':
      return 'dinners';
    case 'drink':
      return 'drinkRounds';
  }
}

interface KindGroup {
  heading: string;
  kinds: readonly Recipe['kind'][];
}

const KIND_GROUPS: readonly KindGroup[] = [
  {
    heading: 'Frühstück',
    kinds: ['breakfast-basic', 'breakfast-main', 'breakfast-addon'],
  },
  { heading: 'Snacks', kinds: ['snack'] },
  { heading: 'Abendessen', kinds: ['dinner'] },
  { heading: 'Drinks', kinds: ['drink'] },
];

export default function RecipeInstructionsScreen({
  repositories,
  catalog,
}: RecipeInstructionsScreenProps) {
  const [selections, setSelections] =
    useState<PlanSelections>(EMPTY_SELECTIONS);
  const planRepository = repositories.plan;

  useEffect(() => {
    return planRepository.subscribeSelections(setSelections);
  }, [planRepository]);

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
    recipes: catalog.recipes.filter(
      (recipe) => group.kinds.includes(recipe.kind) && countFor(recipe) > 0,
    ),
  })).filter((group) => group.recipes.length > 0);

  const totalSelected = groups.reduce(
    (sum, group) => sum + group.recipes.length,
    0,
  );

  return (
    <section className="panel" aria-labelledby="instructions-heading">
      <h2 id="instructions-heading">Rezept-Anleitungen</h2>
      <p>
        Nur die ausgewählten Gerichte und Drinks – mit Zutaten und
        Zubereitung. Die Auswahl selbst erfolgt unter „Auswahl der
        Menüs und Positionen“.
      </p>
      {totalSelected === 0 ? (
        <p>Noch keine Gerichte ausgewählt.</p>
      ) : (
        groups.map((group) => (
          <div key={group.heading} className="instructions-group">
            <h3>{group.heading}</h3>
            <ul className="recipe-list">
              {group.recipes.map((recipe) => {
                const isDrink = recipe.kind === 'drink';
                const energy = recipe.countOnly
                  ? null
                  : recipeEnergy(recipe, foodsById);
                const perPersonLabel = isDrink
                  ? 'pro Trinker'
                  : 'pro Person';
                return (
                  <li key={recipe.id} className="recipe-row">
                    <details className="recipe-detail" open>
                      <summary>
                        <span className="recipe-title">{recipe.title}</span>{' '}
                        <span className="hint">
                          {isDrink
                            ? `${formatNumber(countFor(recipe), 0)}× Runden geplant`
                            : `${formatNumber(countFor(recipe), 0)}× geplant`}
                        </span>
                      </summary>
                      {recipe.countOnly ? (
                        <p>Kein Rezept – Restaurantbesuch (nur Zählung).</p>
                      ) : (
                        <>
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
                              const unit =
                                ingredient.unit ?? ingredient.basis ?? '';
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
                        </>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
