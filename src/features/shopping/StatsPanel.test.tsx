import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { TripTotals } from '../../calc/types';
import StatsPanel from './StatsPanel';

// personen=10, tage=5 -> divisor 50 for the per-person-per-day energy.
const TOTALS: TripTotals = {
  totalKj: 10000,
  totalKjExDrinks: 9000,
  kjPerPersonDay: 200,
  kjPerPersonDayExDrinks: 180,
  restaurantKj: 1000,
  energyBreakdown: {
    grundnahrungsmittel: 4000,
    obst: 1000,
    gemuese: 500,
    uebrigeLebensmittel: 1500,
    snacks: 1000,
    getraenke: 1000,
    restaurant: 1000,
  },
  costBreakdown: {
    grundnahrungsmittel: 20,
    obst: 5,
    gemuese: 5,
    uebrigeLebensmittel: 10,
    snacks: 10,
    alkoholfrei: 10,
    alkoholisch: 40,
    nonFood: 0,
  },
  totalPrice: 100,
  totalWeightKg: 12,
  missingPriceItems: [],
  missingWeightItems: [],
};

afterEach(() => cleanup());

describe('StatsPanel breakdown bars', () => {
  it('renders compact energy (per person/day) and cost bars with values and shares', () => {
    render(<StatsPanel totals={TOTALS} personen={10} tage={5} />);

    expect(
      screen.getByRole('heading', { name: 'Energie nach Quelle (kJ pro Person und Tag)' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kosten nach Quelle' })).toBeInTheDocument();

    // Energy per person per day: 4000/50=80 kJ (40 %), Obst/Gemüse separate.
    expect(screen.getByText('80 kJ (40 %)')).toBeInTheDocument();
    // Obst, Snacks, Getränke and Restaurantbesuche each give 20 kJ (10 %).
    expect(screen.getAllByText('20 kJ (10 %)')).toHaveLength(4);
    expect(screen.getByText('10 kJ (5 %)')).toBeInTheDocument();
    expect(screen.getByText('Restaurantbesuche')).toBeInTheDocument();

    // Cost segments, drinks split by alcohol; zero Non-Food omitted.
    expect(screen.getByText('Alkoholische Getränke')).toBeInTheDocument();
    expect(screen.getByText('40,00 € (40 %)')).toBeInTheDocument();
    expect(screen.getByText('Alkoholfreie Getränke')).toBeInTheDocument();
    expect(screen.queryByText('Non-Food')).not.toBeInTheDocument();

    // Grundnahrungsmittel, Obst and Gemüse appear in both breakdowns.
    expect(screen.getAllByText('Grundnahrungsmittel')).toHaveLength(2);
    expect(screen.getAllByText('Obst')).toHaveLength(2);
    expect(screen.getAllByText('Gemüse')).toHaveLength(2);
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
        obst: 0,
        gemuese: 0,
        uebrigeLebensmittel: 0,
        snacks: 0,
        getraenke: 0,
        restaurant: 0,
      },
      costBreakdown: {
        grundnahrungsmittel: 0,
        obst: 0,
        gemuese: 0,
        uebrigeLebensmittel: 0,
        snacks: 0,
        alkoholfrei: 0,
        alkoholisch: 0,
        nonFood: 0,
      },
    };
    render(<StatsPanel totals={empty} personen={0} tage={0} />);
    expect(screen.queryByText(/Energie nach Quelle/)).not.toBeInTheDocument();
    expect(screen.queryByText('Kosten nach Quelle')).not.toBeInTheDocument();
  });

  it('still shows costs but no energy bar without personen/tage', () => {
    render(<StatsPanel totals={TOTALS} personen={0} tage={5} />);
    expect(screen.queryByText(/Energie nach Quelle/)).not.toBeInTheDocument();
    expect(screen.getByText('Kosten nach Quelle')).toBeInTheDocument();
    expect(screen.getByText('Energie pro Person und Tag: —')).toBeInTheDocument();
  });
});
