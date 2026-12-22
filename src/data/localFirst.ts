/**
 * Local-first `GroupDatabase` decorator (Phase 4, P4-W02/P4-W03).
 *
 * Wraps any `GroupDatabase` (production: `RtdbGroupDatabase`) with a
 * persistent cache + outbox (`localStore.ts`) so all repositories and
 * UI code keep working offline, unchanged:
 *
 * - `onValue` emits the cached subtree as soon as the store has been
 *   loaded (one async hop), then streams remote snapshots merged
 *   into the cache. One remote subscription per distinct path,
 *   refcounted across local callbacks.
 * - Remote snapshots are merged into the in-memory group tree and
 *   then every still-pending outbox op for that group is RE-APPLIED
 *   on top, so a stale remote emission never clobbers an optimistic
 *   offline write.
 * - Writes (`set`/`update`/`remove`) apply to the tree, notify local
 *   subscribers, persist cache + enqueue the outbox entry, and resolve
 *   — they NEVER await the remote. A flush is then triggered when
 *   online.
 * - `once` serves the remote when online (merging the result into the
 *   cache), the cache when offline or when the remote read fails.
 *   Offline without any cache it returns `null`, matching RTDB's
 *   null-for-missing semantics.
 * - The outbox flush (`flushOutbox`) is single-flight, FIFO, triggered
 *   at construction, on reconnect/browser-online, and after each
 *   write while online. An entry is deleted only after the remote
 *   acknowledges it. Replay is idempotent because every op is an
 *   absolute leaf write (last-write-wins per leaf, same as RTDB today).
 *   On failure the entry stays queued and is reported through
 *   `onFlushError`, but the flush continues with later entries that do
 *   not overlap the failed path — one permanently rejected entry (a
 *   "poison pill", e.g. queued before a rules change) must not wedge
 *   sync for the whole device, which previously blocked even group
 *   creation behind it while the UI looked fine locally. Entries on
 *   overlapping paths are still skipped in that flush, preserving
 *   per-path order. Each replay is bounded by a timeout
 *   (`replayTimeoutMs`): a write that never settles counts as failed
 *   (entry stays queued, safe because replay is idempotent) instead
 *   of wedging the single-flight flush for the whole session. A flush
 *   that ends with failures schedules an automatic retry
 *   (`retryDelayMs`) so transient causes (e.g. the startup flush
 *   racing anonymous-auth restoration) recover without a new write.
 *   `PERMISSION_DENIED` failures increment a persisted attempt
 *   counter; once an entry has failed that way at least
 *   `maxAttempts` times AND is at least `deadLetterAfterMs` old, it
 *   is dead-lettered (dropped from the outbox, reported once more via
 *   `onFlushError`) so a device wedged by a stale entry heals itself
 *   instead of retrying a write the server will never accept. The
 *   minimum age keeps freshly queued writes safe while auth or
 *   connectivity is still settling.
 * - Delayable ops (WP3/Q4/Q7/Q8): leaf `set`/`remove` ops under
 *   `selections/**`, `shoppingState/**` and
 *   `shoppingOverrides/**` are coalesced per path (last value wins,
 *   same queue slot) and replayed in a fixed 1 s window that starts
 *   with the first queued delayable op and is never extended by newer
 *   ops. They resolve locally immediately; only the remote replay
 *   waits. Everything else — group create/delete, `info`, `params`,
 *   members/admins/`uidMembers`, `manualItems`, `bringItems`, `survey`
 *   (votes are written through immediately, see
 *   `SURVEY_IMMEDIATE_WRITE`), expenses, settlements, `bookingLog` and
 *   every `update()` op (including multi-location/root updates, whose
 *   fields must not be coalesced away) — flushes immediately. An
 *   immediate op may overtake still-held delayable ops on disjoint
 *   paths, but never an overlapping one: the earliest overlapping
 *   delayable op is flushed first, preserving same-path order. The
 *   window is bypassed (flush now) on `pagehide`, on
 *   `visibilitychange` to `hidden`, on reconnect, at construction, and
 *   by an explicit `flushOutbox()` call; while offline no timer runs
 *   and the reconnect flush applies. The persisted outbox remains the
 *   fallback if the page dies before the bypass flush completes.
 *
 * Known limitations: a poison-pill entry (one the server always
 * rejects, e.g. after a rules change) blocks the queue behind it
 * until it is removed manually — by design, order is never broken
 * silently. Multiple tabs flushing concurrently is harmless
 * (idempotent absolute writes), though tab-local in-memory trees are
 * not invalidated by another tab's writes.
 */

