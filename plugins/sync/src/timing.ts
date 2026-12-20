// Where does a sync cycle spend its time? Counts, durations and bytes per operation, kept in memory only.
// Names are fixed operation names and numbers: no file names, no server address, nothing that identifies the Vault.
export interface TimingRow { name: string; ms: number; calls: number; bytes: number }
export interface TimingRun {
  startedAt: number;
  source: 'manual' | 'automatic';
  totalMs: number;
  outcome: 'completed' | 'failed';
  rows: TimingRow[];
  notes: Record<string, number>;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Timings {
  private readonly rows = new Map<string, TimingRow>();
  readonly notes: Record<string, number> = {};
  add(name: string, ms: number, bytes = 0): void {
    const row = this.rows.get(name) ?? { name, ms: 0, calls: 0, bytes: 0 };
    row.ms += ms; row.calls += 1; row.bytes += bytes;
    this.rows.set(name, row);
  }
  /** A single number (e.g. how many history entries there were). */
  note(name: string, value: number): void { this.notes[name] = value; }
  async measure<T>(name: string, run: () => Promise<T>): Promise<T> {
    const started = now();
    try { return await run(); } finally { this.add(name, now() - started); }
  }
  snapshot(): { rows: TimingRow[]; notes: Record<string, number> } {
    return { rows: [...this.rows.values()].map(row => ({ ...row, ms: Math.round(row.ms * 10) / 10 })), notes: { ...this.notes } };
  }
}

/** The Timings the instrumented stores write to right now (none between syncs, so idle calls are not counted). */
export class TimingSink { current: Timings | null = null; }

function bytesOf(value: unknown): number {
  if (value instanceof Uint8Array) return value.byteLength;
  if (value && typeof value === 'object' && (value as { data?: unknown }).data instanceof Uint8Array) return ((value as { data: Uint8Array }).data).byteLength;
  return 0;
}

/** Wraps an object so that every method call is timed under `<prefix>.<method>`. Behaviour is unchanged. */
export function instrument<T extends object>(target: T, prefix: string, sink: TimingSink): T {
  return new Proxy(target, {
    get(object, property, receiver) {
      const value = Reflect.get(object, property, object);
      if (typeof value !== 'function' || typeof property !== 'string') return value;
      return (...args: unknown[]) => {
        const timings = sink.current;
        if (!timings) return value.apply(object, args);
        const label = property === 'list' && typeof args[0] === 'string' ? `${prefix}.list(履歴)` : `${prefix}.${property}`;
        const argBytes = bytesOf(args[1]) || bytesOf(args[0]);
        const started = now();
        let result: unknown;
        try { result = value.apply(object, args); } catch (error) { timings.add(label, now() - started, argBytes); throw error; }
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          return (result as Promise<unknown>).then(
            resolved => { timings.add(label, now() - started, argBytes + bytesOf(resolved)); return resolved; },
            error => { timings.add(label, now() - started, argBytes); throw error; },
          );
        }
        timings.add(label, now() - started, argBytes);
        return result;
      };
    },
  });
}

const LABELS: Record<string, string> = {
  'phase.context': '準備（設定・状態の読み込み）',
  'phase.engine': '同期（一覧の取得・ファイルの照合・転送）',
  'phase.prune': '履歴整理',
  'prune.listing': '履歴整理: リモートの履歴一覧とメタデータの取得',
  'prune.delete': '履歴整理: 期限切れのリモート履歴の削除',
  'prune.local': '履歴整理: 端末の履歴保存と不要データの掃除',
  'local.list': '端末: ファイル一覧',
  'local.read': '端末: ファイルの読み込み',
  'local.write': '端末: ファイルの書き込み',
  'remote.list': 'サーバー: ファイル一覧',
  'remote.list(履歴)': 'サーバー: 履歴の一覧',
  'remote.versionHints': 'サーバー: 版情報の一括取得',
  'remote.read': 'サーバー: 読み込み',
  'remote.put': 'サーバー: 書き込み',
  'remote.delete': 'サーバー: 削除',
  'remote.verify': 'サーバー: 接続の検査',
  'store.save': '状態: 保存',
  'store.store': '状態: 内容の保存',
  'store.read': '状態: 内容の読み込み',
  'store.collectGarbage': '状態: 不要データの掃除',
  'store.load': '状態: 読み込み',
};
const NOTE_LABELS: Record<string, string> = {
  'history.remote': '履歴の件数（サーバー）', 'history.expired': 'うち期限切れ', 'history.local': '履歴の件数（端末）', 'files.total': '同期対象のファイル数',
  'history.cached': '履歴メタデータ: 端末のキャッシュを使用', 'history.fetched': '履歴メタデータ: サーバーから取得',
  'local.skipped': '端末: 変更なしとして読み込みを省いたファイル',
  'local.fullCheck': '端末: 全ファイルを読んで確認した回（1 日 1 回）',
  'prune.skipped': '履歴整理: 前回から 1 時間以内のため省略', 'prune.failed': '履歴整理: 失敗（同期レポートのエラーを参照）',
};
export const timingLabel = (name: string): string => LABELS[name] ?? name;

const mib = (bytes: number): string => (bytes === 0 ? '-' : `${(bytes / 1048576).toFixed(bytes < 1048576 ? 2 : 1)} MiB`);
const seconds = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} 秒` : `${Math.round(ms)} ms`);

/** The plain-text form shown in the timing screen and copied from it. */
export function formatTimingRun(run: TimingRun): string {
  const lines = [`${new Date(run.startedAt).toLocaleString()} · ${run.source === 'automatic' ? '自動' : '手動'} · ${run.outcome === 'failed' ? '失敗' : '完了'} · 合計 ${seconds(run.totalMs)}`];
  const rows = [...run.rows].sort((a, b) => (a.name.startsWith('phase.') === b.name.startsWith('phase.') ? b.ms - a.ms : a.name.startsWith('phase.') ? -1 : 1));
  for (const row of rows) lines.push(`${timingLabel(row.name)}: ${seconds(row.ms)}（${row.calls} 回${row.calls > 1 ? `、平均 ${seconds(row.ms / row.calls)}` : ''}${row.bytes ? `、${mib(row.bytes)}` : ''}）`);
  for (const [name, value] of Object.entries(run.notes)) lines.push(`${NOTE_LABELS[name] ?? name}: ${value}`);
  return lines.join('\n');
}
