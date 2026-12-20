// What the "Sync status" screen and the manual-sync notice say. Pure: a snapshot in, text out.
// Counts and times only: no file names, no server address.
export interface StatusSnapshot {
  working: boolean;
  phase: 'preparing' | 'files' | 'pruning' | null;
  processed: number | null;
  total: number | null;
  startedAt: number | null;
  automatic: boolean;
  intervalSeconds: number;
  automaticFailure: boolean;
  conflicts: number;
  last: {
    at: number; durationMs: number | null; source: string; outcome: string;
    changed: number | null; conflicts: number | null; errors: number | null; skipped: number | null; deferred: number | null;
  } | null;
}
export interface StatusText { title: string; percent: number | null; lines: string[] }

const seconds = (ms: number): string => (ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))} 秒` : `${Math.floor(ms / 60_000)} 分 ${Math.round((ms % 60_000) / 1000)} 秒`);
const clock = (at: number): string => { const d = new Date(at); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const OUTCOMES: Record<string, string> = {
  completed: '完了', 'completed-with-deferred': '完了（一部保留）', 'completed-with-issues': '完了（エラー・スキップあり）', interrupted: '中断', failed: '失敗',
};

export function describeStatus(s: StatusSnapshot, now: number): StatusText {
  const lines: string[] = [];
  let title: string, percent: number | null = null;
  if (s.phase === 'files' && s.total !== null && s.processed !== null) {
    title = `同期中 ${s.processed} / ${s.total} ファイル`;
    percent = s.total === 0 ? 100 : Math.floor((s.processed / s.total) * 100);
  } else if (s.phase === 'pruning') {
    title = '履歴整理中';
  } else if (s.phase === 'preparing') {
    title = '同期の準備中';
    lines.push('サーバーと端末のファイル一覧を確認しています。');
  } else if (s.working) {
    title = '処理中';
  } else {
    title = '待機中';
  }
  if (s.startedAt !== null && s.phase !== null) lines.push(`経過 ${seconds(now - s.startedAt)}`);
  if (s.last) {
    const l = s.last;
    const counts = [l.changed !== null ? `変更 ${l.changed}` : null, l.conflicts !== null ? `競合 ${l.conflicts}` : null, l.errors !== null ? `エラー ${l.errors}` : null,
      l.skipped ? `スキップ ${l.skipped}` : null, l.deferred ? `保留 ${l.deferred}` : null].filter(Boolean).join(' · ');
    lines.push(`前回: ${clock(l.at)}（${seconds(now - l.at)}前）· ${l.source === 'automatic' ? '自動' : '手動'} · ${OUTCOMES[l.outcome] ?? l.outcome}${l.durationMs !== null ? ` · ${seconds(l.durationMs)}` : ''}${counts ? ` · ${counts}` : ''}`);
  } else {
    lines.push('この起動ではまだ同期していません。');
  }
  if (s.automaticFailure) lines.push('前回の自動同期は失敗しました。「自動同期エラーを確認」で内容を見られます。');
  if (!s.working && s.conflicts > 0) lines.push(`未解決の競合: ${s.conflicts} 件`);
  lines.push(s.automatic ? `自動同期: 有効（終了後 ${s.intervalSeconds} 秒ごと）` : '自動同期: 無効');
  return { title, percent, lines };
}
