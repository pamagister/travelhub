/**
 * Local-first decorator tests (Phase 4, P4-W05): memory store +
 * controllable fake remote, no real timers or clocks (injected `now`
 * and connectivity signals). Covers cache-first emission, offline
 * writes surviving a simulated reload (new decorator over the same
 * store), FIFO outbox replay, no duplicate application after ack,
 * flush resuming after interruption, `once` cache/remote behaviour,
 * and remote snapshots not clobbering pending offline writes.
 * WP3 delay-window tests additionally use fake timers against the
 * injected `delayWindowMs` (default 10 s).
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Unsubscribe } from './models';
import { FakeGroupDatabase, type RecordedWrite } from './fakeGroupDatabase';
import {
  LocalFirstGroupDatabase,
  type LocalFirstGroupDatabaseOptions,
} from './localFirst';
import {
  createMemoryLocalFirstStore,
  type LocalFirstStore,
  type OutboxEntry,
} from './localStore';
import type { GroupDatabase } from './repositories';

const GROUP_ID = 'group-1';
const INFO_PATH = `groups/${GROUP_ID}/info`;
const NAME_PATH = `${INFO_PATH}/name`;
const SELECTION_PATH = `groups/${GROUP_ID}/selections/breakfast/rezept-1`;
const SHOPPING_STATE_PATH = `groups/${GROUP_ID}/shoppingState/item-a`;
const SURVEY_PATH = `groups/${GROUP_ID}/survey/member-1/dishVotes/pizza`;
const EXPENSE_PATH = `groups/${GROUP_ID}/expenses/exp-1`;

interface Harness {
  inner: FakeGroupDatabase;
  flaky: GroupDatabase;
  store: LocalFirstStore;
  online: { value: boolean };
  errors: Array<{ error: unknown; entry: OutboxEntry }>;
  successes: string[];
  makeDecorator: () => LocalFirstGroupDatabase;
  setOnline: (value: boolean) => void;
}

let tickNow = 1000;

function makeHarness(
  delayWindowMs = 1_000,
  decoratorOptions: Partial<LocalFirstGroupDatabaseOptions> = {},
): Harness {
  const inner = new FakeGroupDatabase();
  const store = createMemoryLocalFirstStore();
  const online = { value: true };
  const errors: Harness['errors'] = [];
  const successes: string[] = [];
  let connectedCallback: ((connected: boolean) => void) | null = null;
  const control: {
    failWrite: ((write: RecordedWrite) => boolean) | null;
    permissionDenied: boolean;
    hangWrite: ((write: RecordedWrite) => boolean) | null;
  } = { failWrite: null, permissionDenied: false, hangWrite: null };

  const maybeFail = (write: RecordedWrite): void => {
    if (control.failWrite?.(write)) {
      const error = new Error(`simulated remote failure for ${write.path}`) as Error & {
        code?: string;
      };
      if (control.permissionDenied) {
        error.code = 'PERMISSION_DENIED';
        error.message = 'PERMISSION_DENIED: Permission denied';
      }
      throw error;
    }
  };

  const maybeHang = async (write: RecordedWrite): Promise<void> => {
    if (control.hangWrite?.(write)) {
      // Never settles, like a socket that hangs instead of rejecting.
      await new Promise<void>(() => undefined);
    }
  };

  const flaky: GroupDatabase = {
    set: async (path, value) => {
      maybeFail({ op: 'set', path, value });
      await maybeHang({ op: 'set', path, value });
      await inner.set(path, value);
    },
    update: async (path, updates) => {
      maybeFail({ op: 'update', path, updates });
      await maybeHang({ op: 'update', path, updates });
      await inner.update(path, updates);
    },
    remove: async (path) => {
      maybeFail({ op: 'remove', path });
      await maybeHang({ op: 'remove', path });
      await inner.remove(path);
    },
    once: (path) => inner.once(path),
    onValue: (path, callback) => inner.onValue(path, callback),
  };

  const harness: Harness = {
    inner,
    flaky,
    store,
    online,
    errors,
    successes,
    makeDecorator() {
      return new LocalFirstGroupDatabase(flaky, store, {
        subscribeConnected: (callback) => {
          connectedCallback = callback;
          return () => {
            if (connectedCallback === callback) {
              connectedCallback = null;
            }
          };
        },
        subscribeBrowserOnline: (callback) => {
          callback(online.value);
          return () => undefined;
        },
        isOnline: () => online.value,
        delayWindowMs,
        ...decoratorOptions,
        now: () => ++tickNow,
        onFlushError: (error, entry) => {
          errors.push({ error, entry });
        },
        onFlushSuccess: (entry) => {
          successes.push(entry.path);
        },
      });
    },
    setOnline(value: boolean) {
      online.value = value;
      connectedCallback?.(value);
    },
  };
  (harness as Harness & { control?: typeof control }).control = control;
  return harness;
}

function failControl(harness: Harness): {
  failWrite: ((write: RecordedWrite) => boolean) | null;
  permissionDenied: boolean;
  hangWrite: ((write: RecordedWrite) => boolean) | null;
} {
  return (
    harness as Harness & {
      control: {
        failWrite: ((w: RecordedWrite) => boolean) | null;
        permissionDenied: boolean;
        hangWrite: ((w: RecordedWrite) => boolean) | null;
      };
    }
  ).control;
}

/** Drain pending microtasks deterministically (no real timers). */
async function settle(rounds = 60): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

