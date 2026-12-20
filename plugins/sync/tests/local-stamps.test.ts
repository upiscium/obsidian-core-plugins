// Skipping the read of device files that did not change since their bytes were last proven equal to the base.
import { describe, expect, it } from 'vitest';
import { FULL_CHECK_MS, type LocalStamps } from '../src/engine';
import { makeEngine, utf8 } from './helpers';

const T0 = 1_900_000_000_000;
const OLD = T0 - 3_600_000;   // files last modified an hour before the first sync

function fixture(count: number) {
  let saved: LocalStamps | null = null;
  let clock = T0;
  const f = makeEngine({ stamps: { load: async () => (saved ? structuredClone(saved) : null), save: async s => { saved = structuredClone(s); } }, now: () => clock });
  for (let i = 0; i < count; i++) f.local.seed(`n/${i}.md`, utf8(`note ${i}`), OLD + i);
  let reads = 0;
  f.local.beforeRead = () => { reads++; };
  return { f, reads: () => reads, reset: () => { reads = 0; }, advance: (ms: number) => { clock += ms; }, saved: () => saved, setSaved: (s: LocalStamps | null) => { saved = s; } };
}
async function settled(count: number) {
  const x = fixture(count);
  await x.f.engine.initialize();
  await x.f.engine.sync();            // upload
  x.advance(60_000);
  await x.f.engine.sync();            // reads and proves every file once more; records the stamps
  x.advance(60_000); x.reset();
  return x;
}

describe('device files that did not change', () => {
  it('are not read again while their size and modified time are unchanged', async () => {
    const x = await settled(6);
    const report = await x.f.engine.sync();
    expect(x.reads()).toBe(0);
    expect(report.changed).toEqual([]);
    expect(Object.keys(x.saved()!.files)).toHaveLength(6);
  });

  it('an edited file (new time) is read and uploaded', async () => {
    const x = await settled(3);
    x.f.local.seed('n/1.md', utf8('edited'), T0 + 100_000);
    const report = await x.f.engine.sync();
    expect(report.changed).toEqual(['n/1.md']);
    expect((await x.f.remote.read('n/1.md'))?.data).toEqual(utf8('edited'));
  });

  it('a file rewritten with the same time but a different size is read', async () => {
    const x = await settled(2);
    x.f.local.seed('n/0.md', utf8('a different length'), OLD + 0);
    const report = await x.f.engine.sync();
    expect(report.changed).toEqual(['n/0.md']);
  });

  it('a change on the server is still noticed (the shortcut needs the server unchanged)', async () => {
    const x = await settled(2);
    x.f.remote.forcePut('n/1.md', utf8('from another device'));
    const report = await x.f.engine.sync();
    expect(report.changed).toEqual(['n/1.md']);
    expect(x.f.local.files.get('n/1.md')).toEqual(utf8('from another device'));
  });

  it('a deleted device file is noticed', async () => {
    const x = await settled(2);
    x.f.local.remove('n/0.md');
    const report = await x.f.engine.sync();
    expect(report.changed).toEqual(['n/0.md']);
    expect(await x.f.remote.read('n/0.md')).toBeNull();
  });

  it('every file is read again once a day', async () => {
    const x = await settled(4);
    x.advance(FULL_CHECK_MS);
    await x.f.engine.sync();
    expect(x.reads()).toBe(4);
    x.reset(); x.advance(60_000);
    await x.f.engine.sync();
    expect(x.reads()).toBe(0);
  });

  it('a same-time rewrite the daily check would catch: missed only until then (the documented limit)', async () => {
    const x = await settled(1);
    x.f.local.seed('n/0.md', utf8('NOTE 0'), OLD);          // same size, same time, different bytes
    expect((await x.f.engine.sync()).changed).toEqual([]);
    x.advance(FULL_CHECK_MS);
    expect((await x.f.engine.sync()).changed).toEqual(['n/0.md']);
  });

  it('a file modified within 2 seconds of being read is not recorded', async () => {
    const x = fixture(1);
    await x.f.engine.initialize();
    x.f.local.seed('n/0.md', utf8('note 0'), T0 - 1000);
    await x.f.engine.sync(); await x.f.engine.sync();
    expect(x.saved()!.files['n/0.md']).toBeUndefined();
    x.reset();
    await x.f.engine.sync();
    expect(x.reads()).toBe(1);
  });

  it('a damaged or missing record means reading everything', async () => {
    const x = await settled(3);
    x.setSaved({ fullCheckAt: 'x', files: { 'n/0.md': { size: 'bad' } } } as never);
    await x.f.engine.sync();
    expect(x.reads()).toBe(3);
    x.setSaved(null); x.reset();
    await x.f.engine.sync();
    expect(x.reads()).toBe(3);
  });

  it('without modified times (or without a record store) nothing is skipped', async () => {
    const f = makeEngine();
    await f.engine.initialize();
    f.local.seed('a.md', utf8('a'));
    await f.engine.sync(); await f.engine.sync();
    let reads = 0; f.local.beforeRead = () => { reads++; };
    await f.engine.sync();
    expect(reads).toBe(1);
  });
});
