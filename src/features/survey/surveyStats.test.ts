import { describe, expect, it } from 'vitest';

import type { SurveyResponses } from '../../data/models';
import type { SurveyBeverageOption, SurveyDishOption } from './surveyOptions';
import { computeSurveyStats, filterSurveyResponses } from './surveyStats';

const beverages: SurveyBeverageOption[] = [
  { key: 'bier', label: 'Bier', group: 'bier' },
  { key: 'wein-rot', label: 'Rotwein', group: 'wein' },
  { key: 'gin-tonic', label: 'Gin Tonic', group: 'drinks' },
];
const dishes: SurveyDishOption[] = [
  { id: 'pizza', title: 'Pizza', group: 'dinner' },
  { id: 'salat', title: 'Salat', group: 'snack' },
  { id: 'stale-dish', title: 'Alt', group: 'dinner' },
];

describe('computeSurveyStats', () => {
  it('counts answers, unanswered diet and ignores stale/invalid keys', () => {
    const responses: SurveyResponses = {
      'member-1': {
        diet: 'vegetarian',
        dietaryFlags: { lactoseFree: true, nutAllergy: true },
        beverages: { bier: 'much', 'wein-rot': 'little' },
        dishVotes: { pizza: 'prefer', salat: 'veto' },
      },
      'member-2': {
        diet: 'vegan',
        dietaryFlags: { lactoseFree: true, glutenFree: true },
        beverages: { bier: 'little', 'wein-rot': 'medium' },
        dishVotes: { pizza: 'prefer' },
      },
      'member-3': {
        diet: 'all',
        beverages: { bier: 'medium' },
        dishVotes: { salat: 'veto' },
      },
      // Only stale/invalid entries: ignored, not a respondent.
      'member-4': {
        beverages: { stale: 'much', bier: 'lots' as never },
        dishVotes: { 'removed-dish': 'prefer', pizza: 'maybe' as never },
      },
    };

    const stats = computeSurveyStats(responses, beverages, dishes, 5);

    expect(stats.respondentCount).toBe(3);
    expect(stats.memberCount).toBe(5);
    expect(stats.diet).toEqual({
      all: 1,
      vegetarian: 1,
      vegan: 1,
      unanswered: 2,
    });
    expect(stats.dietaryFlags).toEqual({
      lactoseFree: 2,
      glutenFree: 1,
      nutAllergy: 1,
    });

    const beer = stats.beverages.find((option) => option.key === 'bier')!;
    expect(beer).toEqual({
      key: 'bier',
      label: 'Bier',
      group: 'bier',
      little: 1,
      medium: 1,
      much: 1,
      answered: 3,
      weight: 6,
      // Average per person in the whole group: 6 / 5 persons, not /3 answered.
      average: 1.2,
    });
    const wine = stats.beverages.find((option) => option.key === 'wein-rot')!;
    expect(wine).toMatchObject({
      little: 1,
      medium: 1,
      much: 0,
      answered: 2,
      weight: 3,
    });

    expect(stats.dishes.find((dish) => dish.id === 'pizza')).toMatchObject({
      prefer: 2,
      veto: 0,
    });
    expect(stats.dishes.find((dish) => dish.id === 'salat')).toMatchObject({
      prefer: 0,
      veto: 2,
    });
    expect(stats.dishes.find((dish) => dish.id === 'stale-dish')).toMatchObject({
      prefer: 0,
      veto: 0,
    });

    expect(stats.topFavourites.map((dish) => dish.id)).toEqual(['pizza']);
    expect(stats.mostVetoed.map((dish) => dish.id)).toEqual(['salat']);
  });

  it('accumulates drink weights 1/2/3 and ignores unanswered beverages', () => {
    const responses: SurveyResponses = {
      'member-1': { beverages: { bier: 'much' } },
      'member-2': { beverages: { bier: 'much' } },
      'member-3': { beverages: { bier: 'medium' } },
      'member-4': { beverages: { bier: 'little' } },
      'member-5': {},
    };

    const stats = computeSurveyStats(responses, beverages, dishes, 5);
    const beer = stats.beverages.find((option) => option.key === 'bier')!;

    expect(beer).toMatchObject({
      little: 1,
      medium: 1,
      much: 2,
      answered: 4,
      weight: 9,
    });
  });

  it('filters out responses of members who are not eligible persons', () => {
    const responses: SurveyResponses = {
      'member-1': { diet: 'all' },
      'member-2': { beverages: { bier: 'much' } },
      // Unclaimed guest alias with stale votes from an earlier claim:
      // must not count as a third respondent.
      'guest-alias': { diet: 'vegan', beverages: { bier: 'much' } },
    };
    const eligible = new Set(['member-1', 'member-2']);

    const filtered = filterSurveyResponses(responses, eligible);

    expect(Object.keys(filtered)).toEqual(['member-1', 'member-2']);
    const stats = computeSurveyStats(filtered, beverages, dishes, 2);
    expect(stats.respondentCount).toBe(2);
    expect(stats.diet.vegan).toBe(0);
    expect(stats.beverages.find((option) => option.key === 'bier')!.answered).toBe(1);
  });

  it('keeps catalog order for ties and handles empty input', () => {
    const responses: SurveyResponses = {
      'member-1': { dishVotes: { pizza: 'prefer', salat: 'prefer' } },
    };
    const stats = computeSurveyStats(responses, beverages, dishes, 2);
    expect(stats.topFavourites.map((dish) => dish.id)).toEqual([
      'pizza',
      'salat',
    ]);
    expect(stats.mostVetoed).toEqual([]);

    const empty = computeSurveyStats({}, beverages, dishes, 3);
    expect(empty.respondentCount).toBe(0);
    expect(empty.diet).toEqual({
      all: 0,
      vegetarian: 0,
      vegan: 0,
      unanswered: 3,
    });
    expect(empty.beverages.every((option) => option.answered === 0)).toBe(true);
    expect(empty.beverages.every((option) => option.weight === 0)).toBe(true);
    expect(empty.beverages.every((option) => option.average === 0)).toBe(true);
    expect(empty.dietaryFlags).toEqual({ lactoseFree: 0, glutenFree: 0, nutAllergy: 0 });
    expect(empty.dishes.every((dish) => dish.prefer === 0 && dish.veto === 0)).toBe(
      true,
    );
    expect(empty.topFavourites).toEqual([]);
    expect(empty.mostVetoed).toEqual([]);
  });
});