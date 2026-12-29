// Antes e depois: vídeo lado a lado e o que mudou na tela em cada passo.
// Before and after: side-by-side video and what changed on screen at each step.
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { outputDir, projectRoot } from './config.js';
import { t } from './i18n.js';
import { ffmpeg, openBrowser } from './runtime.js';

/** Roda na página: compara dois PNGs em blocos de 8 px e pinta o que mudou sobre o "depois". */
/** Runs in the page: compares two PNGs in 8 px blocks and paints what changed over the "after". */
async function diff([a, b]) {
  const open = async (s) => createImageBitmap(await (await fetch(s)).blob());
  const [x, y] = await Promise.all([open(a), open(b)]);
  const w = Math.max(x.width, y.width), h = Math.max(x.height, y.height), B = 8;
  const read = (img) => { const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); c.drawImage(img, 0, 0); return c; };
  const cx = read(x), cy = read(y), p = cx.getImageData(0, 0, w, h).data, q = cy.getImageData(0, 0, w, h).data;
  let changed = 0, blocks = 0;
  cy.fillStyle = 'rgba(220,38,38,.38)';
  for (let j = 0; j < h; j += B) for (let i = 0; i < w; i += B, blocks++) {
    let n = 0;
    for (let v = j; v < Math.min(h, j + B); v++) for (let u = i; u < Math.min(w, i + B); u++) {
      const k = (v * w + u) * 4;
      if (Math.abs(p[k] - q[k]) + Math.abs(p[k + 1] - q[k + 1]) + Math.abs(p[k + 2] - q[k + 2]) > 60) n++;
    }
    if (n > 3) { changed++; cy.fillRect(i, j, B, B); }
  }
  const bytes = new Uint8Array(await (await cy.canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { pct: +((changed / blocks) * 100).toFixed(1), png: btoa(s) };
}

/** Acha as pastas mais recentes -before e -after de um flow. */
/** Finds the most recent -before and -after folders of a flow. */
async function latestPair(name, root) {
  const dir = path.join(outputDir(root), name), l = (await readdir(dir).catch(() => [])).sort();
  return ['before', 'after'].map((r) => l.findLast((x) => x.endsWith(`-${r}`) || x.endsWith(`-${{ before: 'antes', after: 'depois' }[r]}`))).map((x) => x && path.join(dir, x));
}

/**
 * Gera comparison.mp4 (vermelho = antes, verde = depois) e comparison/NN-{before,after,diff}.png na pasta do depois.
 * Builds comparison.mp4 (red = before, green = after) and comparison/NN-{before,after,diff}.png in the after folder.
 */
export async function compare(a, b, { root = projectRoot() } = {}) {
  let [before, after] = [a, b].map((p) => p && path.resolve(p));
  if (!b && a) [before, after] = await latestPair(a, root);
  if (!before || !after) throw new Error(t('compare.usage'));
  const result = (p) => readFile(path.join(p, 'result.json'), 'utf8').then(JSON.parse);
  const [rb, ra] = await Promise.all([result(before), result(after)]);
  const out = { schema: 'evrec/comparison@1', before: before.replaceAll('\\', '/'), statusBefore: rb.status, statusAfter: ra.status, video: null, steps: [] };
  const vid = (r) => r.video?.file ?? (r.video && 'evidencia.mp4');
  if (rb.video && ra.video) {
    const side = (i, color) => `[${i}:v]scale=960:-2,setsar=1,pad=iw+8:ih+8:4:4:${color},tpad=stop_mode=clone:stop=-1[v${i}]`;
    await ffmpeg(['-i', path.join(before, vid(rb)), '-i', path.join(after, vid(ra)), '-filter_complex', `${side(0, '0xdc2626')};${side(1, '0x16a34a')};[v0][v1]hstack[v]`,
      '-map', '[v]', '-t', Math.max(rb.video.duration ?? rb.video.duracao, ra.video.duration ?? ra.video.duracao), '-c:v', 'libx264', '-crf', 26, '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      path.join(after, 'comparison.mp4')]);
    out.video = 'comparison.mp4';
  }
  const clean = async (p) => (await readdir(path.join(p, 'screenshots', 'clean')).catch(() => [])).sort();
  const [lb, la] = await Promise.all([clean(before), clean(after)]);
  if (lb.length && la.length) {
    await mkdir(path.join(after, 'comparison'), { recursive: true });
    const { browser } = await openBrowser();
    const page = await browser.newPage();
    for (const f of la) {
      const pair = lb.find((x) => x === f) ?? lb.find((x) => x.slice(0, 2) === f.slice(0, 2));
      if (!pair) { out.steps.push({ step: f.slice(3, -4).replaceAll('-', ' '), onlyAfter: true }); continue; }
      const [x, y] = await Promise.all([readFile(path.join(before, 'screenshots', 'clean', pair)), readFile(path.join(after, 'screenshots', 'clean', f))]);
      const { pct, png } = await page.evaluate(diff, [x, y].map((buf) => `data:image/png;base64,${buf.toString('base64')}`));
      const n = f.slice(0, 2);
      await Promise.all([writeFile(path.join(after, 'comparison', `${n}-before.png`), x), writeFile(path.join(after, 'comparison', `${n}-after.png`), y),
        writeFile(path.join(after, 'comparison', `${n}-diff.png`), Buffer.from(png, 'base64'))]);
      out.steps.push({ n, step: f.slice(3, -4).replaceAll('-', ' '), changedPct: pct });
    }
    await browser.close();
  }
  await writeFile(path.join(after, 'comparison.json'), JSON.stringify(out, null, 2));
  const text = [`before: ${rb.status} | after: ${ra.status}`, out.video ? `video: ${path.join(after, out.video).replaceAll('\\', '/')}` : 'no video on both sides',
    ...(out.steps.length ? ['screen change per step (dynamic data also counts):', ...out.steps.map((s) => `  ${s.onlyAfter ? 'only after' : `${s.changedPct}%`}  ${s.step}`),
      `images: ${path.join(after, 'comparison').replaceAll('\\', '/')}`] : existsSync(path.join(after, 'screenshots')) ? [] : ['record both with --mode both to diff each step'])].join('\n');
  return { result: out, text };
}
