/**
 * Local-first decorator tests (Phase 4, P4-W05): memory store +
 * controllable fake remote, no real timers or clocks (injected `now`
 * and connectivity signals). Covers cache-first emission, offline
 * writes surviving a simulated reload (new decorator over the same
 * store), FIFO outbox replay, no duplicate application after ack,
 * flush resuming after interruption, `once` cache/remote behaviour,
 * and remote snapshots not clobbering pending offline writes.
 */

import { describe, expect, it } from 'vitest';

import type { Unsubscribe } from './models';
import { FakeGroupDatabase, type RecordedWrite } from './fakeGroupDatabase';
import { LocalFirstGroupDatabase } from './localFirst';
import {
  createMemoryLocalFirstStore,
  type LocalFirstStore,
  type OutboxEntry,
} from './localStore';
import type { GroupDatabase } from './repositories';

const GROUP_ID = 'group-1';
const INFO_PATH = `groups/${GROUP_ID}/info`;
const NAME_PATH = `${INFO_PATH}/name`;

interface Harness {
  inner: FakeGroupDatabase;
  flaky: GroupDatabase;
  store: LocalFirstStore;
  online: { value: boolean };
  errors: Array<{ error: unknown; entry: OutboxEntry }>;
  makeDecorator: () => LocalFirstGroupDatabase;
  setOnline: (value: boolean) => void;
}

let tickNow = 1000;

function makeHarness(): Harness {
  const inner = new FakeGroupDatabase();
  const store = createMemoryLocalFirstStore();
  const online = { value: true };
  const errors: Harness['errors'] = [];
  let connectedCallback: ((connected: boolean) => void) | null = null;
  const control: {
    failWrite: ((write: RecordedWrite) => boolean) | null;
  } = { failWrite: null };

  const maybeFail = (write: RecordedWrite): void => {
    if (control.failWrite?.(write)) {
      throw new Error(`simulated remote failure for ${write.path}`);
    }
  };

  const flaky: GroupDatabase = {
    set: async (path, value) => {
      maybeFail({ op: 'set', path, value });
      await inner.set(path, value);
    },
    update: async (path, updates) => {
      maybeFail({ op: 'update', path, updates });
      await inner.update(path, updates);
    },
    remove: async (path) => {
      maybeFail({ op: 'remove', path });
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
        now: () => ++tickNow,
        onFlushError: (error, entry) => {
          errors.push({ error, entry });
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
} {
  return (harness as Harness & { control: { failWrite: ((w: RecordedWrite) => boolean) | null } })
    .control;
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
});
