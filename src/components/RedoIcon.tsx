/**
 * Redo arrow icon (Lucide-style line icon, 24×24): restores a hidden
 * Mitbringen entry in `BringListScreen`. Decorative only — the
 * surrounding `IconButton` carries the accessible label.
 */
export default function RedoIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H10.5A5.5 5.5 0 0 0 5 14.5V17" />
    </svg>
  );
}
