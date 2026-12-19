import type { HistoryEntry, RecoveryStore, RemoteStore } from './contracts';
import { decode, encode, equal, hash } from './bytes';
import { PersistentStore, validateHistory } from './persistence';
import type { Timings } from './timing';

/** How often an automatic or manual sync prunes the history (a forced prune ignores it). */
export const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
const FETCH_CONCURRENCY = 6;

/** Device-local and advisory: what the history metadata on the server looked like when last read. A deletion always
 * re-reads and re-checks the metadata, so a stale or damaged cache can never make pruning delete the wrong thing. */
interface HistoryCache { version: 1; lastPrunedAt: number | null; entries: Record<string, { etag: string; size: number; entry: HistoryEntry }> }

async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => { while (next < items.length) { const index = next++; results[index] = await run(items[index]!); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export class Recovery implements RecoveryStore {
  /** Set for the duration of one sync so that the time spent pruning can be seen; never affects what is pruned. */
  timings: Timings | null = null;
  constructor(readonly store: PersistentStore, readonly remote: RemoteStore, readonly days: number, readonly quotaBytes: number) {}
  private binaryPath(entry: HistoryEntry): string { return `.vaultsync/history/${entry.id}.bin`; }
  private get cachePath(): string { return `${this.store.directory}/history-cache.json`; }
  private async loadCache(): Promise<HistoryCache> {
    const empty: HistoryCache = { version: 1, lastPrunedAt: null, entries: Object.create(null) };
    try {
      if (!(await this.store.adapter.exists(this.cachePath))) return empty;
      const raw = JSON.parse(await this.store.adapter.read(this.cachePath)) as HistoryCache;
      if (raw?.version !== 1 || typeof raw.entries !== 'object' || raw.entries === null) return empty;
      const entries: HistoryCache['entries'] = Object.create(null);
      for (const [path, item] of Object.entries(raw.entries)) {
        if (!item || typeof item.etag !== 'string' || !item.etag || !Number.isSafeInteger(item.size)) continue;
        try { const entry = validateHistory(item.entry); if (entry.remotePath === path) entries[path] = { etag: item.etag, size: item.size, entry }; } catch { /* drop a damaged item */ }
      }
      return { version: 1, lastPrunedAt: Number.isFinite(raw.lastPrunedAt) ? raw.lastPrunedAt : null, entries };
    } catch { return empty; }   // an unreadable cache only costs a full re-read
  }
  private async saveCache(cache: HistoryCache): Promise<void> {
    try { await this.store.adapter.write(this.cachePath, JSON.stringify(cache)); } catch { /* advisory */ }
  }
  async backup(path: string, data: Uint8Array, reason: string, protectedCopy = false): Promise<void> {
    if (data.byteLength > this.quotaBytes) throw new Error('履歴上限より大きいファイルを保護できません。履歴容量の設定を増やしてください。');
    const blob = await this.store.store(data);
    const duplicate = this.store.state.history.find(entry => entry.path === path && entry.reason === reason && entry.blob.hash === blob.hash && entry.protected === protectedCopy);
    const id = duplicate?.id ?? crypto.randomUUID();
    const entry: HistoryEntry = duplicate ?? { id, path, blob, reason, protected: protectedCopy, createdAt: Date.now(), remotePath: `.vaultsync/history/${id}.json` };
    if (!duplicate) {
      this.store.state.history.push(entry);
      await this.store.save(this.store.state);
    }
    // Local references are durable before any network operation; retries can reuse incomplete entries.
    const remoteBlob = await this.remote.read(this.binaryPath(entry));
    if (remoteBlob) {
      if (!equal(remoteBlob.data, data)) throw new Error('リモート復元データが変更されています。同期を停止しました。');
    } else await this.remote.put(this.binaryPath(entry), data, null);
    const metadata = await this.remote.read(entry.remotePath);
    if (metadata) {
      const existing = this.parse(metadata.data, entry.remotePath);
      if (existing.blob.hash !== entry.blob.hash || existing.path !== entry.path || existing.protected !== entry.protected) throw new Error('復元メタデータが一致しません。');
    } else await this.remote.put(entry.remotePath, encode(JSON.stringify(entry)), null);
  }
  private parse(data: Uint8Array, path: string): HistoryEntry {
    const entry = validateHistory(JSON.parse(decode(data)));
    if (entry.remotePath !== path) throw new Error('復元履歴の識別子が一致しません。');
    return entry;
  }
  /** All history metadata on the server. Metadata whose listed version (ETag) and size match the device cache is not
   * downloaded again; the rest is read a few at a time. The order is the listing order. */
  async remoteHistory(): Promise<HistoryEntry[]> {
    const listed = (await this.remote.list('.vaultsync/history')).filter(file => /^\.vaultsync\/history\/[a-f0-9-]{36}\.json$/.test(file.path));
    for (const file of listed) if (file.size > 64 * 1024) throw new Error('復元メタデータが大きすぎます。');
    const cache = await this.loadCache();
    const fresh: HistoryCache['entries'] = Object.create(null);
    let cached = 0, fetched = 0;
    const entries = await mapLimit(listed, FETCH_CONCURRENCY, async file => {
      const hit = cache.entries[file.path];
      if (hit && file.etag && hit.etag === file.etag && hit.size === file.size) { cached++; fresh[file.path] = hit; return hit.entry; }
      const remote = await this.remote.read(file.path);
      if (remote === null) return null; // Concurrent retention removed an entry; not a user-file deletion inference.
      fetched++;
      const entry = this.parse(remote.data, file.path);
      if (file.etag && remote.data.byteLength === file.size) fresh[file.path] = { etag: file.etag, size: file.size, entry };
      return entry;
    });
    this.timings?.note('history.cached', cached);
    this.timings?.note('history.fetched', fetched);
    await this.saveCache({ version: 1, lastPrunedAt: cache.lastPrunedAt, entries: fresh });
    return entries.filter((entry): entry is HistoryEntry => entry !== null);
  }
  async content(entry: HistoryEntry): Promise<Uint8Array> {
    validateHistory(entry);
    // A missing/corrupted local copy may still have a verified remote copy.
    try { return await this.store.read(entry.blob); } catch { /* attempt remote recovery */ }
    const remote = await this.remote.read(this.binaryPath(entry));
    if (!remote || remote.data.length !== entry.blob.size || await hash(remote.data) !== entry.blob.hash) throw new Error('復元用コピーが存在しないか、破損しています。');
    return remote.data;
  }
  async release(path: string): Promise<void> {
    for (const entry of this.store.state.history.filter(item => item.path === path && item.protected)) {
      const remote = await this.remote.read(entry.remotePath);
      if (!remote) throw new Error('保護中のリモート復元メタデータが見つかりません。');
      const existing = this.parse(remote.data, entry.remotePath);
      if (existing.blob.hash !== entry.blob.hash || existing.path !== path) throw new Error('保護中の復元データが変更されています。');
      await this.remote.put(entry.remotePath, encode(JSON.stringify({ ...entry, protected: false })), remote.etag);
      entry.protected = false;
      await this.store.save(this.store.state);
    }
  }
  private expired(entries: HistoryEntry[]): HistoryEntry[] {
    const ordinary = entries.filter(entry => !entry.protected).sort((a, b) => a.createdAt - b.createdAt);
    let total = ordinary.reduce((sum, entry) => sum + entry.blob.size, 0);
    const cutoff = Date.now() - this.days * 86400 * 1000;
    return ordinary.filter(entry => {
      if (entry.createdAt < cutoff || total > this.quotaBytes) { total -= entry.blob.size; return true; }
      return false;
    });
  }
  /** Prunes at most once per PRUNE_INTERVAL_MS (remembered on this device) unless forced. Returns whether it ran. */
  async prune(force = false, now = Date.now()): Promise<boolean> {
    // Remote quota is shared across devices; local quota applies to this device's history only.
    const timings = this.timings;
    const last = (await this.loadCache()).lastPrunedAt;
    if (!force && last !== null && now >= last && now - last < PRUNE_INTERVAL_MS) { timings?.note('prune.skipped', 1); return false; }
    const remoteEntries = timings ? await timings.measure('prune.listing', () => this.remoteHistory()) : await this.remoteHistory();
    const expired = this.expired(remoteEntries);
    timings?.note('history.remote', remoteEntries.length);
    timings?.note('history.expired', expired.length);
    const deleteStarted = performance.now();
    for (const entry of expired) {
      const current = await this.remote.read(entry.remotePath);
      if (!current) continue;
      const fresh = this.parse(current.data, entry.remotePath);
      if (fresh.protected || JSON.stringify(fresh) !== JSON.stringify(entry)) continue;
      const binary = await this.remote.read(this.binaryPath(entry));
      if (binary && (binary.data.length !== entry.blob.size || await hash(binary.data) !== entry.blob.hash)) throw new Error('履歴内容が変化したため整理を停止しました。');
      // A conditional manifest delete serializes pruning against protection updates.
      await this.remote.delete(entry.remotePath, current.etag);
      if (binary) await this.remote.delete(this.binaryPath(entry), binary.etag);
    }
    timings?.add('prune.delete', performance.now() - deleteStarted);
    const localStarted = performance.now();
    const removed = new Set(this.expired(this.store.state.history).map(entry => entry.id));
    this.store.state.history = this.store.state.history.filter(entry => !removed.has(entry.id));
    timings?.note('history.local', this.store.state.history.length);
    await this.store.save(this.store.state);
    await this.store.collectGarbage();
    timings?.add('prune.local', performance.now() - localStarted);
    const cache = await this.loadCache();
    for (const entry of expired) delete cache.entries[entry.remotePath];
    await this.saveCache({ ...cache, lastPrunedAt: now });
    return true;
  }
}
