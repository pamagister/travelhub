/**
 * Handover step helper tests (Phase 2, P2-W01/P2-W03).
 */

import { describe, expect, it } from 'vitest';

import { formatHandoverAmount, handoverStep } from './handoverStep';

describe('handoverStep', () => {
  it('lets a known pack size win over the unit fallback', () => {
    expect(handoverStep(1500, 'ml')).toBe(1500);
    expect(handoverStep(500, 'g')).toBe(500);
  });

  it('falls back to 100 for loose g/ml items', () => {
    expect(handoverStep(null, 'g')).toBe(100);
    expect(handoverStep(null, 'ml')).toBe(100);
    expect(handoverStep(undefined, 'g')).toBe(100);
    expect(handoverStep(undefined, 'ml')).toBe(100);
  });

  it('falls back to 1 for count units', () => {
    expect(handoverStep(null, 'Stück')).toBe(1);
    expect(handoverStep(null, 'Dosen')).toBe(1);
    expect(handoverStep(null, 'Rollen')).toBe(1);
  });

  it('falls back to 1 for manual-like free units', () => {
    expect(handoverStep(null, 'Packung')).toBe(1);
    expect(handoverStep(undefined, 'Kiste')).toBe(1);
  });

  it('ignores a non-positive pack size and uses the fallback', () => {
    expect(handoverStep(0, 'g')).toBe(100);
    expect(handoverStep(0, 'ml')).toBe(100);
    expect(handoverStep(0, 'Stück')).toBe(1);
    expect(handoverStep(undefined, 'g')).toBe(100);
  });
});

describe('formatHandoverAmount', () => {
  it('renders >= 1000 ml as litres and >= 1000 g as kilograms', () => {
    expect(formatHandoverAmount(1500, 'ml')).toBe('1,5 L');
    expect(formatHandoverAmount(2000, 'g')).toBe('2 kg');
  });

  it('renders smaller and count amounts plainly', () => {
    expect(formatHandoverAmount(500, 'g')).toBe('500 g');
    expect(formatHandoverAmount(2, 'Stück')).toBe('2 Stück');
  });
});
