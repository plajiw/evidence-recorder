import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { appHeightOf, cutsFrom, exportVideo, pairOf } from '../../src/export.js';
import { findFfmpeg } from '../../src/runtime.js';

const ROOT = mkdtempSync(path.join(tmpdir(), 'evrec-export-'));
after(() => rmSync(ROOT, { recursive: true, force: true }));

const line = (t, avg) => `frame:0 pts:1 pts_time:${t}\nlavfi.signalstats.YAVG=${avg}\n`;

/** Fake recording: green app (640x360) over a red strip (40 px); a white card shows up at `card` seconds. */
function recording(name, label, { seconds = 6, card = 5 } = {}) {
  const dir = path.join(ROOT, 'orders', name);
  mkdirSync(dir, { recursive: true });
  execFileSync(findFfmpeg(), ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=green:s=640x360:r=15:d=${seconds}`, '-f', 'lavfi', '-i', `color=red:s=640x40:r=15:d=${seconds}`, '-filter_complex',
    `[0]drawbox=x=100:y=100:w=60:h=30:color=white:t=fill:enable='gte(t,${card})'[a];[a][1]vstack`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(dir, 'video.mp4')]);
  writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ label, lang: 'en', video: { file: 'video.mp4', resolution: '640x400', appHeight: 360, fps: 15 } }));
  return dir;
}
function probe(file) {
  const out = spawnSync(findFfmpeg(), ['-i', file], { encoding: 'utf8' }).stderr;
  const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(out);
  return { size: /(\d{3,}x\d{3,})/.exec(out)[1], seconds: h * 3600 + m * 60 + +s };
}
/** Average color of the bottom 20 px, to prove the red strip is gone. */
const bottom = (file) => [...execFileSync(findFfmpeg(), ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'crop=iw:20:0:ih-20,scale=1:1,format=rgb24', '-f', 'rawvideo', '-'])];

test('waits are cut but a small change on screen is kept', () => {
  const log = line(1, 200) + line(10, 16) + line(20, 16.2) + line(30, 16);
  assert.deepEqual(cutsFrom(log, 1.5), [[2.5, 19.8], [21.5, 30]]); // 16.2 is ~0.1 % of the pixels: a new card
  assert.deepEqual(cutsFrom(line(1, 200) + line(2, 200) + line(3, 200), 1.5), []);
  assert.deepEqual(cutsFrom(line(10, 16.005), 1.5), [[1.5, 10]]); // a blinking caret is not a change
});

test('app height comes from the result, with a fallback for older recordings', () => {
  assert.equal(appHeightOf({ video: { appHeight: 720 } }, null, 820), 720);
  assert.equal(appHeightOf({ video: {} }, null, 1180), 1080);
  assert.equal(appHeightOf({ video: {}, origin: { network: true } }, null, 1680), 1080);
  assert.equal(appHeightOf(null, { tela: 'celular' }, 1332), 1266);
});

test('the pair has the same viewport, and the compared one wins over the latest', async () => {
  const parent = path.join(ROOT, 'pairs'), make = (n) => { mkdirSync(path.join(parent, n), { recursive: true }); return path.join(parent, n); };
  const before = make('20260101-100000-wide-before'), later = make('20260101-120000-wide-before'), fix = make('20260101-110000-wide-after');
  make('20260101-130000-mobile-before');
  assert.equal(await pairOf(fix), later);
  writeFileSync(path.join(fix, 'comparison.json'), JSON.stringify({ before: before.replaceAll('\\', '/') }));
  assert.equal(await pairOf(fix), before);
  assert.equal(await pairOf(before), fix);
  assert.equal(await pairOf(make('20260101-140000')), null);
});

test('exports without the strip and faster, keeps the original and reuses the file', async () => {
  const dir = recording('20260101-100000', null), original = readFileSync(path.join(dir, 'video.mp4'));
  const r = await exportVideo(dir, { speed: 1.5, root: ROOT }), p = probe(r.file);
  assert.equal(p.size, '640x360');
  assert.ok(Math.abs(p.seconds - 4) < 0.2, `duration ${p.seconds}`);
  const [red, green] = bottom(r.file);
  assert.ok(green > 90 && red < 40, `bottom color ${red},${green}`);
  assert.deepEqual(readFileSync(path.join(dir, 'video.mp4')), original);
  assert.equal((await exportVideo(dir, { speed: 1.5, root: ROOT })).cached, true);
  utimesSync(path.join(dir, 'video.mp4'), new Date(), new Date(Date.now() + 60e3)); // recorded again after the export
  assert.equal((await exportVideo(dir, { speed: 1.5, root: ROOT })).cached, false);
  assert.equal(probe((await exportVideo(dir, { strip: true, speed: 2, root: ROOT })).file).size, '640x400');
  await assert.rejects(exportVideo(dir, { speed: 3, root: ROOT }), /speed/);
});

test('shortens waits and joins before and after in the right order', async () => {
  const before = recording('20260101-110000-before', 'before', { seconds: 12, card: 10 }), fix = recording('20260101-120000-after', 'after');
  const cut = probe((await exportVideo(before, { cutWaits: true, root: ROOT })).file);
  assert.ok(cut.seconds > 2.5 && cut.seconds < 5, `cut to ${cut.seconds}`); // 10 s still, then the card for 2 s
  const r = await exportVideo(before, { joined: true, root: ROOT });
  assert.equal(path.dirname(path.dirname(r.file)), path.resolve(fix).replaceAll('\\', '/'));
  assert.ok(Math.abs(probe(r.file).seconds - 22) < 1, 'two 2 s cards plus 12 s and 6 s');
  assert.deepEqual(readdirSync(path.join(fix, 'exports')), [r.name], 'no temporary files left');
  assert.ok(existsSync(r.file));
});
