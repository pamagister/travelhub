import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { TripTotals } from '../../calc/types';
import StatsPanel from './StatsPanel';

const TOTALS: TripTotals = {
  totalKj: 10000,
  totalKjExDrinks: 8000,
  kjPerPersonDay: 10000 / 56,
  kjPerPersonDayExDrinks: 8000 / 56,
  restaurantKj: 1000,
  energyBreakdown: {
    grundnahrungsmittel: 4000,
    uebrigeLebensmittel: 2000,
    snacks: 1000,
    getraenke: 2000,
    restaurant: 1000,
  },
  costBreakdown: {
    grundnahrungsmittel: 20,
    uebrigeLebensmittel: 10,
    snacks: 10,
    alkoholfrei: 10,
    alkoholisch: 50,
    nonFood: 0,
  },
  totalPrice: 100,
  totalWeightKg: 12,
  missingPriceItems: [],
  missingWeightItems: [],
};

afterEach(() => cleanup());

describe('StatsPanel breakdown bars', () => {
  it('renders compact energy and cost bars with values and shares', () => {
    render(<StatsPanel totals={TOTALS} personen={8} tage={7} />);

    expect(screen.getByRole('heading', { name: 'Energie nach Quelle' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kosten nach Quelle' })).toBeInTheDocument();

    // Energy segments (incl. restaurant so they sum to the total).
    expect(screen.getByText('4.000 kJ (40 %)')).toBeInTheDocument();
    expect(screen.getByText('Restaurantbesuche')).toBeInTheDocument();
    // Snacks and Restaurantbesuche both contribute 1.000 kJ (10 %).
    expect(screen.getAllByText('1.000 kJ (10 %)')).toHaveLength(2);

    // Cost segments, drinks split by alcohol; zero Non-Food omitted.
    expect(screen.getByText('Alkoholische Getränke')).toBeInTheDocument();
    expect(screen.getByText('50,00 € (50 %)')).toBeInTheDocument();
    expect(screen.getByText('Alkoholfreie Getränke')).toBeInTheDocument();
    // Übrige, Snacks and alkoholfrei each contribute 10,00 € (10 %).
    expect(screen.getAllByText('10,00 € (10 %)')).toHaveLength(3);
    expect(screen.queryByText('Non-Food')).not.toBeInTheDocument();

    // Grundnahrungsmittel appears in both breakdowns.
    expect(screen.getAllByText('Grundnahrungsmittel')).toHaveLength(2);
    expect(screen.getByText('20,00 € (20 %)')).toBeInTheDocument();
  });

  it('omits the bars when there is nothing to break down', () => {
    const empty: TripTotals = {
      ...TOTALS,
      totalKj: 0,
      totalPrice: 0,
      restaurantKj: 0,
      energyBreakdown: {
        grundnahrungsmittel: 0,
        uebrigeLebensmittel: 0,
        snacks: 0,
        getraenke: 0,
        restaurant: 0,
      },
      costBreakdown: {
        grundnahrungsmittel: 0,
        uebrigeLebensmittel: 0,
        snacks: 0,
        alkoholfrei: 0,
        alkoholisch: 0,
        nonFood: 0,
      },
    };
    render(<StatsPanel totals={empty} personen={0} tage={0} />);
    expect(screen.queryByText('Energie nach Quelle')).not.toBeInTheDocument();
    expect(screen.queryByText('Kosten nach Quelle')).not.toBeInTheDocument();
  });
});
