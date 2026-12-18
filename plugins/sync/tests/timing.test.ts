import { describe, expect, it } from 'vitest';
import { Timings, TimingSink, formatTimingRun, instrument } from '../src/timing';

class Fake {
  calls = 0;
  async read(path: string): Promise<{ data: Uint8Array }> { this.calls++; await new Promise(r => setTimeout(r, 5)); return { data: new Uint8Array(path.length) }; }
  async list(prefix?: string): Promise<string[]> { return prefix ? ['h'] : ['a', 'b']; }
  boom(): never { throw new Error('x'); }
  plain(): number { return 7; }
  value = 3;
}

describe('instrument', () => {
  it('does not change results, and counts nothing while no sync is running', async () => {
    const sink = new TimingSink();
    const fake = instrument(new Fake(), 'remote', sink);
    expect(await fake.read('abc')).toEqual({ data: new Uint8Array(3) });
    expect(fake.plain()).toBe(7);
    expect(fake.value).toBe(3);
    expect(() => fake.boom()).toThrow('x');
    expect(sink.current).toBeNull();
  });
  it('times calls, counts bytes and separates the history listing', async () => {
    const sink = new TimingSink();
    sink.current = new Timings();
    const fake = instrument(new Fake(), 'remote', sink);
    await fake.read('abcd'); await fake.read('ab'); await fake.list(); await fake.list('.vaultsync/history');
    expect(() => fake.boom()).toThrow('x');
    const rows = Object.fromEntries(sink.current.snapshot().rows.map(r => [r.name, r]));
    expect(rows['remote.read']).toMatchObject({ calls: 2, bytes: 6 });
    expect(rows['remote.read']!.ms).toBeGreaterThan(5);
    expect(rows['remote.list']!.calls).toBe(1);
    expect(rows['remote.list(履歴)']!.calls).toBe(1);
    expect(rows['remote.boom']!.calls).toBe(1);
  });
  it('counts a rejected call and rethrows it', async () => {
    const sink = new TimingSink(); sink.current = new Timings();
    const wrapped = instrument({ async fail(): Promise<void> { throw new Error('nope'); } }, 's', sink);
    await expect(wrapped.fail()).rejects.toThrow('nope');
    expect(sink.current.snapshot().rows[0]).toMatchObject({ name: 's.fail', calls: 1 });
  });
});

describe('Timings', () => {
  it('measures a phase, even when it fails, and keeps notes', async () => {
    const t = new Timings();
    await t.measure('phase.engine', async () => { await new Promise(r => setTimeout(r, 5)); });
    await expect(t.measure('phase.prune', async () => { throw new Error('x'); })).rejects.toThrow('x');
    t.note('history.remote', 1200);
    const snap = t.snapshot();
    expect(snap.rows.map(r => r.name).sort()).toEqual(['phase.engine', 'phase.prune']);
    expect(snap.notes).toEqual({ 'history.remote': 1200 });
  });
  it('formats a run with phases first, slowest operations next, and no file names', () => {
    const text = formatTimingRun({ startedAt: 0, source: 'automatic', totalMs: 90500, outcome: 'completed', notes: { 'history.remote': 1200 },
      rows: [{ name: 'remote.read', ms: 70000, calls: 1200, bytes: 1048576 * 3 }, { name: 'phase.prune', ms: 80000, calls: 1, bytes: 0 }, { name: 'phase.engine', ms: 9000, calls: 1, bytes: 0 }, { name: 'local.list', ms: 300, calls: 1, bytes: 0 }] });
    const lines = text.split('\n');
    expect(lines[0]).toContain('自動');
    expect(lines[0]).toContain('90.5 秒');
    expect(lines[1]).toContain('履歴整理');
    expect(lines[2]).toContain('同期');
    expect(lines[3]).toContain('サーバー: 読み込み');
    expect(lines[3]).toContain('1200 回');
    expect(lines[3]).toContain('3.0 MiB');
    expect(text).toContain('履歴の件数（サーバー）: 1200');
  });
});

// ---- the pruning phases and the instrumented stores, against the real Recovery
import { Recovery } from '../src/recovery';
import { PersistentStore } from '../src/persistence';
import { MemoryRemoteStore, utf8 } from './helpers';
import { MemoryStorageAdapter } from './storage-helper';

describe('Recovery.prune timings', () => {
  async function setup(entries: number) {
    const adapter = new MemoryStorageAdapter();
    const remote = new MemoryRemoteStore();
    const sink = new TimingSink();
    const store = instrument(new PersistentStore(adapter, '.obsidian/plugins/vaultsync/private'), 'store', sink);
    await store.load('https://sync.example.test/dav/vault');
    const wrapped = instrument(remote, 'remote', sink);
    const recovery = new Recovery(store, wrapped, 30, 1024 * 1024);
    for (let i = 0; i < entries; i++) await recovery.backup(`n/${i}.md`, utf8(`version ${i}`), 'before overwrite');
    return { recovery, sink, remote };
  }

  it('records how many history entries were listed and how long each pruning phase took', async () => {
    const { recovery, sink } = await setup(6);
    const timings = new Timings();
    sink.current = timings; recovery.timings = timings;
    await recovery.prune();
    const { rows, notes } = timings.snapshot();
    const byName = Object.fromEntries(rows.map(r => [r.name, r]));
    expect(notes['history.remote']).toBe(6);
    expect(notes['history.expired']).toBe(0);
    expect(notes['history.local']).toBe(6);
    expect(byName['prune.listing']!.calls).toBe(1);
    expect(byName['prune.local']!.calls).toBe(1);
    // the cost that grows with the history: one read per metadata file, plus one listing
    expect(byName['remote.read']!.calls).toBe(6);
    expect(byName['remote.list(履歴)']!.calls).toBe(1);
  });

  it('does not change what is pruned: expired entries are deleted exactly as before', async () => {
    const { recovery, sink, remote } = await setup(4);
    const timings = new Timings();
    sink.current = timings; recovery.timings = timings;
    recovery.store.state.history.forEach(entry => { entry.createdAt = 0; });
    for (const file of await remote.list('.vaultsync/history')) {
      if (!file.path.endsWith('.json')) continue;
      const read = await remote.read(file.path);
      const entry = JSON.parse(new TextDecoder().decode(read!.data));
      entry.createdAt = 0;
      await remote.put(file.path, new TextEncoder().encode(JSON.stringify(entry)), read!.etag);
    }
    await recovery.prune();
    expect(timings.snapshot().notes['history.expired']).toBe(4);
    expect(await remote.list('.vaultsync/history')).toHaveLength(0);
    expect(recovery.store.state.history).toHaveLength(0);
  });

  it('works the same without timings', async () => {
    const { recovery } = await setup(2);
    await expect(recovery.prune()).resolves.toBeUndefined();
    expect(recovery.store.state.history).toHaveLength(2);
  });
});
