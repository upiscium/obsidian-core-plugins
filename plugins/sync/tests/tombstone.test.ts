// A file deleted on both sides stays recorded (base = null). A later sync must not ask the server about it again
// when the server listing already shows it absent and the device has no file either; anything else is unchanged.
import { describe, expect, it } from 'vitest';
import { makeEngine, utf8 } from './helpers';

async function deletedEverywhere(count: number) {
  const f = makeEngine();
  await f.engine.initialize();
  for (let i = 0; i < count; i++) f.local.seed(`notes/n${i}.md`, utf8(`note ${i}`));
  await f.engine.sync();                                   // uploaded
  for (let i = 0; i < count; i++) f.local.remove(`notes/n${i}.md`);
  await f.engine.sync();                                   // deletion sent to the server
  let reads = 0;
  f.remote.beforeRead = () => { reads++; };
  return { f, reads: () => reads, reset: () => { reads = 0; } };
}

describe('files deleted on both sides', () => {
  it('a no-op sync does not read them from the server', async () => {
    const { f, reads } = await deletedEverywhere(5);
    expect(Object.values(f.engine.state.bases).filter(v => v === null)).toHaveLength(5);
    const report = await f.engine.sync();
    expect(report.changed).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(reads()).toBe(0);
  });
});

describe('files deleted on both sides, then back', () => {
  it('a file recreated on the server is downloaded as before', async () => {
    const { f } = await deletedEverywhere(2);
    f.remote.seed('notes/n0.md', utf8('back on the server'));
    const report = await f.engine.sync();
    expect(report.changed).toEqual(['notes/n0.md']);
    expect(f.local.files.get('notes/n0.md')).toEqual(utf8('back on the server'));
  });

  it('a file recreated on the device is uploaded as before', async () => {
    const { f } = await deletedEverywhere(2);
    f.local.seed('notes/n1.md', utf8('back on the device'));
    const report = await f.engine.sync();
    expect(report.changed).toEqual(['notes/n1.md']);
    expect((await f.remote.read('notes/n1.md'))?.data).toEqual(utf8('back on the device'));
  });

  it('a file recreated on both sides with different content is a conflict, as before', async () => {
    const { f } = await deletedEverywhere(1);
    f.local.seed('notes/n0.md', utf8('device'));
    f.remote.seed('notes/n0.md', utf8('server'));
    const report = await f.engine.sync();
    expect(report.conflicts).toEqual(['notes/n0.md']);
  });

  it('reads the device file no more often than for a file that was never synced', async () => {
    const { f } = await deletedEverywhere(1);
    f.local.seed('notes/n0.md', utf8('new'));
    let before = f.local.readCalls;
    await f.engine.sync();
    const tombstoneReads = f.local.readCalls - before;
    const fresh = makeEngine(); await fresh.engine.initialize();
    fresh.local.seed('notes/n0.md', utf8('new'));
    before = fresh.local.readCalls;
    await fresh.engine.sync();
    expect(tombstoneReads).toBe(fresh.local.readCalls - before);
  });
});
