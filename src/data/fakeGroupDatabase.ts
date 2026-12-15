/**
 * In-memory fake `GroupDatabase` for tests (extracted from
 * `repositories.test.ts`, Phase 4 P4-W05).
 *
 * Implements the same port as the RTDB adapter with RTDB-like
 * semantics: path-addressed trees, `null` = missing, listeners fire
 * immediately and on writes affecting their subtree. Non-test module
 * so decorator tests can share the exact same fake as the repository
 * tests. Tests needing write failures wrap this fake in a delegating
 * port instead of growing failure hooks here.
 */

import type { Unsubscribe } from './models';
import type { GroupDatabase } from './repositories';

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

export interface RecordedWrite {
  op: 'set' | 'update' | 'remove';
  path: string;
  value?: unknown;
  updates?: Record<string, unknown>;
}

export class FakeGroupDatabase implements GroupDatabase {
  private tree: Record<string, unknown> = {};
  private readonly listeners = new Map<
    number,
    { path: string; callback: (value: unknown) => void }
  >();
  private nextListenerId = 1;
  readonly writes: RecordedWrite[] = [];

  private segments(path: string): string[] {
    return path.split('/').filter((part) => part.length > 0);
  }

  snapshotAt(path: string): unknown {
    return this.readAt(path);
  }

  private readAt(path: string): unknown {
    let node: unknown = this.tree;
    for (const segment of this.segments(path)) {
      if (
        typeof node !== 'object' ||
        node === null ||
        !(segment in (node as Record<string, unknown>))
      ) {
        return null;
      }
      node = (node as Record<string, unknown>)[segment];
    }
    return clone(node) ?? null;
  }

  private writeAt(path: string, value: unknown): void {
    const segments = this.segments(path);
    if (segments.length === 0) {
      throw new Error('Cannot write at the root in the fake');
    }
    if (value === null) {
      this.deleteAt(segments);
      return;
    }
    let node: Record<string, unknown> = this.tree;
    for (const segment of segments.slice(0, -1)) {
      const child = node[segment];
      if (typeof child !== 'object' || child === null || Array.isArray(child)) {
        node[segment] = {};
      }
      node = node[segment] as Record<string, unknown>;
    }
    node[segments[segments.length - 1]!] = clone(value);
  }

  private deleteAt(segments: string[]): void {
    const parents: Array<[Record<string, unknown>, string]> = [];
    let node: Record<string, unknown> = this.tree;
    for (const segment of segments.slice(0, -1)) {
      const child = node[segment];
      if (typeof child !== 'object' || child === null) {
        return;
      }
      parents.push([node, segment]);
      node = child as Record<string, unknown>;
    }
    delete node[segments[segments.length - 1]!];
    // Prune empty ancestors like RTDB does.
    for (let i = parents.length - 1; i >= 0; i -= 1) {
      const [parent, segment] = parents[i]!;
      const child = parent[segment] as Record<string, unknown>;
      if (Object.keys(child).length === 0) {
        delete parent[segment];
      } else {
        break;
      }
    }
  }

  private notify(changedPaths: string[]): void {
    for (const { path, callback } of this.listeners.values()) {
      const affected = changedPaths.some(
        (changed) =>
          changed === path ||
          changed.startsWith(`${path}/`) ||
          path.startsWith(`${changed}/`),
      );
      if (affected) {
        callback(this.readAt(path));
      }
    }
  }

  async set(path: string, value: unknown): Promise<void> {
    this.writes.push({ op: 'set', path, value: clone(value) });
    this.writeAt(path, value);
    this.notify([path]);
  }

  async update(
    path: string,
    updates: Record<string, unknown>,
  ): Promise<void> {
    const applied = clone(updates);
    this.writes.push({ op: 'update', path, updates: applied });
    const changed: string[] = [];
    for (const [key, value] of Object.entries(applied)) {
      if (value === undefined) {
        continue;
      }
      const leafPath = `${path}/${key}`;
      this.writeAt(leafPath, value);
      changed.push(leafPath);
    }
    this.notify(changed);
  }

  async remove(path: string): Promise<void> {
    this.writes.push({ op: 'remove', path });
    this.deleteAt(this.segments(path));
    this.notify([path]);
  }

  async once(path: string): Promise<unknown> {
    return this.readAt(path);
  }

  onValue(
    path: string,
    callback: (value: unknown) => void,
  ): Unsubscribe {
    const id = this.nextListenerId;
    this.nextListenerId += 1;
    this.listeners.set(id, { path, callback });
    callback(this.readAt(path));
    return () => {
      this.listeners.delete(id);
    };
  }
}