function collect(db: LocalFirstGroupDatabase, path: string): {
  emissions: unknown[];
  unsubscribe: Unsubscribe;
} {
  const emissions: unknown[] = [];
  const unsubscribe = db.onValue(path, (value) => {
    emissions.push(value);
  });
  return { emissions, unsubscribe };
}

describe('LocalFirstGroupDatabase', () => {
  it('emits the cached value before the remote value', async () => {
    const harness = makeHarness();
    await harness.store.putGroup({
      groupId: GROUP_ID,
      tree: { info: { name: 'Cached' } },
      updatedAt: 1,
    });
    await harness.inner.set(NAME_PATH, 'Remote');
    harness.inner.writes.length = 0;

    const db = harness.makeDecorator();
    const { emissions, unsubscribe } = collect(db, INFO_PATH);
    await settle();

    expect(emissions[0]).toEqual({ name: 'Cached' });
    expect(emissions[emissions.length - 1]).toEqual({ name: 'Remote' });
    unsubscribe();
    db.dispose();
  });

  it('keeps an offline write visible after a simulated reload', async () => {
    const harness = makeHarness();
    harness.online.value = false;

    const db1 = harness.makeDecorator();
    await db1.set(NAME_PATH, 'OfflineName');
    expect(await harness.store.listOutbox()).toHaveLength(1);
    db1.dispose();

    const db2 = harness.makeDecorator();
    const { emissions, unsubscribe } = collect(db2, INFO_PATH);
    await settle();

    expect(emissions).toContainEqual({ name: 'OfflineName' });
    await expect(db2.once(NAME_PATH)).resolves.toBe('OfflineName');
    expect(await harness.store.listOutbox()).toHaveLength(1);
    unsubscribe();
    db2.dispose();
  });

  it('replays queued ops in FIFO order on reconnect', async () => {
    const harness = makeHarness();
    harness.online.value = false;
    const db = harness.makeDecorator();

    await db.set(`groups/${GROUP_ID}/params/personen`, 5);
    await db.set(`groups/${GROUP_ID}/params/tage`, 3);
    expect(harness.inner.writes).toHaveLength(0);

    harness.setOnline(true);
    await db.flushOutbox();
    await settle();

    expect(
      harness.inner.writes.map((write) => `${write.op} ${write.path}`),
    ).toEqual([
      `set groups/${GROUP_ID}/params/personen`,
      `set groups/${GROUP_ID}/params/tage`,
    ]);
    db.dispose();
  });

  it('does not re-apply ops after acknowledgement', async () => {
    const harness = makeHarness();
    harness.online.value = false;
    const db = harness.makeDecorator();
    await db.set(NAME_PATH, 'Once');
    db.dispose();

    harness.online.value = true;
    const db2 = harness.makeDecorator();
    await db2.flushOutbox();
    await settle();
    const writeCountAfterAck = harness.inner.writes.length;
    expect(writeCountAfterAck).toBe(1);
    expect(await harness.store.listOutbox()).toHaveLength(0);

    await db2.flushOutbox();
    await settle();
    expect(harness.inner.writes).toHaveLength(writeCountAfterAck);
    db2.dispose();
  });

  it('resumes an interrupted flush, applying each remainder once', async () => {
    const harness = makeHarness();
    harness.online.value = false;
    const db = harness.makeDecorator();
    await db.set(`groups/${GROUP_ID}/params/personen`, 5);
    await db.set(`groups/${GROUP_ID}/params/tage`, 3);

    const control = failControl(harness);
    control.failWrite = (write) => write.path.endsWith('/tage');

    harness.online.value = true;
    await db.flushOutbox();
    await settle();

    expect(
      harness.inner.writes.map((write) => write.path),
    ).toEqual([`groups/${GROUP_ID}/params/personen`]);
    expect(harness.errors).toHaveLength(1);
    expect(harness.errors[0]?.entry.path).toBe(
      `groups/${GROUP_ID}/params/tage`,
    );
    expect(await harness.store.listOutbox()).toHaveLength(1);

    control.failWrite = null;
    await db.flushOutbox();
    await settle();

    expect(
      harness.inner.writes.map((write) => `${write.op} ${write.path}`),
    ).toEqual([
      `set groups/${GROUP_ID}/params/personen`,
      `set groups/${GROUP_ID}/params/tage`,
    ]);
    expect(await harness.store.listOutbox()).toHaveLength(0);
    db.dispose();
  });

  it('serves once() from cache offline and from remote online', async () => {
    const harness = makeHarness();
    await harness.store.putGroup({
      groupId: GROUP_ID,
      tree: { info: { name: 'Cached' } },
      updatedAt: 1,
    });
    await harness.inner.set(NAME_PATH, 'Remote');
    harness.inner.writes.length = 0;

    harness.online.value = false;
    const offlineDb = harness.makeDecorator();
    await expect(offlineDb.once(INFO_PATH)).resolves.toEqual({
      name: 'Cached',
    });
    offlineDb.dispose();

    harness.online.value = true;
    const onlineDb = harness.makeDecorator();
    await expect(onlineDb.once(INFO_PATH)).resolves.toEqual({
      name: 'Remote',
    });
    const cached = await harness.store.getGroup(GROUP_ID);
    expect(cached?.tree).toEqual({ info: { name: 'Remote' } });

    harness.online.value = false;
    await expect(onlineDb.once(INFO_PATH)).resolves.toEqual({
      name: 'Remote',
    });
    onlineDb.dispose();
  });

  it('does not let a remote snapshot clobber a pending offline write', async () => {
    const harness = makeHarness();
    await harness.inner.set(NAME_PATH, 'ServerOld');
    harness.inner.writes.length = 0;
    harness.online.value = false;

    const db = harness.makeDecorator();
    await db.set(NAME_PATH, 'MineOffline');
    const { emissions, unsubscribe } = collect(db, INFO_PATH);
    await settle();
    expect(emissions[emissions.length - 1]).toEqual({
      name: 'MineOffline',
    });

    // Another client writes to the same leaf; the decorator receives
    // the remote snapshot through its subscription.
    await harness.inner.set(NAME_PATH, 'ServerNew');
    await settle();

    expect(emissions).not.toContainEqual({ name: 'ServerNew' });
    expect(emissions[emissions.length - 1]).toEqual({
      name: 'MineOffline',
    });
    await expect(db.once(NAME_PATH)).resolves.toBe('MineOffline');
    const cached = await harness.store.getGroup(GROUP_ID);
    expect(cached?.tree).toEqual({ info: { name: 'MineOffline' } });
    unsubscribe();
    db.dispose();
  });

  it('purges the cache record but still queues a group delete', async () => {
    const harness = makeHarness();
    harness.online.value = false;
    const db = harness.makeDecorator();
    await db.set(NAME_PATH, 'Gone');
    await db.remove(`groups/${GROUP_ID}`);

    expect(await harness.store.getGroup(GROUP_ID)).toBeNull();
    const outbox = await harness.store.listOutbox();
    expect(outbox[outbox.length - 1]?.op).toBe('remove');
    expect(outbox[outbox.length - 1]?.path).toBe(`groups/${GROUP_ID}`);

    harness.online.value = true;
    await db.flushOutbox();
    expect(await harness.inner.once(`groups/${GROUP_ID}`)).toBeNull();
    db.dispose();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces rapid same-path delayable writes into one remote write after the window', async () => {
    vi.useFakeTimers();
    const harness = makeHarness(10_000);
    const db = harness.makeDecorator();

    await db.set(SELECTION_PATH, 1);
    await db.set(SELECTION_PATH, 2);
    await db.set(SELECTION_PATH, 3);
    await settle();

    expect(harness.inner.writes).toHaveLength(0);
    expect(await harness.store.listOutbox()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(9_999);
    await settle();
    expect(harness.inner.writes).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: SELECTION_PATH, value: 3 },
    ]);
    expect(await harness.store.listOutbox()).toHaveLength(0);
    db.dispose();
  });

  it('flushes survey votes immediately instead of holding them in the delay window', async () => {
    vi.useFakeTimers();
    const harness = makeHarness();
    const db = harness.makeDecorator();

    await db.set(SURVEY_PATH, 'prefer');
    await settle();
    // No 10 s wait: the vote reaches the remote right away.
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: SURVEY_PATH, value: 'prefer' },
    ]);
    expect(await harness.store.listOutbox()).toHaveLength(0);

    // A rapid follow-up is not coalesced away either.
    await db.set(SURVEY_PATH, 'veto');
    await settle();
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: SURVEY_PATH, value: 'prefer' },
      { op: 'set', path: SURVEY_PATH, value: 'veto' },
    ]);
    expect(await harness.store.listOutbox()).toHaveLength(0);
    db.dispose();
  });

  it('does not extend the fixed window when a newer delayable op arrives', async () => {
    vi.useFakeTimers();
    const harness = makeHarness(10_000);
    const db = harness.makeDecorator();

    await db.set(SELECTION_PATH, 1);
    await vi.advanceTimersByTimeAsync(9_000);
    await db.set(SELECTION_PATH, 2);
    await settle();
    expect(harness.inner.writes).toHaveLength(0);

    // 10 s from the FIRST op, not from the second (would be t=19 s).
    await vi.advanceTimersByTimeAsync(1_000);
    await settle();
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: SELECTION_PATH, value: 2 },
    ]);
    db.dispose();
  });

  it('flushes immediate ops without waiting, ahead of held delayable ops on other paths', async () => {
    vi.useFakeTimers();
    const harness = makeHarness(10_000);
    const db = harness.makeDecorator();

    await db.set(SELECTION_PATH, 4);
    await db.set(EXPENSE_PATH, { amount: 12 });
    await settle();

    expect(harness.inner.writes).toEqual([
      { op: 'set', path: EXPENSE_PATH, value: { amount: 12 } },
    ]);

    await vi.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(harness.inner.writes.map((write) => write.path)).toEqual([
      EXPENSE_PATH,
      SELECTION_PATH,
    ]);
    db.dispose();
  });

  it('treats update() ops as immediate even under a delayable root', async () => {
    vi.useFakeTimers();
    const harness = makeHarness();
    const db = harness.makeDecorator();

    await db.update(`groups/${GROUP_ID}/shoppingOverrides/item-a`, {
      excluded: true,
    });
    await settle();

    expect(harness.inner.writes).toEqual([
      {
        op: 'update',
        path: `groups/${GROUP_ID}/shoppingOverrides/item-a`,
        updates: { excluded: true },
      },
    ]);
    db.dispose();
  });

  it('flushes pending delayable ops immediately on pagehide', async () => {
    vi.useFakeTimers();
    const harness = makeHarness();
    const db = harness.makeDecorator();

    await db.set(SELECTION_PATH, 7);
    await settle();
    expect(harness.inner.writes).toHaveLength(0);

    window.dispatchEvent(new Event('pagehide'));
    await settle();

    expect(harness.inner.writes).toEqual([
      { op: 'set', path: SELECTION_PATH, value: 7 },
    ]);
    db.dispose();
  });

  it('flushes pending delayable ops on visibilitychange to hidden, not on visible', async () => {
    vi.useFakeTimers();
    const harness = makeHarness();
    const db = harness.makeDecorator();
    const original = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    try {
      await db.set(SELECTION_PATH, 8);
      await settle();

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
      expect(harness.inner.writes).toHaveLength(0);

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
      expect(harness.inner.writes).toEqual([
        { op: 'set', path: SELECTION_PATH, value: 8 },
      ]);
    } finally {
      if (original) {
        Object.defineProperty(document, 'visibilityState', original);
      } else {
        delete (document as { visibilityState?: unknown }).visibilityState;
      }
      db.dispose();
    }
  });

  it('coalesces set-then-remove and remove-then-set on the same path (last op wins)', async () => {
    vi.useFakeTimers();
    const harness = makeHarness(10_000);
    const db = harness.makeDecorator();
    const record = { completed: true };

    await db.set(SHOPPING_STATE_PATH, record);
    await db.remove(SHOPPING_STATE_PATH);
    await settle();
    expect(await harness.store.listOutbox()).toHaveLength(1);
    expect((await harness.store.listOutbox())[0]?.op).toBe('remove');

    await vi.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(harness.inner.writes).toEqual([
      { op: 'remove', path: SHOPPING_STATE_PATH },
    ]);

    harness.inner.writes.length = 0;
    await db.remove(SHOPPING_STATE_PATH);
    await db.set(SHOPPING_STATE_PATH, record);
    await vi.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: SHOPPING_STATE_PATH, value: record },
    ]);
    db.dispose();
  });

  it('keeps the latest value when a newer op coalesces into a failed delayable entry', async () => {
    vi.useFakeTimers();
    const harness = makeHarness(10_000);
    const db = harness.makeDecorator();
    const control = failControl(harness);
    control.failWrite = (write) => write.path === SELECTION_PATH;

    await db.set(SELECTION_PATH, 1);
    await vi.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(harness.errors).toHaveLength(1);
    expect(await harness.store.listOutbox()).toHaveLength(1);
    expect(harness.inner.writes).toHaveLength(0);

    control.failWrite = null;
    await db.set(SELECTION_PATH, 2);
    await settle();
    expect(await harness.store.listOutbox()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: SELECTION_PATH, value: 2 },
    ]);
    expect(await harness.store.listOutbox()).toHaveLength(0);
    db.dispose();
  });

  it('coalesces offline delayable writes and flushes them once on reconnect', async () => {
    const harness = makeHarness();
    harness.online.value = false;
    const db = harness.makeDecorator();

    await db.set(SELECTION_PATH, 1);
    await db.set(SELECTION_PATH, 5);
    expect(await harness.store.listOutbox()).toHaveLength(1);

    harness.setOnline(true);
    await settle();

    expect(harness.inner.writes).toEqual([
      { op: 'set', path: SELECTION_PATH, value: 5 },
    ]);
    db.dispose();
  });

  it('syncs later non-overlapping entries past a permanently denied head entry', async () => {
    const harness = makeHarness(10_000, { retryDelayMs: 60_000 });
    harness.online.value = false;
    const db = harness.makeDecorator();
    const control = failControl(harness);
    control.permissionDenied = true;
    control.failWrite = (write) => write.path === NAME_PATH;

    await db.set(NAME_PATH, 'Poison');
    await db.set(EXPENSE_PATH, { amount: 12 });
    harness.online.value = true;
    await db.flushOutbox();
    await settle();

    // The denied entry stays queued (and reported), but the expense
    // behind it synced in the same flush instead of wedging forever.
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: EXPENSE_PATH, value: { amount: 12 } },
    ]);
    expect(harness.errors.map((entry) => entry.entry.path)).toContain(NAME_PATH);
    const outbox = await harness.store.listOutbox();
    expect(outbox.map((entry) => entry.path)).toEqual([NAME_PATH]);
    expect(outbox[0]?.attempts).toBe(1);
    db.dispose();
  });

  it('holds overlapping entries behind a failed entry in the same flush', async () => {
    const harness = makeHarness(10_000, { retryDelayMs: 60_000 });
    harness.online.value = false;
    const db = harness.makeDecorator();
    const control = failControl(harness);
    control.failWrite = (write) => write.path === NAME_PATH;

    await db.set(NAME_PATH, 'Poison');
    // Whole-subtree write at the ancestor path overlaps the failed leaf.
    await db.set(INFO_PATH, { name: 'Later' });
    harness.online.value = true;
    await db.flushOutbox();
    await settle();

    expect(harness.inner.writes).toEqual([]);
    expect(await harness.store.listOutbox()).toHaveLength(2);
    db.dispose();
  });

  it('retries automatically after a failed flush without a new trigger', async () => {
    const harness = makeHarness(10_000, { retryDelayMs: 20 });
    const db = harness.makeDecorator();
    const control = failControl(harness);
    let attempts = 0;
    control.failWrite = () => {
      attempts += 1;
      return attempts === 1;
    };

    await db.set(EXPENSE_PATH, { amount: 12 });
    await settle();
    expect(harness.inner.writes).toEqual([]);
    expect(await harness.store.listOutbox()).toHaveLength(1);

    // No new write, no explicit flush: the retry timer must sync it.
    const deadline = Date.now() + 5_000;
    while ((await harness.store.listOutbox()).length > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(await harness.store.listOutbox()).toHaveLength(0);
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: EXPENSE_PATH, value: { amount: 12 } },
    ]);
    db.dispose();
  });

  it('reports onFlushSuccess when a previously failed entry is acknowledged', async () => {
    const harness = makeHarness(10_000, { retryDelayMs: 60_000 });
    harness.online.value = false;
    const db = harness.makeDecorator();
    const control = failControl(harness);
    control.failWrite = (write) => write.path === NAME_PATH;

    await db.set(NAME_PATH, 'Later');
    await db.flushOutbox();
    expect(harness.errors).toHaveLength(1);
    expect(harness.successes).toEqual([]);

    control.failWrite = null;
    await db.flushOutbox();
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: NAME_PATH, value: 'Later' },
    ]);
    expect(harness.successes).toEqual([NAME_PATH]);
    expect(await harness.store.listOutbox()).toHaveLength(0);
    db.dispose();
  });

  it('dead-letters an old repeatedly denied entry and keeps syncing', async () => {
    const harness = makeHarness(10_000, {
      retryDelayMs: 60_000,
      maxAttempts: 2,
      deadLetterAfterMs: 0,
    });
    harness.online.value = false;
    const db = harness.makeDecorator();
    const control = failControl(harness);
    control.permissionDenied = true;
    control.failWrite = (write) => write.path === NAME_PATH;

    await db.set(NAME_PATH, 'Poison');
    await db.set(EXPENSE_PATH, { amount: 12 });
    harness.online.value = true;

    await db.flushOutbox();
    await settle();
    expect((await harness.store.listOutbox()).map((e) => e.path)).toEqual([NAME_PATH]);

    // Second denial reaches maxAttempts: the entry is dropped, not
    // retried forever; the expense already synced past it.
    await db.flushOutbox();
    await settle();
    expect(await harness.store.listOutbox()).toHaveLength(0);
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: EXPENSE_PATH, value: { amount: 12 } },
    ]);
    db.dispose();
  });

  it('does not dead-letter before the minimum age even after repeated denials', async () => {
    const harness = makeHarness(10_000, {
      retryDelayMs: 60_000,
      maxAttempts: 1,
      deadLetterAfterMs: 3_600_000,
    });
    harness.online.value = false;
    const db = harness.makeDecorator();
    const control = failControl(harness);
    control.permissionDenied = true;
    control.failWrite = () => true;

    await db.set(EXPENSE_PATH, { amount: 12 });
    harness.online.value = true;
    await db.flushOutbox();
    await settle();

    // Fresh entry: protected by the age grace period (auth may simply
    // not have been restored yet when the first flushes ran).
    expect(await harness.store.listOutbox()).toHaveLength(1);
    db.dispose();
  });

  it('times out a hanging replay instead of wedging the flusher', async () => {
    const harness = makeHarness(10_000, {
      retryDelayMs: 60_000,
      replayTimeoutMs: 30,
    });
    const db = harness.makeDecorator();
    const control = failControl(harness);
    control.hangWrite = (write) => write.path === EXPENSE_PATH;

    await db.set(EXPENSE_PATH, { amount: 12 });
    await settle();

    // The flush settles (via the replay timeout), the entry stays
    // queued, and once the remote recovers a later flush syncs it.
    const deadline = Date.now() + 5_000;
    while (harness.errors.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(harness.errors).toHaveLength(1);
    expect(await harness.store.listOutbox()).toHaveLength(1);

    control.hangWrite = null;
    await db.flushOutbox();
    await settle();
    expect(harness.inner.writes).toEqual([
      { op: 'set', path: EXPENSE_PATH, value: { amount: 12 } },
    ]);
    expect(await harness.store.listOutbox()).toHaveLength(0);
    db.dispose();
  });
});
