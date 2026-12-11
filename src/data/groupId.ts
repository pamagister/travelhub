/**
 * Group ID generation and validation (Phase 3, P3-W02; §6/D6).
 *
 * A group ID is 32 random bytes (256 bits) encoded as base64url without
 * padding: exactly 43 characters from `[A-Za-z0-9_-]`. The ID is a bearer
 * credential carried in the URL fragment, so it must be unguessable; the
 * format check here mirrors the `.validate` rule in
 * `database.rules.json` (P3-W03).
 *
 * Pure helpers only — no Firebase, no DOM (except the injected default
 * random source), so they are unit-testable without network.
 */

/** Exact format of a valid group ID (32 bytes, base64url, no padding). */
export const GROUP_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Number of random bytes behind a group ID (256 bits). */
export const GROUP_ID_RANDOM_BYTES = 32;

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Type guard: is `value` a well-formed group ID? */
export function isValidGroupId(value: unknown): value is string {
  return typeof value === 'string' && GROUP_ID_PATTERN.test(value);
}

/** Encode bytes as base64url without padding (browser-safe, no Buffer). */
export function encodeBase64Url(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    result += BASE64URL_ALPHABET[b0 >> 2];
    result += BASE64URL_ALPHABET[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)];
    if (b1 !== undefined) {
      result += BASE64URL_ALPHABET[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)];
    }
    if (b2 !== undefined) {
      result += BASE64URL_ALPHABET[b2 & 0x3f];
    }
  }
  return result;
}

type RandomBytesSource = (length: number) => Uint8Array;

function defaultRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

/**
 * Generate a fresh group ID. The random source can be injected for
 * deterministic tests; production uses `crypto.getRandomValues`.
 */
export function generateGroupId(
  randomBytes: RandomBytesSource = defaultRandomBytes,
): string {
  const bytes = randomBytes(GROUP_ID_RANDOM_BYTES);
  if (bytes.length !== GROUP_ID_RANDOM_BYTES) {
    throw new Error(
      `Group ID requires ${GROUP_ID_RANDOM_BYTES} random bytes, got ${bytes.length}`,
    );
  }
  const id = encodeBase64Url(bytes);
  if (!isValidGroupId(id)) {
    throw new Error('Generated group ID has an invalid format');
  }
  return id;
}

const FRAGMENT_GROUP_PATTERN = /#\/g\/([A-Za-z0-9_-]+)/;

/**
 * Extract a group ID from user input: a bare ID, a `#/g/<id>` fragment,
 * or a full share link containing such a fragment. Returns `null` for
 * anything that is not exactly one well-formed group ID.
 */
export function parseGroupIdInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  if (isValidGroupId(trimmed)) {
    return trimmed;
  }
  const match = FRAGMENT_GROUP_PATTERN.exec(trimmed);
  if (match && isValidGroupId(match[1])) {
    return match[1];
  }
  return null;
}
