import type { ReactNode } from 'react';

import { DisclosureToggle } from './DisclosureToggle';

export interface OverviewPanelProps {
  titleId: string;
  status: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Collapsed, globally exempt overview card shared by workflow screens. */
export function OverviewPanel({
  titleId,
  status,
  children,
  className,
}: OverviewPanelProps) {
  return (
    <details
      className={['panel', 'overview-panel', className, 'global-disclosure-exempt']
        .filter(Boolean)
        .join(' ')}
      aria-labelledby={titleId}
    >
      <summary
        className="category-summary overview-summary"
        aria-label="Übersicht ein- oder ausklappen"
      >
        <div className="overview-summary-copy">
          <h2 id={titleId}>Übersicht</h2>
          <span className="overview-summary-line">{status}</span>
        </div>
        <DisclosureToggle />
      </summary>
      {children}
    </details>
  );
}

export default OverviewPanel;