import type { Unsubscribe } from './models';
import type { GroupDatabase } from './repositories';
import {
  cloneValue,
  type LocalFirstStore,
  type OutboxEntry,
  type OutboxOp,
} from './localStore';
import {
  getBrowserOnline,
  subscribeBrowserOnline,
  subscribeConnected,
} from '../sync/connection';

export interface LocalFirstGroupDatabaseOptions {
  /** RTDB connectivity signal; defaults to `subscribeConnected`. */
  subscribeConnected?: (callback: (connected: boolean) => void) => Unsubscribe;
  /** Browser online signal; defaults to `subscribeBrowserOnline`. */
  subscribeBrowserOnline?: (callback: (online: boolean) => void) => Unsubscribe;
  /**
   * Online predicate override (tests). When given, it alone decides
   * `isOnlineNow()`; the subscribe callbacks still trigger flushes.
   */
  isOnline?: () => boolean;
  /** Clock override for deterministic tests. */
  now?: () => number;
  /**
   * Fixed delay window (ms) for delayable ops; defaults to
   * `DELAYABLE_WINDOW_MS` (1 s). Tests shrink it or drive it with
   * fake timers.
   */
  delayWindowMs?: number;
  /**
   * Per-entry replay timeout (ms); defaults to `REPLAY_TIMEOUT_MS`
   * (15 s). A replay that does not settle in time counts as failed.
   */
  replayTimeoutMs?: number;
  /**
   * Delay before an automatic retry flush after a flush that ended
   * with failures; defaults to `RETRY_DELAY_MS` (30 s).
   */
  retryDelayMs?: number;
  /**
   * `PERMISSION_DENIED` attempts after which an entry may be
   * dead-lettered (see `deadLetterAfterMs`); defaults to
   * `MAX_PERMISSION_ATTEMPTS` (5).
   */
  maxAttempts?: number;
  /**
   * Minimum entry age (ms) before `PERMISSION_DENIED` dead-lettering
   * applies; defaults to `DEAD_LETTER_AFTER_MS` (10 min).
   */
  deadLetterAfterMs?: number;
  /**
   * Called when a flush entry is rejected (or dead-lettered). The
   * entry stays queued for the next trigger unless dead-lettered;
   * the original UI write already resolved locally, so this is the
   * surfacing path for genuine server rejections (the app logs
   * them; see `App.tsx`).
   */
  onFlushError?: (error: unknown, entry: OutboxEntry) => void;
  /**
   * Called when a queued entry has been acknowledged by the remote
   * (#88): lets the UI clear a previously reported flush failure for
   * that entry without waiting for a manual dismissal.
   */
  onFlushSuccess?: (entry: OutboxEntry) => void;
}

type Callback = (value: unknown) => void;

interface GroupState {
  groupId: string;
  tree: unknown;
  hasCache: boolean;
  loaded: Promise<void>;
}

/** Fixed replay window (Q8) for delayable ops: at most one write per path per window. */
export const DELAYABLE_WINDOW_MS = 1_000;

/** Max time one outbox replay may take before it counts as failed. */
export const REPLAY_TIMEOUT_MS = 15_000;

/** Delay before the automatic retry flush after a failed flush. */
export const RETRY_DELAY_MS = 30_000;

/** `PERMISSION_DENIED` attempts before an entry may be dead-lettered. */
export const MAX_PERMISSION_ATTEMPTS = 5;

/** Minimum age before a repeatedly denied entry may be dead-lettered. */
export const DEAD_LETTER_AFTER_MS = 10 * 60_000;

/** True for an RTDB `PERMISSION_DENIED` rejection from the SDK. */
function isPermissionDeniedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'PERMISSION_DENIED') return true;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.toLowerCase().includes('permission denied');
}

/**
 * Root segments (below `groups/{groupId}`) whose leaf writes are delayable (Q8).
 *
 * `survey` is intentionally absent: a vote is a user intent that must
 * reach the database on the next flush, so the coalescing window must
 * never hold it back (a closed tab or a stalled window could otherwise
 * leave it in the outbox while the UI already shows it).
 */
const DELAYABLE_ROOTS: ReadonlySet<string> = new Set([
  'selections',
  'shoppingState',
  'shoppingOverrides',
]);

const MISSING: unique symbol = Symbol('localFirstMissing');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== typeof b || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => deepEqual(item, b[index]))
    );
  }
  if (isRecord(a) && isRecord(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    return (
      keysA.length === keysB.length &&
      keysA.every((key) => key in b && deepEqual(a[key], b[key]))
    );
  }
  return false;
}

