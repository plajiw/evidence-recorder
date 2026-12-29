// FFmpeg, navegador (headless próprio, Chrome instalado ou Chrome real via CDP), espera de rede e versão testada.
// FFmpeg, browser (own headless, installed Chrome or real Chrome via CDP), network wait and tested version.
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { git, isGitRepo, isLocal } from './config.js';

const require = createRequire(import.meta.url);

// ---------- ffmpeg ----------
let ffmpegPath = null;
/** FFmpeg: FFMPEG_PATH, depois o embutido (ffmpeg-static), depois o do sistema. */
/** FFmpeg: FFMPEG_PATH, then the bundled one (ffmpeg-static), then the system one. */
export function findFfmpeg() {
  if (ffmpegPath) return ffmpegPath;
  let bundled = null;
  try { bundled = require('ffmpeg-static'); } catch { /* sem o pacote / package missing */ }
  for (const c of [process.env.FFMPEG_PATH, bundled, 'ffmpeg'].filter(Boolean)) {
    try { execFileSync(c, ['-version'], { stdio: 'ignore', windowsHide: true }); return (ffmpegPath = c); } catch { /* próximo / next */ }
  }
  throw new Error('ffmpeg not found: reinstall evidence-recorder (it bundles ffmpeg-static) or set FFMPEG_PATH');
}

export function ffmpeg(args, exe = findFfmpeg()) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, ['-hide_banner', '-v', 'error', '-y', ...args.map(String)], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code ? reject(new Error(`ffmpeg: ${err.trim().slice(-600)}`)) : resolve()));
  });
}

// ---------- navegador / browser ----------
/**
 * Abre o navegador conforme `browser`: 'bundled' (Chromium do Playwright), 'chrome'/'msedge' (instalado),
 * ou uma URL http://host:porta para se conectar a um Chrome real aberto com --remote-debugging-port.
 * Opens the browser per `browser`: 'bundled' (Playwright Chromium), 'chrome'/'msedge' (installed),
 * or an http://host:port URL to attach to a real Chrome started with --remote-debugging-port.
 */
export async function openBrowser({ browser = process.env.EVREC_BROWSER ?? 'auto', scale = 1, headless = true } = {}) {
  if (/^https?:|^ws:/.test(browser)) return { browser: await chromium.connectOverCDP(browser), real: true };
  const args = [`--force-device-scale-factor=${scale}`]; // sem isto o screencast sai em 1x / otherwise screencast is 1x
  const tries = browser === 'auto' ? [undefined, 'chrome', 'msedge'] : [browser === 'bundled' ? undefined : browser];
  let last;
  for (const channel of tries) {
    try { return { browser: await chromium.launch({ headless, args, ...(channel && { channel }) }), real: false }; } catch (e) { last = e; }
  }
  throw new Error(`no browser available (${last?.message.split('\n')[0]}). Run: npx playwright-core install chromium, or install Chrome`);
}

/** Navegador disponível? Usado pelo doctor. */
/** Is a browser available? Used by doctor. */
export async function browserStatus() {
  for (const [name, channel] of [['bundled chromium', undefined], ['chrome', 'chrome'], ['msedge', 'msedge']]) {
    try { const b = await chromium.launch({ ...(channel && { channel }) }); const v = b.version(); await b.close(); return { ok: true, name, version: v }; } catch { /* próximo */ }
  }
  return { ok: false };
}

// ---------- espera / waiting ----------
/** Como `networkidle`, mas streaming aberto (SSE, WebSocket) não conta como pendência. */
/** Like `networkidle`, but open streaming (SSE, WebSocket) does not count as pending. */
export function networkQuiet(page) {
  const open = new Set();
  let last = Date.now();
  const on = (fn) => (r) => { fn(r); last = Date.now(); };
  page.on('request', on((r) => r.resourceType() !== 'eventsource' && open.add(r)));
  page.on('requestfinished', on((r) => open.delete(r)));
  page.on('requestfailed', on((r) => open.delete(r)));
  page.on('response', (r) => { if (/event-stream|ndjson/.test(r.headers()['content-type'] ?? '')) open.delete(r.request()); });
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) for (const r of open) if (r.isNavigationRequest()) open.delete(r); });
  return async (limit) => {
    for (const end = Date.now() + limit; Date.now() < end && (open.size || Date.now() - last < 500);) await page.waitForTimeout(100);
  };
}

// ---------- versão testada / tested version ----------
/** Em localhost, branch e commit da pasta; a versão da API vem de `versionUrl` na config. */
/** On localhost, branch and commit of the folder; API version comes from `versionUrl` in the config. */
export async function testedVersion(config, base) {
  const v = {};
  const root = config.root;
  if (root && isLocal(base) && isGitRepo(root)) {
    v.branch = git(root, 'branch', '--show-current').stdout.trim() || 'detached';
    v.commit = git(root, 'rev-parse', '--short', 'HEAD').stdout.trim();
    v.dirty = !!git(root, 'status', '--porcelain', '--untracked-files=no').stdout.trim();
  }
  if (config.versionUrl) {
    const r = await fetch(new URL(config.versionUrl, base), { signal: AbortSignal.timeout(3000) }).then((x) => x.json()).catch(() => null);
    v.api = [r?.version, r?.commit && r.commit !== 'unknown' && String(r.commit).slice(0, 8)].filter(Boolean).join(' ') || null;
  }
  v.short = [v.commit && `${v.branch}@${v.commit}${v.dirty ? '+' : ''}`, v.api && `API ${v.api}`].filter(Boolean).join(' · ');
  return v;
}

/** Abre um caminho ou URL com o programa padrão do sistema. */
/** Opens a path or URL with the system default program. */
export function openExternal(target) {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [target]] : process.platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}
