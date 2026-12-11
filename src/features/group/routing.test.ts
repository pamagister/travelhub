import { describe, expect, it } from 'vitest';

import {
  HOME_HASH,
  buildGroupHash,
  buildGroupLink,
  parseHash,
} from './routing';

const VALID_ID = 'B'.repeat(43);

describe('parseHash', () => {
  it('maps empty hashes and "#/" to home', () => {
    expect(parseHash('')).toEqual({ kind: 'home' });
    expect(parseHash('#')).toEqual({ kind: 'home' });
    expect(parseHash('#/')).toEqual({ kind: 'home' });
  });

  it('parses a valid group fragment', () => {
    expect(parseHash(`#/g/${VALID_ID}`)).toEqual({
      kind: 'group',
      groupId: VALID_ID,
    });
  });

  it('flags malformed group fragments as invalid', () => {
    expect(parseHash('#/g/short')).toEqual({
      kind: 'invalid',
      raw: '#/g/short',
    });
    expect(parseHash('#/g')).toEqual({ kind: 'invalid', raw: '#/g' });
    expect(parseHash(`#/g/${'A'.repeat(44)}`).kind).toBe('invalid');
  });

  it('falls back to home for unknown fragments', () => {
    expect(parseHash('#/something-else')).toEqual({ kind: 'home' });
  });
});

describe('link builders', () => {
  it('buildGroupHash builds the fragment route', () => {
    expect(HOME_HASH).toBe('#/');
    expect(buildGroupHash(VALID_ID)).toBe(`#/g/${VALID_ID}`);
    expect(() => buildGroupHash('nope')).toThrowError(/Invalid group ID/);
  });

  it('buildGroupLink respects origin and base path', () => {
    expect(
      buildGroupLink(VALID_ID, {
        origin: 'https://pamagister.github.io',
        pathname: '/travelhub/',
      }),
    ).toBe(`https://pamagister.github.io/travelhub/#/g/${VALID_ID}`);
    expect(
      buildGroupLink(VALID_ID, { origin: 'http://localhost:5173', pathname: '/' }),
    ).toBe(`http://localhost:5173/#/g/${VALID_ID}`);
  });
});
