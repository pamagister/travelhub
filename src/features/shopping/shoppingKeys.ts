/**
 * Shopping-state key scheme (Phase 5, P5-W01/P5-W02; §8).
 *
 * Generated items use their catalog item ID directly as the
 * `shoppingState/{itemKey}` key. Manual items are stored under
 * `manualItems/{itemId}` with a generated UUID-like ID, and their
 * shopping-state key is `manual-{itemId}`. The `manual-` prefix makes
 * collisions with catalog IDs impossible (no seed shopping ID starts
 * with that prefix) while keeping every key a single RTDB-path-safe
 * segment (no `. $ # [ ] /`). Overrides (D9) apply to generated items
 * only, so they always use the raw catalog ID.
 */

/** Shopping-state key for a manual item (never collides with catalog IDs). */
export function manualShoppingStateKey(manualItemId: string): string {
  return manualItemId.startsWith('manual-')
    ? manualItemId
    : `manual-${manualItemId}`;
}

/** Generate a path-safe manual item ID (UUID when available). */
export function generateManualItemId(): string {
  const maybeRandomUUID = (
    crypto as { randomUUID?: unknown }
  ).randomUUID;
  if (typeof maybeRandomUUID === 'function') {
    return (maybeRandomUUID as () => string).call(crypto);
  }
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${randomPart}`;
}
