// Gravação de uma página pelo screencast do protocolo e montagem do vídeo com FFmpeg.
// Recording a page through the protocol screencast and assembling the video with FFmpeg.
import { copyFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ffmpeg } from './runtime.js';

export const SCALE = 1.5; // layout de 1280x720, quadros de 1920x1080 / 1280x720 layout, 1920x1080 frames

/** Câmera de uma página; só chegam quadros quando algo muda na tela. */
/** Camera for one page; frames only arrive when something changes on screen. */
export class Camera {
  constructor(page, prefix, dir, clock) { Object.assign(this, { page, prefix, dir, clock, frames: [], writes: [] }); }

  store(buffer, t) {
    const file = `${this.prefix}-${String(this.frames.length).padStart(5, '0')}.jpg`;
    this.frames.push({ file, t });
    this.writes.push(writeFile(path.join(this.dir, file), buffer));
  }

  async start() {
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.store(await this.page.screenshot({ type: 'jpeg', quality: 90 }), 0);
    this.cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      this.cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      const { t0, recording } = this.clock;
      if (recording) this.store(Buffer.from(data, 'base64'), Math.max(0, (metadata.timestamp ?? Date.now() / 1000) - t0 / 1000));
    });
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 4000, maxHeight: 4000 });
  }

  /**
   * O Chrome para de mandar quadros quando o tamanho da página muda; reinicia e grava o quadro atual na hora.
   * Chrome stops sending frames when the page size changes; restarts and stores the current frame right away.
   */
  async refresh() {
    if (!this.cdp) return;
    await this.cdp.send('Page.stopScreencast').catch(() => {});
    const { t0, recording } = this.clock;
    if (recording) this.store(await this.page.screenshot({ type: 'jpeg', quality: 90 }), Math.max(0, (Date.now() - t0) / 1000));
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 4000, maxHeight: 4000 });
  }

  async stop() {
    await this.cdp?.send('Page.stopScreencast').catch(() => {});
    await Promise.all(this.writes);
    this.frames.sort((a, b) => a.t - b.t);
  }

  /** Copia o quadro que estava na tela no instante `t`. */
  /** Copies the frame that was on screen at instant `t`. */
  async frameAt(t, dest) {
    const f = this.frames.findLast((x) => x.t <= t) ?? this.frames[0];
    if (!f) return false;
    await copyFile(path.join(this.dir, f.file), dest);
    return true;
  }

  /** Lista de concat do FFmpeg, com a duração de cada quadro no relógio do vídeo. */
  /** FFmpeg concat list, with each frame duration on the video clock. */
  async concatList(end, toVideo) {
    const l = this.frames;
    const lines = l.flatMap((f, i) => [`file '${f.file}'`, `duration ${Math.max(0.001, toVideo(l[i + 1]?.t ?? end) - toVideo(f.t)).toFixed(3)}`]);
    const file = path.join(this.dir, `${this.prefix}.txt`);
    await writeFile(file, [...lines, `file '${l.at(-1).file}'`].join('\n'));
    return file;
  }
}

/** Aproxima a imagem nos destaques com zoom e volta; tempos no relógio do vídeo. */
/** Zooms into highlights and back; times on the video clock. */
function zoomFilter(zooms, fps, w, h) {
  if (!zooms.length) return '';
  const force = (z) => `clip((in_time-${z.a.toFixed(2)})/0.5,0,1)*clip((${z.b.toFixed(2)}-in_time)/0.5,0,1)`;
  const active = (z, v) => `between(in_time,${z.a.toFixed(2)},${z.b.toFixed(2)})*${v.toFixed(4)}`;
  const axis = (d, k) => `max(0,min(i${d}-i${d}/zoom,(${zooms.map((z) => active(z, z[k])).join('+')})*i${d}-i${d}/zoom/2))`;
  return `,zoompan=z='1+${zooms.map((z) => `${(z.z - 1).toFixed(3)}*${force(z)}`).join('+')}':x='${axis('w', 'cx')}':y='${axis('h', 'cy')}':d=1:fps=${fps}:s=${w}x${h}`;
}

/**
 * Junta app + painel em um MP4 H.264 com capítulos; `quality`: standard (CRF 25) ou high (CRF 20).
 * Stacks app + panel into an H.264 MP4 with chapters; `quality`: standard (CRF 25) or high (CRF 20).
 */
export async function buildVideo({ app, panel, out, duration, zooms, chapters, frame, dir, quality = 'standard' }) {
  const { width, appHeight, panelHeight, fps } = frame;
  const esc = (s) => s.replace(/[=;#\\\n]/g, (c) => (c === '\n' ? ' ' : `\\${c}`));
  const meta = path.join(dir, 'chapters.txt');
  await writeFile(meta, [';FFMETADATA1', ...chapters.flatMap((c, i) => ['[CHAPTER]', 'TIMEBASE=1/1000', `START=${Math.round(c.t * 1000)}`,
    `END=${Math.round((chapters[i + 1]?.t ?? duration) * 1000)}`, `title=${esc(c.title)}`])].join('\n'));
  await ffmpeg(['-f', 'concat', '-i', app, '-f', 'concat', '-i', panel, '-i', meta, '-filter_complex',
    `[0:v]fps=${fps},scale=${width}:${appHeight}:force_original_aspect_ratio=decrease,pad=${width}:${appHeight}:(ow-iw)/2:0:0x0f172a,setsar=1${zoomFilter(zooms, fps, width, appHeight)},format=yuv420p[a];`
    + `[1:v]fps=${fps},scale=${width}:${panelHeight},setsar=1,format=yuv420p[b];[a][b]vstack[v]`,
    '-map', '[v]', '-map_metadata', 2, '-t', duration.toFixed(2), '-c:v', 'libx264', '-preset', 'medium', '-tune', 'stillimage',
    '-crf', quality === 'high' ? 20 : 25, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
}

/** Folha de contato 3x2 para conferir o vídeo sem assisti-lo. */
/** 3x2 contact sheet to check the video without watching it. */
export const contactSheet = (mp4, duration, out) => ffmpeg(['-i', mp4, '-vf', `fps=${(6 / Math.max(duration, 1)).toFixed(4)},scale=640:-2,tile=3x2:padding=6:color=0x0f172a`, '-frames:v', 1, out]);

/** GIF curto do momento-chave, reduzindo até caber em 2 MB. */
/** Short GIF of the key moment, shrinking until it fits in 2 MB. */
export async function keyMomentGif(mp4, at, out, statFn) {
  for (const [w, fps] of [[960, 8], [720, 6], [480, 5]]) {
    await ffmpeg(['-ss', Math.max(0, at - 1).toFixed(2), '-t', 5, '-i', mp4, '-vf', `fps=${fps},scale=${w}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none`, out]);
    if ((await statFn(out)).size < 2 * 1048576) return true;
  }
  return true;
}
