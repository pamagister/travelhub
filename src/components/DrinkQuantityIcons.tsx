/**
 * Quantity glyphs for the survey drink rows: none (∅ empty set), medium
 * (◐ half-filled circle) and much (● filled circle).
 *
 * Like the dish icons, the geometry is centred on (12, 12) with a 2 px
 * round stroke; the filled half/full disc uses `currentColor` as a fill.
 * The vote button supplies the colour (grey / green / dark green).
 */
export type DrinkQuantityIconKind = 'none' | 'medium' | 'much';

export function DrinkQuantityIcon({
  kind,
  className,
}: {
  kind: DrinkQuantityIconKind;
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {kind === 'none' && (
        <>
          <circle cx="12" cy="12" r="7.5" />
          <path d="M6 18 18 6" />
        </>
      )}
      {kind === 'medium' && (
        <>
          <circle cx="12" cy="12" r="7.5" />
          <path
            d="M12 4.5a7.5 7.5 0 0 0 0 15z"
            fill="currentColor"
            stroke="none"
          />
        </>
      )}
      {kind === 'much' && (
        <circle cx="12" cy="12" r="7.5" fill="currentColor" stroke="none" />
      )}
    </svg>
  );
}

export default DrinkQuantityIcon;