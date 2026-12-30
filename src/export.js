// Exporta um vídeo já gravado em outra versão: sem a faixa, mais rápido, sem esperas ou com antes e depois juntos.
// Exports a recorded video in another version: no strip, faster, without waits, or before and after joined.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { outputDir, projectRoot } from './config.js';
import { ffmpeg, findFfmpeg, openBrowser } from './runtime.js';

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
const WAIT = 2.5; // parado além disto é espera / still for longer than this is a wait
const KEEP = 1.5; // quanto da espera fica no vídeo final, para dar tempo de ler / how much stays in the final video, so it can be read
const CHANGED = 150 / (1920 * 1080); // fração de pixels: cursor piscando fica abaixo, card ou aviso passa / a blinking caret stays below, a card or notice goes above
const LABELS = { antes: 'before', depois: 'after' };

const json = (f) => readFile(f, 'utf8').then(JSON.parse).catch(() => null);

/**
 * Altura só da aplicação; a faixa (ou o painel de rede) fica sempre embaixo dela.
 * Height of the app alone; the strip (or the network panel) always sits below it.
 */
export function appHeightOf(result, legacy, height) {
  if (result?.video?.appHeight) return result.video.appHeight;
  if (result) return height - (result.origin?.network ? 600 : 100); // gravações antigas / older recordings
  return { tablet: 1770, celular: 1266 }[legacy?.tela] ?? 1080;
}

/**
 * Trechos parados que podem sair, como pares [início, fim]; `log` traz o brilho médio da diferença entre quadros (16 = nada mudou).
 * Still parts that can go, as [start, end] pairs; `log` has the mean brightness of the difference between frames (16 = no change).
 */
export function cutsFrom(log, keep = KEEP, wait = WAIT) {
  const cuts = [];
  let last = 0, end = 0;
  const still = (to, margin) => { if (to - last >= wait && to - margin - last - keep > 0.3) cuts.push([last + keep, to - margin]); };
  for (const [, t, avg] of log.matchAll(/pts_time:([\d.]+)\s+lavfi\.signalstats\.YAVG=([\d.e+-]+)/g)) {
    end = +t;
    if ((avg - 16) / 219 > CHANGED) { still(end, 0.2); last = end; } // 0,2 s = uma amostra / one sample
  }
  still(end, 0);
  return cuts;
}

/** Resultado da gravação, no formato novo ou no da skill antiga. / Recording result, new or old skill format. */
async function load(dir) {
  const r = await json(path.join(dir, 'result.json')), old = r ? null : await json(path.join(dir, 'resultado.json'));
  const video = r?.video ?? (old?.video && { file: old.video.arquivo ?? 'evidencia.mp4', resolution: old.video.resolucao, fps: old.video.fps });
  if (!video) throw new Error(`no video in ${dir}`);
  const [width, height] = video.resolution.split('x').map(Number), label = r?.label ?? old?.rotulo ?? null;
  return { file: path.join(dir, video.file), dir, width, height, fps: video.fps ?? 15, label: LABELS[label] ?? label, lang: r?.lang ?? 'pt-BR', appHeight: appHeightOf(r, old, height) };
}

/** Conta os pixels que mudaram, e não a média da tela: um card novo quase não muda a média, mas é a prova. */
/** Counts changed pixels, not the screen average: a new card barely moves the average, but it is the proof. */
function findWaits({ file, width }, height, keep) {
  return new Promise((resolve, reject) => {
    const filter = `fps=5,crop=${width}:${height}:0:0,scale=iw/2:-2:flags=area,format=gray,tblend=all_mode=difference,lut=y='if(gt(val,24),255,0)',`
      + 'scale=iw/4:-2:flags=area,format=yuv420p,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-';
    const p = spawn(findFfmpeg(), ['-v', 'error', '-i', file, '-vf', filter, '-an', '-f', 'null', '-'], { windowsHide: true });
    let log = '', err = '';
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code ? reject(new Error(`ffmpeg: ${err.trim().slice(-400)}`)) : resolve(cutsFrom(log, keep))));
  });
}

