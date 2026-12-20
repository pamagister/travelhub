import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { SurveyResponses } from '../../data/models';
import SurveyStatsPanel from './SurveyStatsPanel';
import type { SurveyBeverageOption, SurveyDishOption } from './surveyOptions';

describe('SurveyStatsPanel bars', () => {
  it('scales drink amounts and dish votes by length using one fill style', () => {
    const beverageOptions: SurveyBeverageOption[] = [
      { key: 'beer', label: 'Bier', group: 'bier' },
      { key: 'wine', label: 'Wein', group: 'wein' },
    ];
    const dishOptions: SurveyDishOption[] = [
      { id: 'pizza', title: 'Pizza', group: 'dinner' },
      { id: 'salad', title: 'Salat', group: 'dinner' },
    ];
    const responses: SurveyResponses = {
      'member-1': {
        beverages: { beer: 'much', wine: 'little' },
        dishVotes: { pizza: 'prefer', salad: 'prefer' },
      },
      'member-2': { dishVotes: { pizza: 'prefer' } },
    };

    const { container } = render(
      <SurveyStatsPanel
        responses={responses}
        beverageOptions={beverageOptions}
        dishOptions={dishOptions}
        memberCount={2}
        loaded
      />,
    );
    const bars = Array.from(
      container.querySelectorAll<HTMLElement>('.survey-stat-bar'),
    );
    const fills = bars.map((bar) => bar.querySelector<HTMLElement>('.survey-stat-fill'));

    expect(bars).toHaveLength(4);
    const widths = fills.map((fill) =>
      Number.parseFloat(fill?.style.width ?? '0'),
    );
    expect(widths[0]).toBe(100);
    expect(widths[1]).toBeCloseTo(100 / 3);
    expect(widths[2]).toBe(100);
    expect(widths[3]).toBe(50);
    expect(fills.every((fill) => fill?.className === 'survey-stat-fill')).toBe(true);

    // Average sits before the bar, cumulative sum alone behind it.
    const firstRow = container.querySelector('.survey-stat-row');
    expect(Array.from(firstRow?.children ?? []).map((child) => child.className)).toEqual([
      'survey-stat-label',
      'survey-stat-average',
      'survey-stat-bar',
      'survey-stat-value',
    ]);
    expect(firstRow?.querySelector('.survey-stat-average')?.textContent).toBe('Ø 1,5');
    expect(firstRow?.querySelector('.survey-stat-value')?.textContent).toBe('3');
  });
});
