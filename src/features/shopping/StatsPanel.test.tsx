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
    backwaren: 1000,
    grundnahrungsmittel: 3000,
    obst: 1000,
    gemuese: 500,
    molkerei: 1000,
    fleisch: 1000,
    uebrigeLebensmittel: 500,
    snacks: 1000,
    alkoholfrei: 500,
    alkoholisch: 500,
    restaurant: 1000,
  },
  costBreakdown: {
    backwaren: 5,
    grundnahrungsmittel: 15,
    obst: 5,
    gemuese: 5,
    molkerei: 10,
    fleisch: 10,
    uebrigeLebensmittel: 0,
    snacks: 0,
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
    const { container } = render(<StatsPanel totals={TOTALS} personen={10} tage={5} />);

    expect(
      screen.getByRole('heading', { name: 'Energie nach Quelle (kJ pro Person und Tag)' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kosten nach Quelle' })).toBeInTheDocument();

    // Energy per person per day: 60 kJ (27 %); six segments
    // give 20 kJ (9 %) and four give 10 kJ (5 %).
    expect(screen.getByText('60 kJ (27 %)')).toBeInTheDocument();
    expect(screen.getAllByText('20 kJ (9 %)')).toHaveLength(6);
    expect(screen.getAllByText('10 kJ (5 %)')).toHaveLength(4);
    // Backwaren is its own segment and leads both legends.
    expect(screen.getAllByText('Backwaren')).toHaveLength(2);
    for (const list of container.querySelectorAll('.stats-breakdown-list')) {
      expect(list.querySelector('li')?.textContent).toContain('Backwaren');
    }
    expect(screen.getByText('Restaurantbesuche')).toBeInTheDocument();
    expect(screen.getAllByText('Molkereiprodukte')).toHaveLength(2);
    expect(screen.getAllByText('Fleisch & Wurst')).toHaveLength(2);

    // Cost segments, drinks split by alcohol; zero Non-Food omitted.
    expect(screen.getAllByText('Alkoholische Getränke')).toHaveLength(2);
    expect(screen.getByText('40,00 € (40 %)')).toBeInTheDocument();
    expect(screen.getAllByText('Alkoholfreie Getränke')).toHaveLength(2);
    expect(screen.getAllByText('Molkereiprodukte')).toHaveLength(2);
    expect(screen.getAllByText('Fleisch & Wurst')).toHaveLength(2);
    expect(screen.queryByText('Non-Food')).not.toBeInTheDocument();

    // Grundnahrungsmittel, Obst and Gemüse appear in both breakdowns.
    expect(screen.getAllByText('Grundnahrungsmittel')).toHaveLength(2);
    expect(screen.getAllByText('Obst')).toHaveLength(2);
    expect(screen.getAllByText('Gemüse')).toHaveLength(2);
    expect(screen.getByText('15,00 € (15 %)')).toBeInTheDocument();
    expect(screen.getAllByText('5,00 € (5 %)')).toHaveLength(3);
  });

  it('omits the bars when there is nothing to break down', () => {
    const empty: TripTotals = {
      ...TOTALS,
      totalKj: 0,
      totalPrice: 0,
      restaurantKj: 0,
      energyBreakdown: {
        backwaren: 0,
        grundnahrungsmittel: 0,
        obst: 0,
        gemuese: 0,
        molkerei: 0,
        fleisch: 0,
        uebrigeLebensmittel: 0,
        snacks: 0,
        alkoholfrei: 0,
        alkoholisch: 0,
        restaurant: 0,
      },
      costBreakdown: {
        backwaren: 0,
        grundnahrungsmittel: 0,
        obst: 0,
        gemuese: 0,
        molkerei: 0,
        fleisch: 0,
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
    expect(screen.getByText('Energie pro Person und Tag:')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(3);
  });

  it('renders three compact energy values without inline target status', () => {
    render(<StatsPanel totals={TOTALS} personen={10} tage={5} />);

    // divisor 50: total 200 kJ, without drinks 180 kJ, snacks 20 kJ,
    // so without snacks+drinks it is 160 kJ.
    expect(screen.getByText('ohne Snacks & Getränke:')).toBeInTheDocument();
    expect(screen.getByText('mit Snacks, ohne Getränke:')).toBeInTheDocument();
    expect(screen.getByText('gesamt:')).toBeInTheDocument();
    expect(screen.getByText('160 kJ')).toBeInTheDocument();
    expect(screen.getByText('180 kJ')).toBeInTheDocument();
    expect(screen.getByText('200 kJ')).toBeInTheDocument();

    // Target shown once, separately, without per-line statuses.
    expect(screen.getByText('Ziel: 10.000 kJ pro Person und Tag')).toBeInTheDocument();
    expect(screen.queryByText(/Ziel erreicht|über dem Ziel|unter dem Ziel/)).not.toBeInTheDocument();
    expect(screen.queryByText('Energie pro Person und Tag ohne Drinks:')).not.toBeInTheDocument();
  });
});
