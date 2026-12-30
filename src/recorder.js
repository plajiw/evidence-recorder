// Executa um flow em navegador headless e gera a evidência (vídeo, prints, rede, achados, relatório).
// Runs a flow in a headless browser and builds the evidence (video, screenshots, network, findings, report).
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { access, contextOptions, saveSession } from './auth.js';
import { buildVideo, Camera, contactSheet, keyMomentGif, SCALE } from './camera.js';
import { loadConfig, localIso, outputDir, projectRoot, slug, stamp } from './config.js';
import { Detectors } from './detectors.js';
import { locale, setLocale, t } from './i18n.js';
import { rememberFlow } from './knowledge.js';
import { hidePersonal, mask, PERSONAL } from './mask.js';
import { Network } from './network.js';
import { blurLayer, overlay } from './overlay.js';
import { markdown, summary } from './report.js';
import { ffmpeg, networkQuiet, openBrowser, testedVersion } from './runtime.js';
import { inspectPage, selectorsFor, summarizeScreen } from './screen.js';
import { canvasFor, parseTheme, parseViewport, PRESETS } from './viewport.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** Tela de abertura escura com título e metadados. / Dark opening slate with title and metadata. */
const slate = (title, meta) => `<!doctype html><html><body style="margin:0;height:100vh;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:14px;background:#0f172a;color:#f8fafc;font-family:Inter,'Segoe UI',system-ui,sans-serif"><div style="font-size:34px;font-weight:600;max-width:80%;text-align:center">${esc(title)}</div><div style="font:14px Consolas,ui-monospace,monospace;color:#94a3b8">${esc(meta)}</div></body></html>`;
export const VIEWPORTS = PRESETS;
const LABELS = { antes: 'before', depois: 'after' };
const FLOW_ALIASES = { titulo: 'title', executar: 'run', preparar: 'setup', limpar: 'cleanup', modo: 'mode', rede: 'network', tela: 'viewport', borrar: 'blur', sentinelas: 'detectors', base: 'baseURL' };

/** Lê o flow; aceita nomes em pt-BR da versão anterior. */
/** Reads the flow; accepts pt-BR names from the previous version. */
export async function loadFlow(file) {
  const raw = (await import(`${pathToFileURL(file).href}?t=${Date.now()}`)).default;
  if (!raw || typeof raw !== 'object') throw new Error(`${file}: export default { title, run } is missing`);
  const flow = Object.fromEntries(Object.entries(raw).map(([k, v]) => [FLOW_ALIASES[k] ?? k, v]));
  if (flow.mode === 'prints' || flow.mode === 'ambos') flow.mode = flow.mode === 'prints' ? 'screenshots' : 'both';
  if (flow.viewport === 'celular') flow.viewport = 'mobile';
  if (typeof flow.run !== 'function') throw new Error(`${file}: run(api) is missing`);
  return { title: path.basename(file), ...flow };
}

/**
 * Grava um flow. Opções: mode (video|screenshots|both), network, label (before|after), viewport, gif, dryRun,
 * app, baseURL, browser, quality (standard|high), lang, name, onProgress.
 * Records a flow. Options: mode (video|screenshots|both), network, label (before|after), viewport, gif, dryRun,
 * app, baseURL, browser, quality (standard|high), lang, name, onProgress.
 * @returns {Promise<{ result: object, text: string }>}
 */