function pathSegments(path: string): string[] {
  return path.split('/').filter((part) => part.length > 0);
}

/** `groups/{groupId}` prefix of a port path, or `null` when not applicable. */
function groupIdOf(path: string): string | null {
  const segments = pathSegments(path);
  return segments[0] === 'groups' && segments[1] ? segments[1] : null;
}

/** Segments below `groups/{groupId}` for a group-scoped path. */
function relativeSegments(path: string): string[] {
  return pathSegments(path).slice(2);
}

/**
 * Delayable classification (Q8): only leaf `set`/`remove` ops strictly
 * below `selections/`, `shoppingState/` or `shoppingOverrides/`.
 * Every `update()` op is immediate — root/multi-location updates span
 * money/member paths, and even a single-location update under a
 * delayable root carries partial fields that last-value-wins
 * coalescing would silently drop. Whole-subtree writes at the delayable
 * roots themselves (no segment below) are likewise immediate.
 */
function isDelayableOp(op: OutboxOp, path: string): boolean {
  if (op === 'update') {
    return false;
  }
  const relative = relativeSegments(path);
  return relative.length >= 2 && DELAYABLE_ROOTS.has(relative[0]!);
}

/**
 * Flush-bypass signals (Q9): `pagehide` and `visibilitychange` to
 * `hidden`. No-op outside a browser environment.
 */
function subscribeFlushBypass(callback: () => void): Unsubscribe {
  if (typeof window === 'undefined') {
    return () => undefined;
  }
  const onPagehide = (): void => callback();
  const onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      callback();
    }
  };
  window.addEventListener('pagehide', onPagehide);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  return () => {
    window.removeEventListener('pagehide', onPagehide);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}

function getAt(tree: unknown, segments: string[]): unknown {
  let node: unknown = tree;
  for (const segment of segments) {
    if (!isRecord(node) || !(segment in node)) {
      return null;
    }
    node = node[segment];
  }
  return cloneValue(node) ?? null;
}

/**
 * Clone-on-write subtree replacement (`null`/`undefined` deletes and
 * prunes empty ancestors, like RTDB). `segments` is relative to the
 * group root; empty segments replace the whole group tree.
 */
function setAt(root: unknown, segments: string[], value: unknown): unknown {
  const normalized = value === undefined ? null : value;
  if (segments.length === 0) {
    return normalized === null ? null : cloneValue(normalized);
  }
  if (normalized === null && !isRecord(root)) {
    return null;
  }
  const base: Record<string, unknown> = isRecord(root) ? cloneValue(root) : {};
  const stack: Array<[Record<string, unknown>, string]> = [];
  let node = base;
  for (const segment of segments.slice(0, -1)) {
    stack.push([node, segment]);
    if (!isRecord(node[segment])) {
      node[segment] = {};
    }
    node = node[segment] as Record<string, unknown>;
  }
  const last = segments[segments.length - 1]!;
  if (normalized === null) {
    delete node[last];
  } else {
    node[last] = cloneValue(normalized);
  }
  let current = node;
  while (Object.keys(current).length === 0 && stack.length > 0) {
    const [parent, segment] = stack.pop()!;
    delete parent[segment];
    current = parent;
  }
  return Object.keys(base).length === 0 ? null : base;
}

/** Apply one outbox-shaped op to a group tree (relative segments). */
function applyOp(
  tree: unknown,
  op: OutboxOp,
  path: string,
  payload: unknown,
): unknown {
  const relative = relativeSegments(path);
  switch (op) {
    case 'set':
      return setAt(tree, relative, payload);
    case 'remove':
      return setAt(tree, relative, null);
    case 'update': {
      let next = tree;
      const updates = isRecord(payload) ? payload : {};
      for (const [key, value] of Object.entries(updates)) {
        if (value === undefined) {
          continue;
        }
        next = setAt(next, [...relative, ...key.split('/').filter(Boolean)], value);
      }
      return next;
    }
  }
}

