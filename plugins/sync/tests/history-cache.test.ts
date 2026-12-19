// Pruning without re-reading every history metadata file: the device cache, the hourly interval, and safety.
import { describe, expect, it } from 'vitest';
import { PRUNE_INTERVAL_MS, Recovery } from '../src/recovery';
import { PersistentStore } from '../src/persistence';
import { Timings } from '../src/timing';
import { MemoryRemoteStore, utf8 } from './helpers';
import { MemoryStorageAdapter } from './storage-helper';

const DIR = '.obsidian/plugins/vaultsync/private/x';

async function setup(count: number, { adapter = new MemoryStorageAdapter(), remote = new MemoryRemoteStore() } = {}) {
  const store = new PersistentStore(adapter, DIR);
  await store.load('https://sync.example.test/dav/vault');
  const recovery = new Recovery(store, remote, 30, 1024 * 1024);
  for (let i = 0; i < count; i++) await recovery.backup(`n/${i}.md`, utf8(`v${i}`), 'before overwrite');
  let reads = 0;
  const original = remote.read.bind(remote);
  remote.read = async path => { if (path.endsWith('.json')) reads++; return original(path); };
  return { recovery, remote, adapter, store, reads: () => reads, reset: () => { reads = 0; } };
}
const age = async (remote: MemoryRemoteStore, recovery: Recovery) => {
  recovery.store.state.history.forEach(e => { e.createdAt = 0; });
  for (const file of await remote.list('.vaultsync/history')) {
    if (!file.path.endsWith('.json')) continue;
    const read = await remote.read(file.path);
    remote.forcePut(file.path, utf8(JSON.stringify({ ...JSON.parse(new TextDecoder().decode(read!.data)), createdAt: 0 })));
  }
};

describe('history metadata cache', () => {
  it('reads each metadata file once; later listings use the cache', async () => {
    const f = await setup(8);
    expect((await f.recovery.remoteHistory()).length).toBe(8);
    expect(f.reads()).toBe(8);
    f.reset();
    const t = new Timings(); f.recovery.timings = t;
    const again = await f.recovery.remoteHistory();
    expect(again.map(e => e.id).sort()).toEqual(f.store.state.history.map(e => e.id).sort());
    expect(f.reads()).toBe(0);
    expect(t.snapshot().notes).toMatchObject({ 'history.cached': 8, 'history.fetched': 0 });
  });

  it('re-reads metadata whose version changed on the server, and new metadata', async () => {
    const f = await setup(3);
    await f.recovery.remoteHistory();
    const [first] = f.store.state.history;
    const read = await f.remote.read(first!.remotePath);
    f.remote.forcePut(first!.remotePath, utf8(JSON.stringify({ ...JSON.parse(new TextDecoder().decode(read!.data)), reason: 'changed elsewhere' })));
    await f.recovery.backup('n/new.md', utf8('new'), 'before overwrite');
    f.reset();
    const entries = await f.recovery.remoteHistory();
    expect(f.reads()).toBe(2);
    expect(entries.find(e => e.id === first!.id)!.reason).toBe('changed elsewhere');
    expect(entries).toHaveLength(4);
  });

  it('a damaged or missing cache only costs a full re-read', async () => {
    const f = await setup(4);
    await f.recovery.remoteHistory();
    await f.adapter.write(`${DIR}/history-cache.json`, '{ not json');
    f.reset();
    expect(await f.recovery.remoteHistory()).toHaveLength(4);
    expect(f.reads()).toBe(4);
    await f.adapter.write(`${DIR}/history-cache.json`, JSON.stringify({ version: 1, lastPrunedAt: null, entries: { '.vaultsync/history/x.json': { etag: 'e', size: 1, entry: { bogus: true } } } }));
    f.reset();
    expect(await f.recovery.remoteHistory()).toHaveLength(4);
    expect(f.reads()).toBe(4);
  });

  it('without an ETag in the listing, metadata is always read', async () => {
    const f = await setup(3);
    const list = f.remote.list.bind(f.remote);
    f.remote.list = async prefix => (await list(prefix)).map(({ etag: _e, ...rest }) => rest);
    await f.recovery.remoteHistory(); f.reset();
    await f.recovery.remoteHistory();
    expect(f.reads()).toBe(3);
  });
});

describe('pruning interval', () => {
  it('runs at most once an hour unless forced, and remembers it across restarts', async () => {
    const f = await setup(3);
    const t0 = 1_800_000_000_000;
    expect(await f.recovery.prune(false, t0)).toBe(true);
    const listCalls = f.remote.listCalls;
    expect(await f.recovery.prune(false, t0 + 60_000)).toBe(false);
    expect(f.remote.listCalls).toBe(listCalls);               // nothing was even listed
    // a new Recovery (app restart) sees the same last time
    const again = new Recovery(f.store, f.remote, 30, 1024 * 1024);
    expect(await again.prune(false, t0 + 120_000)).toBe(false);
    expect(await again.prune(true, t0 + 120_000)).toBe(true);
    expect(await again.prune(false, t0 + 120_000 + PRUNE_INTERVAL_MS)).toBe(true);
    expect(await again.prune(false, t0 - 1)).toBe(true);       // a clock set back never blocks pruning
  });

  it('expired history is still deleted, and the deletion is still checked against the server', async () => {
    const f = await setup(4);
    await f.recovery.remoteHistory();                          // fill the cache with the not-yet-expired metadata
    await age(f.remote, f.recovery);
    const protectedOne = f.store.state.history[0]!;
    const read = await f.remote.read(protectedOne.remotePath);
    // right after the history is listed, another device protects one entry: it must survive although it looked expired
    const list = f.remote.list.bind(f.remote);
    f.remote.list = async prefix => {
      const listed = await list(prefix);
      if (prefix) f.remote.forcePut(protectedOne.remotePath, utf8(JSON.stringify({ ...JSON.parse(new TextDecoder().decode(read!.data)), createdAt: 0, protected: true })));
      return listed;
    };
    expect(await f.recovery.prune(true)).toBe(true);
    const left = (await f.remote.list('.vaultsync/history')).map(e => e.path);
    expect(left).toContain(protectedOne.remotePath);
    expect(left.filter(p => p.endsWith('.json'))).toHaveLength(1);
  });

  it('a failed prune does not count as done', async () => {
    const f = await setup(2);
    f.remote.listError = new Error('offline');
    await expect(f.recovery.prune(false, 1_800_000_000_000)).rejects.toThrow('offline');
    f.remote.listError = undefined;
    expect(await f.recovery.prune(false, 1_800_000_000_000 + 1000)).toBe(true);
  });
});
