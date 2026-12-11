/**
 * Hash-fragment routing for the group lifecycle (Phase 3, P3-W02; §6/D6).
 *
 * Routes: `#/` (home) and `#/g/<groupId>` (one group). The group ID
 * lives in the fragment so it is never sent to a server as part of a
 * request path. No router dependency: `App` listens to `hashchange`
 * and renders from `parseHash`. All helpers here are pure functions of
 * strings (build helpers accept explicit origin/pathname for tests).
 */

import { isValidGroupId } from '../../data/groupId';

export type Route =
  | { kind: 'home' }
  | { kind: 'group'; groupId: string }
  /** A `#/g/...` fragment whose ID is not well-formed. */
  | { kind: 'invalid'; raw: string };

/**
 * Parse a `location.hash` value into a route. Empty hash and `#/` are
 * home; `#/g/<valid-id>` is a group; a malformed group fragment is
 * `invalid` (home shows a German error notice for it). Any other
 * fragment falls back to home.
 */
export function parseHash(hash: string): Route {
  if (!hash || hash === '#' || hash === '#/') {
    return { kind: 'home' };
  }
  if (hash.startsWith('#/g/')) {
    const groupId = hash.slice('#/g/'.length).split('/')[0] ?? '';
    if (isValidGroupId(groupId)) {
      return { kind: 'group', groupId };
    }
    return { kind: 'invalid', raw: hash };
  }
  if (hash === '#/g' || hash.startsWith('#/g')) {
    return { kind: 'invalid', raw: hash };
  }
  return { kind: 'home' };
}

/** Fragment for one group: `#/g/<groupId>`. */
export function buildGroupHash(groupId: string): string {
  if (!isValidGroupId(groupId)) {
    throw new TypeError(`Invalid group ID: ${JSON.stringify(groupId)}`);
  }
  return `#/g/${groupId}`;
}

/** Fragment for the home screen: `#/`. */
export const HOME_HASH = '#/';

/**
 * Full share link for a group: `origin + pathname + #/g/<groupId>`.
 * `pathname` is the deployed base path (e.g. `/travelhub/` on GitHub
 * Pages), taken from `window.location` by default; both can be passed
 * explicitly in tests.
 */
export function buildGroupLink(
  groupId: string,
  locationLike: { origin: string; pathname: string } = {
    origin: window.location.origin,
    pathname: window.location.pathname,
  },
): string {
  return `${locationLike.origin}${locationLike.pathname}${buildGroupHash(groupId)}`;
}
