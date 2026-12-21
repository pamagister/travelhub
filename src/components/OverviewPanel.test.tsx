import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import OverviewPanel from './OverviewPanel';

afterEach(cleanup);

describe('OverviewPanel', () => {
  it('renders the shared collapsed, exempt overview card and its content', () => {
    const { container } = render(
      <OverviewPanel titleId="overview-heading" status="✓ Plausibel">
        <p>Details</p>
      </OverviewPanel>,
    );

    const panel = container.querySelector('details');
    expect(panel).toHaveClass('panel', 'overview-panel', 'global-disclosure-exempt');
    expect(panel).not.toHaveAttribute('open');
    expect(panel).toHaveAttribute('aria-labelledby', 'overview-heading');
    expect(screen.getByRole('heading', { name: 'Übersicht' })).toHaveAttribute(
      'id',
      'overview-heading',
    );
    expect(screen.getByText('✓ Plausibel')).toBeInTheDocument();
    expect(screen.getByText('Details')).toBeInTheDocument();
  });

  it('keeps the summary row as the native disclosure control', () => {
    const { container } = render(
      <OverviewPanel titleId="overview-heading" status="Status">
        <p>Details</p>
      </OverviewPanel>,
    );
    const panel = container.querySelector('details');

    fireEvent.click(within(container).getByText('Übersicht'));

    expect(panel).toHaveAttribute('open');
  });
});
