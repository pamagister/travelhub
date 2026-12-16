/**
 * Visual square plus/minus affordance for disclosure headers.
 *
 * Rendered inside a category `<summary>` (the whole header row is the
 * click target), so this is a decorative `<span>`, never a nested
 * button. Both glyphs are rendered; CSS shows the minus only while an
 * ancestor `<details>` is `[open]` and the plus otherwise (see
 * `.disclosure-toggle` in `src/index.css`), so no React state is needed.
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
