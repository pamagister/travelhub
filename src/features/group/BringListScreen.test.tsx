import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BringItem } from '../../data/models';
import type { GroupRepositories } from '../../data/repositories';
import BringListScreen from './BringListScreen';

afterEach(cleanup);

describe('BringListScreen overview', () => {
  it('shows the number of active items that are still incomplete', () => {
    const items: Record<string, BringItem> = {
      first: {
        id: 'first',
        name: 'Powerbank',
        requiredQuantity: 2,
        unit: 'Stück',
        active: true,
        createdBy: 'member-1',
        createdAt: 1,
        assignments: {
          'member-1': { memberId: 'member-1', quantity: 1 },
          'member-2': { memberId: 'member-2', quantity: 1 },
        },
      },
      second: {
        id: 'second',
        name: 'Geschirrtücher',
        requiredQuantity: 3,
        unit: 'Stück',
        active: true,
        createdBy: 'member-1',
        createdAt: 2,
        assignments: { 'member-1': { memberId: 'member-1', quantity: 1 } },
      },
      hidden: {
        id: 'hidden',
        name: 'Ausgeblendet',
        requiredQuantity: 20,
        unit: 'Pack',
        active: false,
        createdBy: 'member-1',
        createdAt: 3,
        assignments: { 'member-1': { memberId: 'member-1', quantity: 20 } },
      },
    };
    const repositories = {
      bringItems: {
        groupId: 'group-1',
        subscribeBringItems: (callback: (snapshot: Record<string, BringItem>) => void) => {
          callback(items);
          return () => {};
        },
        createBringItem: vi.fn(async () => {}),
        setBringAssignment: vi.fn(async () => {}),
        setBringItemActive: vi.fn(async () => {}),
      },
    } as unknown as GroupRepositories;

    render(
      <BringListScreen
        repositories={repositories}
        members={{}}
        memberId="member-1"
        onWriteError={vi.fn()}
      />,
    );

    expect(screen.getByText('1 Item fehlt noch')).toBeInTheDocument();

    const hiddenSummary = screen
      .getByText(/Ausgeblendete Einträge/)
      .closest('summary');
    expect(hiddenSummary).not.toBeNull();
    expect(hiddenSummary?.querySelector('.chevron-disclosure-toggle')).toBeInTheDocument();
    expect(hiddenSummary?.querySelector('.disclosure-toggle')).not.toBeInTheDocument();
  });
});
