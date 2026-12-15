/**
 * Memory local-first store tests (Phase 4, P4-W01): round-trip,
 * clone isolation, FIFO outbox ordering and deletion.
 */

import { describe, expect, it } from 'vitest';

import {
  createMemoryLocalFirstStore,
  compareOutboxEntries,
  requestPersistentStorage,
  type OutboxEntry,
} from './localStore';

function entry(
  opId: string,
  enqueuedAt: number,
  path = 'groups/g/info/name',
): OutboxEntry {
  return { opId, groupId: 'g', op: 'set', path, payload: 'x', enqueuedAt };
}

describe('createMemoryLocalFirstStore', () => {
  it('round-trips group records and returns clones', async () => {
    const store = createMemoryLocalFirstStore();
    const record = {
      groupId: 'g',
      tree: { info: { name: 'A' } },
      updatedAt: 7,
    };
    await store.putGroup(record);
    record.tree.info.name = 'MutatedOutside';

    const loaded = await store.getGroup('g');
    expect(loaded).toEqual({
      groupId: 'g',
      tree: { info: { name: 'A' } },
      updatedAt: 7,
    });

    (loaded?.tree as { info: { name: string } }).info.name = 'MutatedCopy';
    await expect(store.getGroup('g')).resolves.toEqual({
      groupId: 'g',
      tree: { info: { name: 'A' } },
      updatedAt: 7,
    });
    await store.deleteGroup('g');
    await expect(store.getGroup('g')).resolves.toBeNull();
  });

  it('lists outbox entries in FIFO order and deletes by opId', async () => {
    const store = createMemoryLocalFirstStore();
    await store.putOutbox(entry('000000000000002-000002-b', 2));
    await store.putOutbox(entry('000000000000001-000001-a', 1));
    await store.putOutbox(entry('000000000000001-000003-c', 1));

    expect((await store.listOutbox()).map((e) => e.opId)).toEqual([
      '000000000000001-000001-a',
      '000000000000001-000003-c',
      '000000000000002-000002-b',
    ]);

    await store.deleteOutbox('000000000000001-000001-a');
    expect((await store.listOutbox()).map((e) => e.opId)).toEqual([
      '000000000000001-000003-c',
      '000000000000002-000002-b',
    ]);
  });

  it('compareOutboxEntries orders by time then opId', () => {
    expect(compareOutboxEntries(entry('a', 1), entry('b', 1))).toBeLessThan(0);
    expect(compareOutboxEntries(entry('a', 2), entry('b', 1))).toBeGreaterThan(0);
    expect(compareOutboxEntries(entry('a', 1), entry('a', 1))).toBe(0);
  });

  it('requestPersistentStorage never throws', () => {
    expect(() => requestPersistentStorage()).not.toThrow();
  });
});