export async function record(flowFile, opts = {}) {
  const file = path.resolve(flowFile);
  const evrecAt = file.lastIndexOf(`${path.sep}.evrec${path.sep}`); // flow em <projeto>/.evrec/flows: o dono do .evrec é a raiz / owner of .evrec is the root
  const root = opts.root ?? (evrecAt > 0 ? file.slice(0, evrecAt) : projectRoot(process.cwd()));
  const flow = await loadFlow(file);
  const config = await loadConfig({ root, app: opts.app ?? flow.app });
  if (opts.lang) setLocale(opts.lang);
  const dryRun = !!opts.dryRun;
  const plain = !!opts.plain; // sem textos desenhados; as afirmações seguem conferidas / no drawn texts; claims are still verified
  const mode = opts.mode ?? flow.mode ?? 'video';
  if (!['video', 'screenshots', 'both'].includes(mode)) throw new Error('mode: video, screenshots or both');
  const withVideo = mode !== 'screenshots' && !dryRun, withShots = mode !== 'video' && !dryRun;
  const withNet = opts.network ?? !!flow.network;
  const base = opts.baseURL ?? flow.baseURL ?? config.baseURL;
  if (!base) throw new Error(t('config.noBase'));
  const label = opts.label ? LABELS[opts.label] ?? opts.label : null;
  const vp = parseViewport(opts.viewport ?? flow.viewport ?? 'desktop');
  const viewport = vp.name;
  const theme = parseTheme(opts.theme ?? flow.theme ?? config.theme);
  const appLocale = opts.appLocale ?? flow.appLocale ?? null; // idioma da aplicação gravada / language of the recorded app
  const paceName = opts.pace ?? flow.pace ?? config.pace ?? 'normal';
  const paceFactor = { fast: 0.35, normal: 1, slow: 1.6 }[paceName];
  if (!paceFactor) throw new Error('pace: fast, normal or slow');
  let APP_W = vp.width, APP_H = vp.height, currentVp = vp;
  const WIDTH = 1280, PANEL = withNet ? 400 : 66, FPS = 15;
  const even = (n) => Math.round(n / 2) * 2; // H.264 exige dimensões pares / H.264 needs even sizes
  const canvas = canvasFor(vp, SCALE);
  const frame = { width: canvas.width, appHeight: canvas.appHeight, panelHeight: even(PANEL * SCALE), fps: FPS };
  const blur = [...(config.blur ?? []), ...(flow.blur ?? [])];
  const hide = hidePersonal(blur);
  const user = flow.login === false ? null : typeof flow.login === 'string' ? flow.login : flow.login?.email ? 'flow account' : config.defaultUser ?? null;
  const version = await testedVersion(config, base);

  const name = opts.name ?? path.basename(file).replace(/(\.flow|\.roteiro)?\.m?js$/, '');
  const out = outputDir(root);
  const dir = dryRun ? path.join(out, '.dry-run', name) : path.join(out, name, [stamp(), viewport !== 'desktop' && viewport, theme, appLocale, label].filter(Boolean).join('-'));
  const frames = path.join(dir, '.frames');
  if (dryRun) await rm(dir, { recursive: true, force: true });
  await mkdir(frames, { recursive: true });
  if (withShots) await mkdir(path.join(dir, 'screenshots', ...(label ? ['clean'] : [])), { recursive: true });

  // ---------- estado / state ----------
  const steps = [], notes = [], checks = [], problems = [], consoleErrors = [], prints = [], speedups = [], zooms = [], warnings = [];
  const clock = { t0: Date.now(), recording: false };
  const conditions = new Set(), routes = new Set();
  let failure = null, elements = null, condition = null, captionNow = null, detectors = null;
  const now = () => (Date.now() - clock.t0) / 1000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pace = (ms) => (dryRun ? undefined : sleep(ms * paceFactor)); // pausas só para quem assiste / pauses only for viewers

  const progressFile = path.join(dir, 'progress.json');
  const progress = (phase, text) => {
    opts.onProgress?.({ phase, text, step: steps.length, findings: detectors?.findings.length ?? 0 });
    return writeFile(progressFile, JSON.stringify({ pid: process.pid, title: flow.title, label, phase, text, start: clock.t0, step: steps.length,
      findings: detectors?.findings.length ?? 0 })).catch(() => {});
  };
  await progress('access', t('access.entering'));

  const { browser } = await openBrowser({ browser: opts.browser ?? config.browser, scale: SCALE });
  const context = await browser.newContext({ ...contextOptions(config, base, flow.login, { locale: locale() === 'pt-BR' ? 'pt-BR' : 'en-US' }),
    viewport: { width: APP_W, height: APP_H }, deviceScaleFactor: SCALE, ...(vp.mobile && { isMobile: true, hasTouch: true }),
    ...(theme && { colorScheme: theme }), ...(appLocale && { locale: appLocale, extraHTTPHeaders: { 'Accept-Language': appLocale } }) });
  const page = await context.newPage();
  const panel = await (await browser.newContext({ viewport: { width: WIDTH, height: PANEL }, deviceScaleFactor: SCALE })).newPage();
  await panel.goto(pathToFileURL(path.join(HERE, 'panel.html')).href);
  await panel.evaluate((l) => window.labels(l), locale() === 'pt-BR'
    ? { finding: 'achado', findings: 'achados', console: 'Console', empty: 'Nenhuma chamada de API ainda' }
    : { finding: 'finding', findings: 'findings', console: 'Console', empty: 'No API calls yet' });

  // ---------- faixa, camada e painel / strip, overlay and panel ----------
  const total = (String(flow.run).match(/\b(step|passo)\(/g) ?? []).length; // indicativo: laços não contam / loops do not count
  const started = localIso().slice(0, 16).replace('T', ' ');
  const metaText = () => [label?.toUpperCase(), currentVp.name !== 'desktop' && `${currentVp.name} ${currentVp.width}x${currentVp.height}`, theme, appLocale, version.short, user, started].filter(Boolean).join(' · ');
  let stripNow = { text: flow.title };
  const showStrip = (s) => {
    stripNow = s;
    if (clock.recording) progress('recording', s.text);
    let url = '';
    try { url = hide(mask(decodeURI(page.url()))); } catch { /* página fechando / page closing */ }
    return panel.evaluate((x) => window.strip(x), { meta: metaText(), url: url.startsWith('http') ? url : '', findings: detectors?.findings.length,
      progress: total ? Math.min(1, steps.length / total) : 0, ...(condition && { badge: condition }), ...s }).catch(() => {});
  };
  const layer = (fn, ...args) => page.evaluate(([f, a]) => window.__evrec?.[f](...a), [fn, args]);
  let scheduled = null;
  const drawNet = async () => { scheduled = null; await panel.evaluate(([l, n, c]) => window.net(l, n, c), [net.list(), net.highlighted()?.n, consoleErrors.at(-1)?.text]).catch(() => {}); };
  const redraw = () => { if (withNet && clock.recording) scheduled ??= setTimeout(drawNet, 80); };
  const net = new Network({ filter: flow.network?.filter, ignore: config.ignoreNetwork, onChange: redraw, hide, onDone: (r) => detectors?.request(r) });
  const detectorConfig = { ...config.detectors, ...config.sentinels, ...(typeof flow.detectors === 'object' ? flow.detectors : {}) };
  if (config.detectors !== false && config.sentinels !== false && flow.detectors !== false) {
    detectorConfig.ignore = [...(config.detectors?.ignore ?? config.sentinels?.ignore ?? []), ...(flow.detectors?.ignore ?? [])];
    detectors = new Detectors(page, { config: detectorConfig, now, step: () => steps.at(-1)?.title ?? null, onFind: () => showStrip(stripNow) });
  }

  async function shot(labelText, { target, ...rest } = {}) {
    await drawNet();
    const fileName = `${String(prints.length + 1).padStart(2, '0')}-${slug(labelText)}.png`;
    const dest = path.join(dir, 'screenshots', fileName);
    if (target || rest.fullPage) await (target ?? page).screenshot({ path: dest, ...rest });
    else {
      const [a, b] = [path.join(frames, 'a.png'), path.join(frames, 'b.png')];
      await Promise.all([page.screenshot({ path: a }), panel.screenshot({ path: b })]);
      await ffmpeg(['-i', a, '-i', b, '-filter_complex', `[0]scale=w='min(iw,${frame.width})':h=-2,pad=${frame.width}:ih:(ow-iw)/2:0:0x0f172a[a];[a][1]vstack`, '-frames:v', 1, dest]);
    }
    prints.push({ file: `screenshots/${fileName}`, label: labelText, t: now() });
  }

  // ---------- API do flow / flow API ----------
  const api = {
    page, context, baseURL: base, label, dryRun, viewport, theme,
    /** Passo com título na faixa; com prints, fotografa o fim. / Step titled on the strip; with screenshots, captures the end. */
    async step(title, fn, { pause = 1000 } = {}) {
      const s = { n: steps.length + 1, title, t: now(), ok: false };
      steps.push(s);
      await showStrip({ n: s.n <= total ? `${s.n}/${total}` : `${s.n}`, text: title });
      await pace(350);
      await fn?.();
      await pace(pause);
      s.ok = true;
      if (withShots) await shot(title);
      if (withShots && label) { // sem camada, para o comparador ver só a aplicação / no overlay, so compare sees only the app
        await layer('hide', true);
        await page.screenshot({ path: path.join(dir, 'screenshots', 'clean', `${String(s.n).padStart(2, '0')}-${slug(title)}.png`) });
        await layer('hide', false);
      }
    },
    async click(target) { await target.hover(); await pace(350); await target.click(); await pace(250); },
    async type(target, text) { await api.click(target); await target.fill(''); await target.pressSequentially(String(text), { delay: dryRun ? 0 : Math.round(45 * paceFactor) }); },
    /** Prova: locator que precisa ficar visível, ou função que devolve true/false. / Proof: locator that must be visible, or fn returning true/false. */
    async check(description, proof) {
      let ok = false, reason = null;
      try { ok = typeof proof === 'function' ? await proof() : await proof.waitFor({ timeout: 5000 }).then(() => true); } catch (e) { reason = mask(e.message.split('\n')[0]); ok = false; }
      if (typeof ok !== 'boolean') throw new Error(t('check.mustReturnBool', { desc: description, what: ok === undefined ? t('check.nothing') : typeof ok }));
      checks.push({ description, ok, reason, t: now() });
      await showStrip({ n: ok ? 'PASS' : 'FAIL', text: description, tone: ok ? 'ok' : 'error' });
      await pace(1500);
      if (withShots) await shot(`${ok ? 'pass' : 'fail'} ${description}`);
      return ok;
    },
    async chapter(text, { detail, ms = 2000 } = {}) {
      notes.push({ kind: 'chapter', text, t: now() });
      if (dryRun || plain) return;
      await layer('chapter', text, detail);
      await sleep(ms);
      await layer('chapter', null);
      await sleep(250);
    },
    async caption(text = null) {
      if (text) notes.push({ kind: 'caption', text, t: now() });
      if (plain) return;
      captionNow = text;
      await layer('caption', text);
    },
    /** `when` confirma na tela o que o texto afirma; `zoom` aproxima no vídeo. / `when` confirms on screen what the text claims; `zoom` zooms the video. */
    async highlight(target, text, { when, tone = 'info', ms = 2800, zoom = false } = {}) {
      if (when && (await when()) !== true) throw new Error(t('highlight.mismatch', { text }));
      await target.scrollIntoViewIfNeeded();
      await pace(150);
      const box = await target.boundingBox();
      if (!box) throw new Error(t('highlight.invisible', { text }));
      const a = now();
      notes.push({ kind: 'highlight', text, tone, t: a });
      if (dryRun || plain) return;
      await layer('caption', null);
      await layer('highlight', box, text, tone);
      await sleep(zoom ? Math.max(ms, 3200) : ms);
      if (zoom && !currentVp.mobile) {
        const z = Math.min(2, Math.max(1.15, 0.62 / Math.max(box.width / APP_W, (box.height + 90) / APP_H)));
        zooms.push({ a, b: now(), cx: Math.min(box.x + box.width / 2, box.x - 16 + APP_W / z / 2) / APP_W, cy: (box.y + box.height / 2 + 30) / APP_H, z });
      }
      if (withShots) await shot(text);
      await layer('clear');
      if (captionNow) await layer('caption', captionNow);
    },
    async problem(text) {
      problems.push({ text, t: now() });
      await showStrip({ n: t('strip.error'), text, tone: 'error' });
      await pace(3000);
      if (withShots) await shot(`problem ${text}`);
    },
    /** Espera longa: depois de `after` s o vídeo corre em `factor`x, sinalizado. / Long wait: after `after` s the video runs at `factor`x, labeled. */
    async speedUp(fn, { after = 3, factor = 3 } = {}) {
      const a = now(), before = stripNow;
      const timer = setTimeout(() => showStrip({ ...before, badge: t('strip.speedUp', { factor }) }), after * 1000);
      try { return await fn(); } finally {
        clearTimeout(timer);
        if (now() - a > after) speedups.push({ a: a + after, b: now(), factor });
        await showStrip(before);
      }
    },
    /** Rede real, só que pior: 'slow', 'offline' ou 'normal'; fica escrito no vídeo. / Real network, only worse; shown on the video. */
    async throttle(kind = 'normal') {
      const c = { normal: [false, 0, -1], slow: [false, 600, 50 * 1024], offline: [true, 0, 0] }[kind];
      if (!c) throw new Error('throttle: normal, slow or offline');
      await net.cdp.send('Network.emulateNetworkConditions', { offline: c[0], latency: c[1], downloadThroughput: c[2], uploadThroughput: c[2] });
      condition = kind === 'normal' ? null : t('strip.condition', { kind });
      if (condition) conditions.add(condition);
      await showStrip(stripNow);
    },
    /**
     * Muda a resolução no meio da gravação. Só o tamanho muda; toque e user agent seguem os do início.
     * Changes the resolution mid-recording. Only the size changes; touch and user agent stay as at the start.
     */
    async resize(v) {
      const next = parseViewport(v);
      await page.setViewportSize({ width: next.width, height: next.height });
      await page.waitForTimeout(150); // deixa o layout assentar / lets the layout settle
      await cameras[0]?.refresh();
      currentVp = next; APP_W = next.width; APP_H = next.height;
      if (detectors) detectors.size = next.name;
      notes.push({ kind: 'resize', text: `${next.name} ${next.width}x${next.height}`, t: now() });
      await showStrip(stripNow);
      await pace(700);
      return next;
    },
    /**
     * Passa pelos tamanhos, confere o layout (rolagem lateral, texto quebrado) e fotografa cada um; volta ao inicial.
     * Goes through sizes, checks the layout (horizontal scroll, broken text) and captures each; returns to the start.
     */
    async responsive(sizes = ['desktop', 'tablet', 'mobile'], fn) {
      const start = currentVp, results = [];
      for (const s of sizes) {
        const target = parseViewport(s);
        // cada tamanho é um passo: título na faixa, print e marcador / each size is a step: strip title, screenshot, marker
        await api.step(`${target.name} (${target.width}x${target.height})`, async () => {
          const v = await api.resize(target);
          await page.waitForTimeout(300);
          const seen = await page.evaluate(inspectPage, selectorsFor(detectorConfig)).catch(() => null);
          if (seen && detectors) detectors.screen(seen, new URL(page.url()).pathname);
          const extra = fn ? await fn(v) : undefined;
          results.push({ size: v.name, width: v.width, height: v.height, overflow: !!seen?.overflow, broken: seen?.broken.length ?? 0, ...(extra !== undefined && { extra }) });
        }, { pause: 600 });
      }
      if (start.name !== currentVp.name) await api.resize(start);
      if (detectors) detectors.size = start.name === vp.name ? null : start.name;
      return results;
    },
    screenshot: (text, o) => (withShots ? shot(text, o) : undefined),
    pause: sleep,
    net: {
      focus: (re) => { net.focus = re; return drawNet(); },
      all: () => net.list(),
      /**
       * Espera uma requisição real que atenda à condição; só vale a do passo atual ou conexão aberta. `{ since: 0 }` olha tudo.
       * Waits for a real request matching the condition; only the current step's or an open connection counts. `{ since: 0 }` looks at all.
       */
      async wait(re, cond = (r) => r.status !== null, { timeout = 15000, since = steps.at(-1)?.t ?? 0 } = {}) {
        for (const end = Date.now() + timeout; Date.now() < end; await sleep(100)) {
          const r = net.list().findLast((x) => (x.t >= since || x.open) && re.test(x.url) && cond(x));
          if (r) return r;
        }
        throw new Error(t('net.timeout', { re: String(re), s: timeout / 1000 }));
      },
    },
  };
  api.shortcuts = Object.fromEntries(Object.entries(config.shortcuts ?? {}).map(([k, fn]) => [k, (...args) => fn(api, ...args)]));
  // compatibilidade com flows da versão anterior / compatibility with previous-version flows
  Object.assign(api, { passo: api.step, clicar: api.click, digitar: api.type, verificar: api.check, capitulo: api.chapter, legenda: api.caption, problema: api.problem,
    foto: api.screenshot, pausa: api.pause, acelerar: api.speedUp, atalhos: api.shortcuts, rotulo: label, ensaio: dryRun,
    destacar: (a, b, o = {}) => api.highlight(a, b, { ...o, when: o.when ?? o.se }), condicoes: (k) => api.throttle({ lenta: 'slow' }[k] ?? k),
    rede: { focar: api.net.focus, itens: api.net.all, esperar: (re, c, o = {}) => api.net.wait(re, c, { timeout: o.limite, since: o.desde, ...o }) } });

  // ---------- execução / run ----------
  const cameras = dryRun ? [] : [new Camera(page, 'app', frames, clock), new Camera(panel, 'panel', frames, clock)];
  try {
    const settle = networkQuiet(page);
    await access(page, flow.login, config, base);
    await saveSession(context, flow.login, config, base);
    page.setDefaultTimeout(dryRun ? 8000 : 15000);
    if (flow.setup) await Promise.resolve().then(() => flow.setup(api));
    // página em branco vira tela de abertura com o título / a blank page becomes an opening slate with the title
    if (page.url() === 'about:blank' && !dryRun) await page.setContent(slate(flow.title, metaText()));
    if (blur.length) {
      const args = { patterns: blur.filter((b) => PERSONAL[b]).map((b) => PERSONAL[b].source), selectors: blur.filter((b) => !PERSONAL[b]) };
      await context.addInitScript(blurLayer, args);
      await page.evaluate(blurLayer, args);
    }
    await page.evaluate(overlay);
    await context.addInitScript(overlay);
    page.on('domcontentloaded', () => { if (captionNow) layer('caption', captionNow).catch(() => {}); }); // sobrevive à navegação / survives navigation
    const onConsole = (rawText, exception) => {
      const text = hide(mask(rawText)).slice(0, 500);
      consoleErrors.push({ t: now(), text });
      detectors?.console(text, exception);
      redraw();
    };
    page.on('pageerror', (e) => onConsole(e.message, true));
    page.on('console', (m) => m.type() === 'error' && onConsole(m.text(), false));
    if (!dryRun) await settle(5000);
    clock.t0 = net.t0 = Date.now();
    await net.attach(await context.newCDPSession(page));
    await showStrip(stripNow);
    await Promise.all(cameras.map((c) => c.start()));
    clock.recording = true;
    clock.t0 = net.t0 = Date.now();
    detectors?.start();
    await pace(900);
    page.on('framenavigated', (f) => f === page.mainFrame() && routes.add(new URL(page.url()).pathname));
    routes.add(new URL(page.url()).pathname);
    await flow.run(api);
    await sleep(dryRun ? 600 : 800);
  } catch (e) {
    const reason = e.message.replace(/\u001b\[\d+m/g, '').split('\n').slice(0, 5).filter((l) => l.trim() && !/^Call log/.test(l)).join('\n');
    const last = steps.at(-1);
    const where = !clock.recording ? 'access/setup' : !last ? 'start' : last.ok ? `after "${last.title}"` : last.title;
    failure = { step: where, reason: hide(mask(reason)) };
    // diagnóstico na hora: evita rodar o inspect de novo / diagnosis on the spot: avoids running inspect again
    elements = await summarizeScreen(page).then((l) => l.map((x) => hide(x))).catch(() => null);
    await page.screenshot({ path: path.join(dir, 'failure.png') }).catch(() => {});
    await writeFile(path.join(dir, 'failure.md'), [`# Stopped at: ${failure.step}`, '', failure.reason, '', `URL: ${mask(page.url())}`, '', '![screen](failure.png)', '',
      '## Elements on screen', '', ...(elements ?? ['(unavailable)']).map((x) => `- \`${x}\``)].join('\n'));
    if (clock.recording) {
      await showStrip({ n: 'FAIL', text: t('strip.stoppedAt', { step: failure.step }), tone: 'error' });
      await pace(1500);
    }
    if (withShots) await shot(`stopped at ${failure.step}`).catch(() => {});
  }

  // ---------- montagem / assembly ----------
  const recorded = clock.recording;
  await net.settle();
  const duration = now();
  detectors?.stop();
  clock.recording = false;
  /** Relógio da gravação -> relógio do vídeo, descontando as esperas aceleradas. / Recording clock -> video clock, minus sped-up waits. */
  const toVideo = (x) => speedups.reduce((s, { a, b, factor }) => s - Math.max(0, Math.min(x, b) - a) * (1 - 1 / factor), x);
  const findings = detectors?.findings ?? [];
  let gif = null;
  try {
    await progress('finalizing', t('access.finalizing'));
    await Promise.all(cameras.map((c) => c.stop()));
    // aceita cleanup síncrono ou async / accepts sync or async cleanup
    if (flow.cleanup) await Promise.resolve().then(() => flow.cleanup(api)).catch((e) => warnings.push(t('warn.cleanupFailed', { msg: String(e?.message ?? e).split('\n')[0] })));
    await saveSession(context, flow.login, config, base);
    if (cameras.length && recorded && findings.length) {
      await mkdir(path.join(dir, 'findings'), { recursive: true });
      for (const [i, f] of findings.slice(0, 12).entries()) {
        const rel = `findings/${String(i + 1).padStart(2, '0')}-${f.type}.jpg`;
        if (await cameras[0].frameAt(f.t + 0.6, path.join(dir, rel))) f.image = rel; // a tela reage logo depois do sinal / the screen reacts right after
      }
    }
    if (withVideo && recorded) {
      const mp4 = path.join(dir, 'video.mp4'), end = toVideo(duration);
      const [appList, panelList] = await Promise.all(cameras.map((c) => c.concatList(duration, toVideo)));
      await buildVideo({ app: appList, panel: panelList, out: mp4, duration: end, frame, dir: frames, quality: opts.quality ?? config.quality,
        zooms: zooms.map((z) => ({ ...z, a: toVideo(z.a), b: toVideo(z.b) })), chapters: steps.map((s) => ({ t: toVideo(s.t), title: s.title })) });
      await contactSheet(mp4, end, path.join(dir, 'contact-sheet.png'));
      if (opts.gif ?? flow.gif) {
        const at = problems[0]?.t ?? notes.find((x) => x.tone === 'error')?.t ?? checks.find((c) => !c.ok)?.t ?? notes.findLast((x) => x.kind === 'highlight')?.t ?? checks.at(-1)?.t ?? 0;
        await keyMomentGif(mp4, toVideo(at), path.join(dir, 'key-moment.gif'), stat);
        gif = 'key-moment.gif';
      }
    }
  } finally {
    await browser.close();
    await rm(frames, { recursive: true, force: true });
  }

  // ---------- saída / output ----------
  const onVideo = (l) => l.map((x) => ({ ...x, t: +toVideo(x.t).toFixed(2) }));
  const requests = onVideo(net.list()).map((r) => ({ ...r, messages: onVideo(r.messages) }));
  const video = withVideo ? await stat(path.join(dir, 'video.mp4')).then((s) => ({ file: 'video.mp4', mb: +(s.size / 1048576).toFixed(2),
    duration: +toVideo(duration).toFixed(1), resolution: `${frame.width}x${frame.appHeight + frame.panelHeight}`, appHeight: frame.appHeight, fps: FPS })).catch(() => null) : null;
  if (video?.mb > 10) warnings.push(t('warn.bigVideo'));
  const result = {
    schema: 'evrec/evidence@1', kind: 'flow',
    status: failure ? 'incomplete' : checks.some((c) => !c.ok) ? 'failed' : 'passed',
    title: flow.title, label, viewport, viewportSize: `${vp.width}x${vp.height}`, theme, appLocale, pace: paceName, user, baseURL: base, version, date: localIso(), lang: locale(),
    conditions: [...conditions].join(', ') || null, failure, dir: dir.replaceAll('\\', '/'), video, gif,
    contactSheet: video ? 'contact-sheet.png' : null,
    prints: onVideo(prints), steps: onVideo(steps), notes: onVideo(notes), checks: onVideo(checks), problems: onVideo(problems), findings: onVideo(findings),
    speedups, requests: requests.length, consoleErrors: consoleErrors.length, warnings,
    origin: { project: root.replaceAll('\\', '/'), flow: file.replaceAll('\\', '/'), name, mode, network: withNet, plain, viewport, theme, appLocale, pace: paceName, gif: !!(opts.gif ?? flow.gif), app: opts.app ?? null, baseURL: opts.baseURL ?? null },
  };
  if (file.startsWith(root + path.sep)) rememberFlow(root, file, { title: flow.title, routes: [...routes], status: result.status });
  if (dryRun && !failure) await rm(dir, { recursive: true, force: true });
  else {
    if (!dryRun) {
      await writeFile(path.join(dir, 'evidence.md'), markdown(result, requests, onVideo(consoleErrors)));
      await writeFile(path.join(dir, 'network.json'), JSON.stringify(requests, null, 2));
      await writeFile(path.join(dir, 'flow.mjs'), await readFile(file));
      await writeFile(path.join(dir, 'result.json'), JSON.stringify(result, null, 2));
    }
    await rm(progressFile, { force: true });
  }
  const shown = dryRun && !failure ? { ...result, dir: '(dry run: nothing saved)' } : result;
  return { result, text: (dryRun ? 'DRY RUN ' : '') + summary(shown, elements) };
}