function pathsOverlap(a: string, b: string): boolean {
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

export class LocalFirstGroupDatabase implements GroupDatabase {
  private readonly remote: GroupDatabase;
  private readonly store: LocalFirstStore;
  private readonly options: LocalFirstGroupDatabaseOptions;
  private readonly now: () => number;

  private readonly groups = new Map<string, GroupState>();
  private readonly subscribers = new Map<string, Set<Callback>>();
  private readonly lastEmitted = new Map<string, Map<Callback, unknown>>();
  private readonly remoteSubscriptions = new Map<string, Unsubscribe>();

  private pending: OutboxEntry[] = [];
  private outboxLoaded: Promise<void> | null = null;
  private flushPromise: Promise<void> | null = null;
  private opCounter = 0;
  /** Entry currently being replayed; excluded from coalescing. */
  private inFlightEntry: OutboxEntry | null = null;
  /** Active fixed delay window timer, or `null` when none is running. */
  private delayTimer: ReturnType<typeof setTimeout> | null = null;
  /** Pending automatic retry after a flush with failures, or `null`. */
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Set by bypass triggers while it is (or becomes) the running flush mode. */
  private bypassRequested = false;

  private connected: boolean | null = null;
  private browserOnline: boolean;
  private readonly unsubscribeConnected: Unsubscribe;
  private readonly unsubscribeBrowserOnline: Unsubscribe;
  private readonly unsubscribeFlushBypass: Unsubscribe;

  constructor(
    remote: GroupDatabase,
    store: LocalFirstStore,
    options: LocalFirstGroupDatabaseOptions = {},
  ) {
    this.remote = remote;
    this.store = store;
    this.options = options;
    this.now = options.now ?? Date.now;
    this.browserOnline = getBrowserOnline();

    this.unsubscribeConnected = (
      options.subscribeConnected ?? subscribeConnected
    )((connected) => {
      this.connected = connected;
      if (connected) {
        this.maybeFlush();
      }
    });
    this.unsubscribeBrowserOnline = (
      options.subscribeBrowserOnline ?? subscribeBrowserOnline
    )((online) => {
      this.browserOnline = online;
      if (online) {
        this.maybeFlush();
      }
    });
    // App-lifetime instance (created once in `App.tsx`): attach the
    // flush-bypass signals once here; `dispose()` removes them.
    this.unsubscribeFlushBypass = subscribeFlushBypass(() => {
      if (this.isOnlineNow()) {
        void this.flushOutboxInternal(true).catch(() => undefined);
      }
    });

    // App-start flush: replay anything a previous session queued.
    void this.ensureOutboxLoaded()
      .then(() => {
        if (this.isOnlineNow()) {
          return this.flushOutbox();
        }
        return undefined;
      })
      .catch(() => undefined);
  }

  /** Unsubscribe connectivity signals and all remote subscriptions. */
  dispose(): void {
    this.clearDelayTimer();
    this.clearRetryTimer();
    this.unsubscribeFlushBypass();
    this.unsubscribeConnected();
    this.unsubscribeBrowserOnline();
    for (const unsubscribe of this.remoteSubscriptions.values()) {
      unsubscribe();
    }
    this.remoteSubscriptions.clear();
    this.subscribers.clear();
    this.lastEmitted.clear();
  }

  /* ---------------------------------------------------------------- */
  /* GroupDatabase port                                                */
  /* ---------------------------------------------------------------- */

  async set(path: string, value: unknown): Promise<void> {
    if (!groupIdOf(path)) {
      await this.remote.set(path, value);
      return;
    }
    await this.writeOp('set', path, value);
  }

  async update(path: string, updates: Record<string, unknown>): Promise<void> {
    const defined: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined) {
        defined[key] = value;
      }
    }
    if (Object.keys(defined).length === 0) {
      return;
    }
    if (!groupIdOf(path)) {
      await this.remote.update(path, defined);
      return;
    }
    await this.writeOp('update', path, defined);
  }

  async remove(path: string): Promise<void> {
    if (!groupIdOf(path)) {
      await this.remote.remove(path);
      return;
    }
    await this.writeOp('remove', path, null);
  }

  async once(path: string): Promise<unknown> {
    const groupId = groupIdOf(path);
    if (!groupId) {
      return this.remote.once(path);
    }
    const state = this.ensureGroup(groupId);
    await state.loaded;
    if (this.isOnlineNow()) {
      try {
        const remoteValue = await this.remote.once(path);
        await this.handleRemoteSnapshot(path, groupId, remoteValue);
        return getAt(state.tree, relativeSegments(path));
      } catch {
        // Serve the cache instead of throwing when we have one.
        return state.hasCache ? getAt(state.tree, relativeSegments(path)) : null;
      }
    }
    return state.hasCache ? getAt(state.tree, relativeSegments(path)) : null;
  }

  onValue(path: string, callback: Callback): Unsubscribe {
    const groupId = groupIdOf(path);
    if (!groupId) {
      return this.remote.onValue(path, callback);
    }
    const state = this.ensureGroup(groupId);
    let callbacks = this.subscribers.get(path);
    if (!callbacks) {
      callbacks = new Set();
      this.subscribers.set(path, callbacks);
    }
    callbacks.add(callback);

    // Cached emission as soon as the store load resolves. Registered
    // BEFORE the remote subscription below so the cache wins the race
    // against the remote's first snapshot. Offline without a cache we
    // emit `null` (RTDB null-for-missing) instead of hanging.
    void state.loaded.then(() => {
      if (!this.subscribers.get(path)?.has(callback)) {
        return;
      }
      if (state.hasCache) {
        this.emitIfChanged(path, callback, getAt(state.tree, relativeSegments(path)));
      } else if (!this.isOnlineNow()) {
        this.emitIfChanged(path, callback, null);
      }
    });

    this.ensureRemoteSubscription(path, groupId);

    return () => {
      const current = this.subscribers.get(path);
      if (!current) {
        return;
      }
      current.delete(callback);
      this.lastEmitted.get(path)?.delete(callback);
      if (current.size === 0) {
        this.subscribers.delete(path);
        this.lastEmitted.delete(path);
        const unsubscribeRemote = this.remoteSubscriptions.get(path);
        if (unsubscribeRemote) {
          unsubscribeRemote();
          this.remoteSubscriptions.delete(path);
        }
      }
    };
  }

  /**
   * Replay the outbox against the remote, single-flight, bypassing
   * the delay window. Resolves when the queue is drained or the
   * first entry fails (reported via `onFlushError`); never rejects
   * for entry failures.
   */
  flushOutbox(): Promise<void> {
    return this.flushOutboxInternal(true);
  }

  /**
   * Single-flight flush. A bypass request (explicit flush, reconnect,
   * window expiry, `pagehide`/`hidden`) upgrades a running non-bypass
   * flush so still-held delayable entries are included, and cancels
   * the pending delay timer.
   */
  private flushOutboxInternal(bypass: boolean): Promise<void> {
    if (bypass) {
      this.bypassRequested = true;
      this.clearDelayTimer();
      this.clearRetryTimer();
    }
    if (this.flushPromise) {
      return this.flushPromise;
    }
    let promise!: Promise<void>;
    promise = (async () => {
      let drained = false;
      try {
        drained = await this.doFlush();
      } finally {
        this.bypassRequested = false;
        if (this.flushPromise === promise) {
          this.flushPromise = null;
        }
        // A delayable op appended while this flush was finishing may
        // have skipped scheduling (a bypass flush was running); start
        // its window now. After a failure (`drained` false) schedule
        // the automatic retry so transient causes (e.g. auth not yet
        // restored at startup) recover without a new write/trigger.
        if (drained) {
          this.scheduleDelayFlushIfPending();
        } else {
          this.scheduleRetryFlush();
        }
      }
    })();
    this.flushPromise = promise;
    return promise;
  }

  /* ---------------------------------------------------------------- */
  /* Internals                                                         */
  /* ---------------------------------------------------------------- */

  private isOnlineNow(): boolean {
    if (this.options.isOnline) {
      return this.options.isOnline();
    }
    return this.browserOnline && this.connected !== false;
  }

  private maybeFlush(): void {
    if (this.isOnlineNow()) {
      // Reconnect flush bypasses the delay window: ops queued while
      // offline (already coalesced per path) replay now.
      void this.flushOutbox().catch(() => undefined);
    }
  }

  /**
   * Start the fixed delay window if none is running. Newer delayable
   * ops never reset it (Q7); a running bypass flush already includes
   * newly queued delayable entries, so no timer is needed then.
   */
  private scheduleDelayFlush(): void {
    if (this.delayTimer !== null) {
      return;
    }
    if (this.flushPromise && this.bypassRequested) {
      return;
    }
    const timer = setTimeout(() => {
      this.delayTimer = null;
      if (this.isOnlineNow()) {
        void this.flushOutboxInternal(true).catch(() => undefined);
      }
    }, this.options.delayWindowMs ?? DELAYABLE_WINDOW_MS);
    // A pending window must never keep a Node process (tests) alive.
    (timer as unknown as { unref?: () => void }).unref?.();
    this.delayTimer = timer;
  }

  /** Start a window for already-queued delayable ops (post-flush catch-up). */
  private scheduleDelayFlushIfPending(): void {
    if (
      this.isOnlineNow() &&
      this.pending.some((entry) => isDelayableOp(entry.op, entry.path))
    ) {
      this.scheduleDelayFlush();
    }
  }

  private clearDelayTimer(): void {
    if (this.delayTimer !== null) {
      clearTimeout(this.delayTimer);
      this.delayTimer = null;
    }
  }

  /** Schedule one automatic retry flush after failures (never extended). */
  private scheduleRetryFlush(): void {
    if (this.retryTimer !== null || this.pending.length === 0) {
      return;
    }
    const timer = setTimeout(() => {
      this.retryTimer = null;
      if (this.isOnlineNow()) {
        void this.flushOutboxInternal(true).catch(() => undefined);
      }
    }, this.options.retryDelayMs ?? RETRY_DELAY_MS);
    (timer as unknown as { unref?: () => void }).unref?.();
    this.retryTimer = timer;
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  /**
   * Next entry the running flush may replay, or `-1`. Entries on
   * paths that already failed in this flush (`blockedPaths`) are
   * skipped — per-path order is preserved, but unrelated entries
   * still sync past a poisoned head. In bypass mode the eligible
   * FIFO head goes first. Otherwise delayable entries are held
   * (skipped) — except that an immediate entry must never overtake
   * an earlier overlapping delayable entry on the same/ancestor
   * path, so the earliest such delayable entry goes first.
   */
  private nextEligibleIndex(blockedPaths: readonly string[] = []): number {
    const blocked = (path: string): boolean =>
      blockedPaths.some((failed) => pathsOverlap(path, failed));
    if (this.bypassRequested || this.pending.length === 0) {
      for (let i = 0; i < this.pending.length; i += 1) {
        if (!blocked(this.pending[i]!.path)) {
          return i;
        }
      }
      return -1;
    }
    for (let i = 0; i < this.pending.length; i += 1) {
      const entry = this.pending[i]!;
      if (blocked(entry.path) || isDelayableOp(entry.op, entry.path)) {
        continue;
      }
      for (let j = 0; j < i; j += 1) {
        const earlier = this.pending[j]!;
        if (
          !blocked(earlier.path) &&
          isDelayableOp(earlier.op, earlier.path) &&
          pathsOverlap(earlier.path, entry.path)
        ) {
          return j;
        }
      }
      return i;
    }
    return -1;
  }

  private ensureGroup(groupId: string): GroupState {
    let state = this.groups.get(groupId);
    if (state) {
      return state;
    }
    const loaded = (async () => {
      try {
        const record = await this.store.getGroup(groupId);
        if (record) {
          state!.tree = cloneValue(record.tree ?? null);
          state!.hasCache = true;
        }
      } catch {
        // Store unavailable: behave as an empty cache this session.
      }
    })();
    state = { groupId, tree: null, hasCache: false, loaded };
    this.groups.set(groupId, state);
    return state;
  }

  private ensureOutboxLoaded(): Promise<void> {
    if (!this.outboxLoaded) {
      this.outboxLoaded = (async () => {
        try {
          this.pending = await this.store.listOutbox();
        } catch {
          this.pending = [];
        }
      })();
    }
    return this.outboxLoaded;
  }

  private makeOpId(enqueuedAt: number): string {
    this.opCounter += 1;
    const random = Math.random().toString(36).slice(2, 8);
    return `${String(enqueuedAt).padStart(15, '0')}-${String(this.opCounter).padStart(6, '0')}-${random}`;
  }

  private ensureRemoteSubscription(path: string, groupId: string): void {
    if (this.remoteSubscriptions.has(path)) {
      return;
    }
    const unsubscribe = this.remote.onValue(path, (value) => {
      void this.handleRemoteSnapshot(path, groupId, value).catch(() => undefined);
    });
    this.remoteSubscriptions.set(path, unsubscribe);
  }

  private async handleRemoteSnapshot(
    path: string,
    groupId: string,
    remoteValue: unknown,
  ): Promise<void> {
    const state = this.ensureGroup(groupId);
    await state.loaded;
    await this.ensureOutboxLoaded();

    let tree = setAt(state.tree, relativeSegments(path), remoteValue);
    const changedPaths = [path];
    // Re-apply pending ops on top so optimistic offline writes are
    // never clobbered by a stale remote snapshot.
    for (const entry of [...this.pending]) {
      if (entry.groupId !== groupId) {
        continue;
      }
      tree = applyOp(tree, entry.op, entry.path, entry.payload);
      changedPaths.push(entry.path);
    }
    state.tree = tree;
    state.hasCache = true;
    await this.persistGroup(state);
    this.notify(groupId, changedPaths);
  }

  private async persistGroup(state: GroupState): Promise<void> {
    if (!state.hasCache) {
      return;
    }
    try {
      await this.store.putGroup({
        groupId: state.groupId,
        tree: cloneValue(state.tree),
        updatedAt: this.now(),
      });
    } catch {
      // Best effort: the in-memory tree keeps this session consistent.
    }
  }

  private notify(groupId: string, changedPaths: string[]): void {
    for (const [path, callbacks] of this.subscribers) {
      if (groupIdOf(path) !== groupId) {
        continue;
      }
      if (!changedPaths.some((changed) => pathsOverlap(path, changed))) {
        continue;
      }
      const state = this.groups.get(groupId);
      if (!state) {
        continue;
      }
      const value = getAt(state.tree, relativeSegments(path));
      for (const callback of [...callbacks]) {
        this.emitIfChanged(path, callback, value);
      }
    }
  }

  private emitIfChanged(path: string, callback: Callback, value: unknown): void {
    let lastByCallback = this.lastEmitted.get(path);
    if (!lastByCallback) {
      lastByCallback = new Map();
      this.lastEmitted.set(path, lastByCallback);
    }
    const last = lastByCallback.get(callback) ?? MISSING;
    if (last !== MISSING && deepEqual(last, value)) {
      return;
    }
    lastByCallback.set(callback, cloneValue(value));
    callback(cloneValue(value));
  }

  private async writeOp(op: OutboxOp, path: string, payload: unknown): Promise<void> {
    const groupId = groupIdOf(path)!;
    const state = this.ensureGroup(groupId);
    await state.loaded;
    await this.ensureOutboxLoaded();

    const isGroupDelete = op === 'remove' && relativeSegments(path).length === 0;
    state.tree = applyOp(state.tree, op, path, payload);
    state.hasCache = !isGroupDelete;

    const changedPaths =
      op === 'update' && isRecord(payload)
        ? Object.keys(payload).map((key) => `${path}/${key}`)
        : [path];
    this.notify(groupId, changedPaths);

    // Persist cache + enqueue, sequentially awaited. Store failures
    // degrade to in-memory-only (session-local) instead of rejecting
    // the UI write.
    if (isGroupDelete) {
      try {
        await this.store.deleteGroup(groupId);
      } catch {
        // Ignore: see above.
      }
    } else {
      await this.persistGroup(state);
    }

    const delayable = isDelayableOp(op, path);
    // Coalescing (Q7): a still-queued delayable op for the same path
    // is superseded by the newest op (set and remove alike — both
    // are absolute leaf writes). As in the original enqueue order,
    // the new entry is persisted BEFORE it joins `pending`, so a
    // concurrent flush can never replay/delete an entry whose
    // `putOutbox` has not landed yet. The pending mutation below is
    // synchronous and re-checks at that moment: the entry currently
    // being replayed is excluded (the new op queues behind it and
    // replays after it), while a failed entry is not in flight, so
    // the new op takes its slot — the retry carries the latest
    // value instead of dropping it. A coalesced entry inherits the
    // superseded entry's `enqueuedAt`, keeping its FIFO slot stable
    // in both memory and the persisted store order.
    const coalesceTarget = delayable
      ? this.pending.find(
          (candidate) =>
            candidate !== this.inFlightEntry &&
            candidate.path === path &&
            isDelayableOp(candidate.op, candidate.path),
        )
      : undefined;
    const enqueuedAt = coalesceTarget?.enqueuedAt ?? this.now();
    const entry: OutboxEntry = {
      opId: this.makeOpId(enqueuedAt),
      groupId,
      op,
      path,
      payload: cloneValue(payload),
      enqueuedAt,
    };
    try {
      await this.store.putOutbox(entry);
    } catch {
      // Ignore: the in-memory pending entry below still flushes.
    }
    let supersededOpId: string | null = null;
    const existingIndex = delayable
      ? this.pending.findIndex(
          (candidate) =>
            candidate !== this.inFlightEntry &&
            candidate.path === path &&
            isDelayableOp(candidate.op, candidate.path),
        )
      : -1;
    if (existingIndex >= 0) {
      supersededOpId = this.pending[existingIndex]!.opId;
      this.pending[existingIndex] = entry;
    } else {
      this.pending.push(entry);
    }
    if (supersededOpId !== null) {
      try {
        await this.store.deleteOutbox(supersededOpId);
      } catch {
        // Ignore: a stale stored copy would replay idempotently
        // (it carries an older value, superseded by `entry`).
      }
    }

    if (this.isOnlineNow()) {
      if (delayable) {
        // Local-first resolution already happened above; only the
        // remote replay waits for the fixed window.
        this.scheduleDelayFlush();
      } else {
        void this.flushOutboxInternal(false).catch(() => undefined);
      }
    }
  }

  /**
   * Replay eligible entries until none remain. A failed entry stays
   * queued and blocks only overlapping paths for the rest of this
   * flush; later non-overlapping entries still sync (see the module
   * doc). Returns `true` when everything eligible was acknowledged,
   * `false` when at least one entry failed (caller schedules a retry).
   */
  private async doFlush(): Promise<boolean> {
    await this.ensureOutboxLoaded();
    const blockedPaths: string[] = [];
    let hadFailure = false;
    for (;;) {
      const index = this.nextEligibleIndex(blockedPaths);
      if (index < 0) {
        return !hadFailure;
      }
      const entry = this.pending[index]!;
      this.inFlightEntry = entry;
      try {
        await this.replayWithTimeout(entry);
      } catch (error) {
        this.inFlightEntry = null;
        hadFailure = true;
        const deadLettered = await this.recordFailure(entry, error);
        if (!deadLettered) {
          blockedPaths.push(entry.path);
        }
        try {
          this.options.onFlushError?.(error, entry);
        } catch {
          // A throwing error handler must not break the flush loop.
        }
        continue;
      }
      this.inFlightEntry = null;
      const at = this.pending.indexOf(entry);
      if (at >= 0) {
        this.pending.splice(at, 1);
      }
      try {
        await this.store.deleteOutbox(entry.opId);
      } catch {
        // Entry is gone from memory; a stale stored copy would replay
        // idempotently on the next session.
      }
      try {
        this.options.onFlushSuccess?.(entry);
      } catch {
        // A throwing error handler must not break the flush loop.
      }
    }
  }

  /**
   * Account for a failed replay. `PERMISSION_DENIED` failures count
   * attempts (persisted); an entry denied at least `maxAttempts`
   * times and older than `deadLetterAfterMs` is dead-lettered —
   * removed from the queue so it can never wedge the device — and
   * `true` is returned. All other failures keep the entry queued.
   */
  private async recordFailure(entry: OutboxEntry, error: unknown): Promise<boolean> {
    if (!isPermissionDeniedError(error)) {
      return false;
    }
    entry.attempts = (entry.attempts ?? 0) + 1;
    try {
      await this.store.putOutbox(entry);
    } catch {
      // Ignore: the in-memory counter still applies this session.
    }
    const maxAttempts = this.options.maxAttempts ?? MAX_PERMISSION_ATTEMPTS;
    const minAge = this.options.deadLetterAfterMs ?? DEAD_LETTER_AFTER_MS;
    if (entry.attempts < maxAttempts || this.now() - entry.enqueuedAt < minAge) {
      return false;
    }
    const at = this.pending.indexOf(entry);
    if (at >= 0) {
      this.pending.splice(at, 1);
    }
    try {
      await this.store.deleteOutbox(entry.opId);
    } catch {
      // Ignore: a stale stored copy would be dead-lettered again
      // after its persisted attempts on a later flush.
    }
    return true;
  }

  /**
   * Replay one entry, bounded by `replayTimeoutMs`. A timeout counts
   * as a failure (entry stays queued); the underlying write may
   * still land later, which is safe because replay is idempotent.
   */
  private async replayWithTimeout(entry: OutboxEntry): Promise<void> {
    const timeoutMs = this.options.replayTimeoutMs ?? REPLAY_TIMEOUT_MS;
    const replayPromise = this.replay(entry);
    if (!(timeoutMs > 0)) {
      await replayPromise;
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(
          `TravelHub: sync of ${entry.op} ${entry.path} timed out after ${timeoutMs}ms`,
        ));
      }, timeoutMs);
      (timer as unknown as { unref?: () => void }).unref?.();
    });
    try {
      await Promise.race([replayPromise, timeoutPromise]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private async replay(entry: OutboxEntry): Promise<void> {
    switch (entry.op) {
      case 'set':
        await this.remote.set(entry.path, cloneValue(entry.payload));
        return;
      case 'update':
        await this.remote.update(
          entry.path,
          (cloneValue(entry.payload) as Record<string, unknown>) ?? {},
        );
        return;
      case 'remove':
        await this.remote.remove(entry.path);
        return;
    }
  }
}