/** Cartões "Antes" e "Depois" que separam as partes. / "Before" and "After" cards between the parts. */
async function cards(parts, dir, w, h) {
  const { browser } = await openBrowser({ browser: 'auto' }); // nunca o Chrome real do usuário / never the user's real Chrome
  try {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const files = [];
    for (const p of parts) {
      const before = p.label === 'before', text = p.lang === 'pt-BR' ? (before ? 'Antes' : 'Depois') : before ? 'Before' : 'After';
      await page.setContent(`<body style="margin:0;height:100vh;background:#0f172a;display:grid;place-items:center;font:700 ${Math.round(h / 10)}px 'Segoe UI',system-ui,sans-serif;color:${before ? '#ef4444' : '#22c55e'}">${text}</body>`);
      files.push(path.join(dir, `.card-${process.pid}-${p.label}.png`));
      await page.screenshot({ path: files.at(-1) });
    }
    return files;
  } finally { await browser.close(); }
}

/**
 * O outro lado (antes/depois): o que foi comparado ou, sem comparação, o mais recente com a mesma tela e tema.
 * The other side (before/after): the compared one or, without a comparison, the latest with the same viewport and theme.
 */
export async function pairOf(dir) {
  const [, middle, side] = /^\d{8}-\d{6}(.*)-(before|after|antes|depois)$/.exec(path.basename(dir)) ?? [];
  if (!side) return null;
  const other = { before: 'after', antes: 'depois', after: 'before', depois: 'antes' }[side], parent = path.dirname(dir);
  const others = (await readdir(parent).catch(() => [])).filter((n) => /^\d{8}-\d{6}/.test(n) && n.slice(15) === `${middle}-${other}`).sort().reverse().map((n) => path.join(parent, n));
  const comparedWith = async (after) => {
    const c = (await json(path.join(after, 'comparison.json'))) ?? (await json(path.join(after, 'comparacao.json'))), before = c?.before ?? c?.antes;
    return before ? path.resolve(before) : null;
  };
  if (side === 'after' || side === 'depois') {
    const before = await comparedWith(dir);
    if (before && existsSync(before)) return before;
  } else for (const after of others) if ((await comparedWith(after)) === path.resolve(dir)) return after;
  return others[0] ?? null;
}

/** Aceita a pasta da gravação ou o nome do flow (a mais recente). / Accepts the folder or the flow name (latest). */
async function resolveRecording(ref, root) {
  if (existsSync(path.join(ref, 'result.json')) || existsSync(path.join(ref, 'resultado.json'))) return path.resolve(ref);
  const parent = path.join(outputDir(root), ref), last = (await readdir(parent).catch(() => [])).filter((n) => /^\d{8}-/.test(n)).sort().at(-1);
  if (!last) throw new Error(`recording "${ref}" not found; pass its folder or the flow name`);
  return path.join(parent, last);
}

/**
 * Recorta a faixa e muda a velocidade só nos metadados do H.264: leva 1 s e não perde qualidade nem quadros.
 * Crops the strip and changes the speed in the H.264 metadata only: takes 1 s and loses no quality or frames.
 */
async function remux(p, { speed, height }, out) {
  const coded = Math.ceil(p.height / 16) * 16; // o recorte conta a partir da altura codificada / the crop counts from the coded height
  const bsf = [height < p.height && `h264_metadata=crop_bottom=${coded - height}`,
    speed !== 1 && `setts=pts=PTS/${speed}:dts=DTS/${speed}:duration=DURATION/${speed}`].filter(Boolean);
  await ffmpeg(['-i', p.file, '-map', '0:v', '-c', 'copy', ...(bsf.length ? ['-bsf:v', bsf.join(',')] : []),
    '-map_metadata', -1, '-map_chapters', -1, '-movflags', '+faststart', out]);
}

