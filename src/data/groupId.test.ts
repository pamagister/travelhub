import { describe, expect, it } from 'vitest';

import {
  GROUP_ID_PATTERN,
  encodeBase64Url,
  generateGroupId,
  isValidGroupId,
  parseGroupIdInput,
} from './groupId';

const VALID_ID = 'A'.repeat(43);

describe('generateGroupId', () => {
  it('produces 43-char base64url IDs matching the validation pattern', () => {
    for (let i = 0; i < 50; i += 1) {
      const id = generateGroupId();
      expect(id).toHaveLength(43);
      expect(id).toMatch(GROUP_ID_PATTERN);
      expect(isValidGroupId(id)).toBe(true);
    }
  });

  it('produces unique IDs', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateGroupId()));
    expect(ids.size).toBe(200);
  });

  it('encodes 32 injected bytes deterministically without padding', () => {
    const zeros = generateGroupId(() => new Uint8Array(32));
    expect(zeros).toBe('A'.repeat(43));
    const allOnes = generateGroupId(() => new Uint8Array(32).fill(0xff));
    // 0xff bytes encode to '_' (base64url index 63), last char differs.
    expect(allOnes).toMatch(GROUP_ID_PATTERN);
    expect(allOnes).not.toBe(zeros);
    expect(encodeBase64Url(new Uint8Array([0xff, 0xff, 0xff]))).toBe('____');
  });

  it('rejects a random source with the wrong byte count', () => {
    expect(() => generateGroupId(() => new Uint8Array(16))).toThrowError(
      /requires 32 random bytes/,
    );
  });
});

describe('isValidGroupId', () => {
  it.each([
    VALID_ID,
    '-_'.padEnd(43, 'x'),
    'AbC-123_xYz'.padEnd(43, '0'),
  ])('accepts %s', (value) => {
    expect(isValidGroupId(value)).toBe(true);
  });

  it.each([
    'A'.repeat(42),
    'A'.repeat(44),
    `${'A'.repeat(42)}+`,
    `${'A'.repeat(42)}/`,
    `${'A'.repeat(42)}=`,
    '',
    'has spaces has spaces has spaces has spaces!',
  ])('rejects %j', (value) => {
    expect(isValidGroupId(value)).toBe(false);
  });

  it('rejects non-strings', () => {
    for (const value of [null, undefined, 42, {}, [VALID_ID]]) {
      expect(isValidGroupId(value)).toBe(false);
    }
  });
});

describe('parseGroupIdInput', () => {
  it('accepts a bare ID (trimmed)', () => {
    expect(parseGroupIdInput(`  ${VALID_ID}  `)).toBe(VALID_ID);
  });

  it('accepts a bare fragment and a full share link', () => {
    expect(parseGroupIdInput(`#/g/${VALID_ID}`)).toBe(VALID_ID);
    expect(
      parseGroupIdInput(
        `https://pamagister.github.io/travelhub/#/g/${VALID_ID}`,
      ),
    ).toBe(VALID_ID);
  });

  it('rejects malformed input', () => {
    for (const value of [
      '',
      '   ',
      'short',
      '#/g/too-short',
      `#/g/${'A'.repeat(44)}`,
      'https://example.org/#/g/',
      `https://example.org/travelhub/${VALID_ID}`,
    ]) {
      expect(parseGroupIdInput(value)).toBeNull();
    }
  });
});
