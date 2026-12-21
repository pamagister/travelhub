/**
 * Shared disclosure affordances.
 *
 * `DisclosureToggle` is the visual square plus/minus affordance for
 * card-level disclosure headers. Rendered inside a category
 * `<summary>` (the whole header row is the click target), so this is
 * a decorative `<span>`, never a nested button. Both glyphs are
 * rendered; CSS shows the minus only while an ancestor `<details>`
 * is `[open]` and the plus otherwise (see `.disclosure-toggle` in
 * `src/index.css`), so no React state is needed.
 *
 * `ChevronDisclosureToggle` is the round chevron for nested
 * sub-expands inside a card. `GlobalDisclosureToggle` is the group
 * menu's expand/collapse-all button; its stroke icon matches
 * `HelpIcon` (24×24 viewBox, strokeWidth 1.8, 26px in the toolbar).
 */
export function DisclosureToggle() {
  return (
    <span className="disclosure-toggle" aria-hidden="true">
      <svg
        className="disclosure-icon-plus"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
      <svg
        className="disclosure-icon-minus"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 12h14" />
      </svg>
    </span>
  );
}

export default DisclosureToggle;


export interface GlobalDisclosureToggleProps {
  onClick(): void;
  label?: string;
}

/** Global expand/collapse-all button for the group menu toolbar. */
export function GlobalDisclosureToggle({
  onClick,
  label = 'Alle Karten auf- oder zuklappen',
}: GlobalDisclosureToggleProps) {
  return (
    <button
      type="button"
      className="global-disclosure-toggle"
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <path d="m7 9 5-5 5 5" />
        <path d="m7 15 5 5 5-5" />
      </svg>
    </button>
  );
}

/** Round chevron affordance for nested disclosures inside a card. */
export function ChevronDisclosureToggle() {
  return (
    <span className="chevron-disclosure-toggle" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m7 10 5 5 5-5" />
      </svg>
    </span>
  );
}
