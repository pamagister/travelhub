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
 *   acknowledges it; the first error stops the flush (order is
 *   preserved), reports through `onFlushError`, and leaves the
 *   remaining entries for the next trigger. Replay is idempotent
 *   because every op is an absolute leaf write (last-write-wins per
 *   leaf, same as RTDB today). A socket that hangs instead of
 *   rejecting merely leaves its entry queued.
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
   * Called when a flush stops on a rejected entry. Entries stay
   * queued for the next trigger; the original UI write already
   * resolved locally, so this is the surfacing path for genuine
   * server rejections (the app logs them; see `App.tsx`).
   */
  onFlushError?: (error: unknown, entry: OutboxEntry) => void;
}

type Callback = (value: unknown) => void;

interface GroupState {
  groupId: string;
  tree: unknown;
  hasCache: boolean;
  loaded: Promise<void>;
}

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

  private connected: boolean | null = null;
  private browserOnline: boolean;
  private readonly unsubscribeConnected: Unsubscribe;
  private readonly unsubscribeBrowserOnline: Unsubscribe;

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
   * Replay the outbox against the remote, single-flight. Resolves
   * when the queue is drained or the first entry fails (reported via
   * `onFlushError`); never rejects for entry failures.
   */
  flushOutbox(): Promise<void> {
    if (this.flushPromise) {
      return this.flushPromise;
    }
    let promise!: Promise<void>;
    promise = (async () => {
      try {
        await this.doFlush();
      } finally {
        if (this.flushPromise === promise) {
          this.flushPromise = null;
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
      void this.flushOutbox().catch(() => undefined);
    }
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

    const enqueuedAt = this.now();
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
    this.pending.push(entry);

    if (this.isOnlineNow()) {
      void this.flushOutbox().catch(() => undefined);
    }
  }

  private async doFlush(): Promise<void> {
    await this.ensureOutboxLoaded();
    while (this.pending.length > 0) {
      const entry = this.pending[0]!;
      try {
        await this.replay(entry);
      } catch (error) {
        try {
          this.options.onFlushError?.(error, entry);
        } catch {
          // A throwing error handler must not break the flush loop.
        }
        return;
      }
      this.pending.shift();
      try {
        await this.store.deleteOutbox(entry.opId);
      } catch {
        // Entry is gone from memory; a stale stored copy would replay
        // idempotently on the next session.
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
