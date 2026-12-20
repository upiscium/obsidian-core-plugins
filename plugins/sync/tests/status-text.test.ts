import { describe, expect, it } from 'vitest';
import { describeStatus, type StatusSnapshot } from '../src/status-text';

const base: StatusSnapshot = { working: false, phase: null, processed: null, total: null, startedAt: null, automatic: true, intervalSeconds: 120, automaticFailure: false, conflicts: 0, last: null };
const NOW = new Date(2026, 11, 20, 23, 0, 0).getTime();

describe('describeStatus', () => {
  it('idle, before any sync', () => {
    expect(describeStatus(base, NOW)).toEqual({ title: '待機中', percent: null, lines: ['この起動ではまだ同期していません。', '自動同期: 有効（終了後 120 秒ごと）'] });
  });
  it('files: counts, percent and elapsed time', () => {
    const t = describeStatus({ ...base, working: true, phase: 'files', processed: 405, total: 1618, startedAt: NOW - 7_400 }, NOW);
    expect(t.title).toBe('同期中 405 / 1618 ファイル');
    expect(t.percent).toBe(25);
    expect(t.lines[0]).toBe('経過 7 秒');
  });
  it('preparing and pruning', () => {
    expect(describeStatus({ ...base, working: true, phase: 'preparing', startedAt: NOW }, NOW).title).toBe('同期の準備中');
    const p = describeStatus({ ...base, working: true, phase: 'pruning', processed: 1618, total: 1618, startedAt: NOW - 95_000 }, NOW);
    expect(p.title).toBe('履歴整理中');
    expect(p.lines[0]).toBe('経過 1 分 35 秒');
  });
  it('the last result, failures and conflicts', () => {
    const t = describeStatus({ ...base, automatic: false, automaticFailure: true, conflicts: 2,
      last: { at: NOW - 65_000, durationMs: 12_100, source: 'manual', outcome: 'completed-with-issues', changed: 3, conflicts: 0, errors: 1, skipped: 0, deferred: 0 } }, NOW);
    expect(t.lines).toEqual([
      '前回: 22:58（1 分 5 秒前）· 手動 · 完了（エラー・スキップあり） · 12 秒 · 変更 3 · 競合 0 · エラー 1',
      '前回の自動同期は失敗しました。「自動同期エラーを確認」で内容を見られます。',
      '未解決の競合: 2 件',
      '自動同期: 無効',
    ]);
  });
  it('an empty plan is 100%', () => {
    expect(describeStatus({ ...base, working: true, phase: 'files', processed: 0, total: 0, startedAt: NOW }, NOW).percent).toBe(100);
  });
});
