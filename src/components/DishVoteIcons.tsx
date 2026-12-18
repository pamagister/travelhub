/**
 * Vote glyphs for the survey dish rows: veto (minus), neutral (circle)
 * and super (plus).
 *
 * Geometry follows DisclosureToggle exactly: both the minus and the plus
 * run through the centre of the 24×24 viewBox (12, 12) with a 2 px round
 * stroke, so the ink is centred in the 32 px round vote button. Colour
 * is inherited through `currentColor`; the vote button sets it per option
 * (red / grey / green) and switches to white when selected.
 */
export type DishVoteIconKind = 'veto' | 'neutral' | 'prefer';

export function DishVoteIcon({
  kind,
  className,
}: {
  kind: DishVoteIconKind;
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
      {kind === 'veto' && <path d="M5 12h14" />}
      {kind === 'neutral' && <circle cx="12" cy="12" r="7.5" />}
      {kind === 'prefer' && <path d="M12 5v14M5 12h14" />}
    </svg>
  );
}

export default DishVoteIcon;