/** Junta partes e corta esperas; só reencoda os quadros que mudam. / Joins parts and cuts waits; re-encodes only the frames that change. */
async function render(parts, { speed, strip, cutWaits, joined }, out) {
  const heights = parts.map((p) => (strip ? p.height : p.appHeight));
  const W = Math.max(...parts.map((p) => p.width)), H = Math.max(...heights);
  const cardFiles = joined ? await cards(parts, path.dirname(out), W, H) : [];
  try {
    const waits = await Promise.all(parts.map((p, i) => (cutWaits ? findWaits(p, heights[i], KEEP * speed) : [])));
    const inputs = [], filters = [], order = [];
    for (const [i, p] of parts.entries()) {
      if (joined) {
        inputs.push('-loop', 1, '-framerate', 15, '-t', 2, '-i', cardFiles[i]);
        filters.push(`[${i * 2}:v]setsar=1,format=yuv420p,settb=1/90000[c${i}]`);
        order.push(`[c${i}]`);
      }
      const drop = waits[i].map(([a, b]) => `between(t,${a.toFixed(3)},${(b - 0.001).toFixed(3)})`).join('+');
      const time = drop ? `select='not(${drop})',settb=1/90000,setpts=N/(${p.fps * speed}*TB)` : `settb=1/90000,setpts=PTS/${speed}`;
      inputs.push('-i', p.file);
      filters.push(`[${joined ? i * 2 + 1 : i}:v]crop=${p.width}:${heights[i]}:0:0,${time},mpdecimate=max=7:hi=256:lo=128:frac=0.1,`
        + `pad=${W}:${H}:(ow-iw)/2:0:0x0f172a,setsar=1,format=yuv420p[v${i}]`);
      order.push(`[v${i}]`);
    }
    await ffmpeg([...inputs, '-filter_complex', `${filters.join(';')};${order.join('')}concat=n=${order.length}:v=1[v]`, '-map', '[v]', '-map_metadata', -1, '-map_chapters', -1,
      '-fps_mode', 'vfr', '-enc_time_base', '1:90000', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', 21, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
  } finally { await Promise.all(cardFiles.map((f) => rm(f, { force: true }))); }
}

/**
 * Gera em `exports/` da gravação; o vídeo original nunca é alterado e um pedido repetido reaproveita o arquivo.
 * Writes to the recording's `exports/`; the original is never changed and a repeated request reuses the file.
 * @param {string} ref pasta da gravação ou nome do flow / recording folder or flow name
 * @param {{ speed?: number, strip?: boolean, cutWaits?: boolean, joined?: boolean, out?: string, root?: string }} [opts]
 */
export async function exportVideo(ref, { speed = 1, strip = false, cutWaits = false, joined = false, out, root = projectRoot() } = {}) {
  if (!SPEEDS.includes(speed)) throw new Error(`speed: ${SPEEDS.join(', ')}`);
  const dir = await resolveRecording(ref, root);
  const parts = [await load(dir)];
  if (joined) {
    const pair = await pairOf(dir);
    if (!pair) throw new Error('no before/after pair for this recording');
    parts.push(await load(pair));
    if (parts[0].label !== 'before') parts.reverse();
  }
  const home = parts.at(-1).dir; // juntos, fica no "depois" / joined, it lives in the "after"
  const name = [path.basename(path.dirname(dir)), joined ? 'before-after' : parts[0].label, strip && 'strip', cutWaits && 'nowaits', `${speed}x`].filter(Boolean).join('-');
  const file = path.resolve(out ?? path.join(home, 'exports', `${name}.mp4`));
  const done = async (cached) => ({ file: file.replaceAll('\\', '/'), name: path.basename(file), dir: home, cached, mb: +((await stat(file)).size / 1048576).toFixed(2) });
  // só reaproveita se for mais novo que os originais: o par pode ter sido regravado
  // reused only when newer than the originals: the pair may have been re-recorded
  const made = out ? null : (await stat(file).catch(() => null))?.mtimeMs;
  if (made && (await Promise.all(parts.map((p) => stat(p.file)))).every((s) => s.mtimeMs < made)) return done(true);

  await mkdir(path.dirname(file), { recursive: true });
  const partial = path.join(path.dirname(file), `.${process.pid}-${path.basename(file)}`), opts = { speed, strip, cutWaits, joined };
  try {
    if (cutWaits || joined) await render(parts, opts, partial);
    // FFmpeg antigo não tem os filtros de cópia; aí reencoda / an old FFmpeg lacks the copy filters; then it re-encodes
    else await remux(parts[0], { speed, height: strip ? parts[0].height : parts[0].appHeight }, partial).catch(() => render(parts, opts, partial));
    await rename(partial, file); // só aparece pronto / only shows up when finished
  } finally { await rm(partial, { force: true }); }
  return done(false);
}
