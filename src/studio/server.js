// Estúdio: página local para acompanhar gravações ao vivo e rever evidências de todos os projetos.
// Studio: local page to follow live recordings and review evidence from every project.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { readFile, readdir, rm, stat } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME, outputDir, projectRoot, projectsDir, readGlobal } from '../config.js';
import { addNote, read as readKnowledge, removeNote } from '../knowledge.js';
import { appHeightOf, exportVideo, pairOf } from '../export.js';
import { openExternal } from '../runtime.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const BIN = path.resolve(HERE, '../../bin/evrec.js');
const STATE = path.join(HOME, 'studio.json');
const IDLE_MS = 4 * 3600e3;

const readState = () => { try { return JSON.parse(readFileSync(STATE, 'utf8')); } catch { return null; } };
const ping = (port) => fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1500)})
  .then((r) => r.json()).then((x) => (x.studio === 'evrec' ? x : null)).catch(() => null);
const free = (port) => new Promise((resolve) => {
  const s = net.createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true)));
  s.listen(port, '127.0.0.1');
});

/**
 * Sobe (ou reaproveita) o estúdio em segundo plano; `stop` desliga; `open` abre no navegador.
 * Starts (or reuses) the studio in the background; `stop` shuts it down; `open` opens it in the browser.
 * @param {{ open?: boolean, port?: number|string, stop?: boolean, root?: string }} [opts]
 */
export async function studio({ open = false, port, stop = false, root = projectRoot() } = {}) {
  const state = readState();
  const live = state && (await ping(state.port)) ? state : null;
  if (stop) {
    if (live) await fetch(`http://127.0.0.1:${live.port}/api/stop`, { method: 'POST', headers: { 'x-evrec-key': live.key } }).catch(() => {});
    return { ok: true, stopped: !!live };
  }
  if (live) {
    const url = `http://localhost:${live.port}`;
    if (open) openExternal(url);
    return { ok: true, url, port: live.port, started: false, dir: live.dir };
  }
  const wanted = Number(port ?? process.env.EVREC_STUDIO_PORT ?? readGlobal().studioPort ?? 4777);
  let chosen = null;
  for (let p = wanted; p <= wanted + 20; p++) if (await free(p)) { chosen = p; break; }
  if (!chosen) throw new Error(`no free port between ${wanted} and ${wanted + 20}; pass --port`);
  spawn(process.execPath, [SELF, '--serve', '--port', String(chosen), '--root', root], { detached: true, stdio: 'ignore', windowsHide: true, cwd: root }).unref();
  let up = null;
  for (let i = 0; i < 50 && !up; i++) { await new Promise((r) => setTimeout(r, 150)); up = await ping(chosen); }
  if (!up) throw new Error(`the studio did not start on port ${chosen}`);
  const url = `http://localhost:${chosen}`;
  if (open) openExternal(url);
  return { ok: true, url, port: chosen, started: true, dir: readState()?.dir, ...(chosen !== wanted && { note: `port ${wanted} busy, using ${chosen}` }) };
}

// ---------- normalização de resultados (novo e legado) / result normalization (new and legacy) ----------
const STATUS = { ok: 'passed', reprovado: 'failed', incompleto: 'incomplete', passed: 'passed', failed: 'failed', incomplete: 'incomplete' };

/** Converte o resultado da skill antiga (chaves em pt) para o formato novo. */
/** Converts the old skill result (pt keys) to the new shape. */
function fromLegacy(r) {
  if (!r || r.schema) return r;
  const v = r.video && { file: r.video.arquivo ?? 'evidencia.mp4', mb: r.video.mb, duration: r.video.duracao, resolution: r.video.resolucao, fps: r.video.fps };
  const o = r.origem ?? {};
  return {
    schema: 'legacy', kind: r.tipo === 'varredura' ? 'scan' : 'flow', status: STATUS[r.status] ?? r.status, title: r.titulo, label: { antes: 'before', depois: 'after' }[r.rotulo] ?? r.rotulo,
    viewport: r.tela, user: r.usuario, baseURL: r.base, version: r.versao && { short: r.versao.curto }, date: r.data, failure: r.falha && { step: r.falha.passo, reason: r.falha.motivo },
    video: v, gif: r.gif, contactSheet: v ? 'resumo.png' : null,
    prints: (r.prints ?? []).map((p) => (typeof p === 'string' ? { file: p, label: p } : { file: p.arquivo, label: p.rotulo, t: p.t })),
    steps: (r.passos ?? []).map((p) => ({ n: p.n, title: p.titulo, t: p.t, ok: p.ok })),
    notes: (r.anotacoes ?? []).map((a) => ({ kind: a.tipo, text: a.texto, tone: a.tom, t: a.t })),
    checks: (r.verificacoes ?? []).map((c) => ({ description: c.descricao, ok: c.ok, reason: c.motivo, t: c.t })),
    problems: (r.problemas ?? []).map((p) => ({ text: p.descricao, t: p.t })),
    findings: (r.achados ?? []).map((a) => ({ type: a.tipo, severity: a.gravidade === 'erro' ? 'error' : 'warning', text: a.texto, t: a.t, step: a.passo, image: a.print })),
    users: r.usuarios, routes: r.rotas,
    cells: r.celulas?.map((c) => ({ user: c.usuario, route: c.rota, status: { problema: 'problem', negada: 'denied', vazia: 'empty', redirecionado: 'redirect', falhou: 'error' }[c.status] ?? c.status, findings: c.achados, image: c.print, to: c.para })),
    origin: { project: o.projeto, flow: o.roteiro, name: o.nome, mode: { prints: 'screenshots', ambos: 'both' }[o.modo] ?? o.modo, network: o.rede, viewport: o.tela, gif: o.gif, app: o.app, baseURL: o.base },
  };
}
const legacyRequests = (l) => (l ?? []).map((r) => (r.metodo ? { ...r, method: r.metodo, failure: r.falha, size: r.tamanho, response: r.resposta, open: r.aberto,
  messages: (r.mensagens ?? []).map((m) => ({ t: m.t, direction: m.sentido === '↑' ? 'out' : 'in', event: m.evento, data: m.dado })) } : r));
function legacyComparison(c) {
  if (!c || c.schema) return c;
  return { before: c.antes, statusBefore: STATUS[c.statusAntes], statusAfter: STATUS[c.statusDepois], video: c.video === 'comparativo.mp4' ? 'comparativo.mp4' : c.video,
    steps: (c.passos ?? []).map((p) => ({ n: p.n, step: p.passo, changedPct: p.pct, onlyAfter: p.novo })), legacy: true };
}

// ---------- servidor / server ----------
function serve(port, root) {
  const key = randomBytes(16).toString('hex'); // exigida em toda ação: outro site não a conhece / required on every action
  const base = projectsDir(root) ?? outputDir(root);
  const grouped = !!projectsDir(root);
  let last = Date.now(), exporting = false;
  setInterval(() => { if (Date.now() - last > IDLE_MS) process.exit(); }, 60e3).unref();

  const dirs = (d) => readdir(d, { withFileTypes: true }).then((l) => l.filter((x) => x.isDirectory() && !x.name.startsWith('.')).map((x) => x.name)).catch(() => []);
  const json = (f) => readFile(f, 'utf8').then(JSON.parse).catch(() => null);
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

  /** projeto/flow/data -> pasta; só o que foi listado pode ser servido. / project/flow/stamp -> dir; only listed dirs are served. */
  async function list() {
    const out = [];
    for (const project of grouped ? await dirs(base) : [path.basename(root)]) {
      const p = grouped ? path.join(base, project) : base;
      for (const name of await dirs(p)) for (const stamp of await dirs(path.join(p, name))) {
        if (!/^\d{8}-\d{6}/.test(stamp)) continue;
        const dir = path.join(p, name, stamp);
        const [res, prog] = await Promise.all([
          json(path.join(dir, 'result.json')).then((x) => x ?? json(path.join(dir, 'resultado.json')).then(fromLegacy)),
          json(path.join(dir, 'progress.json')).then((x) => x ?? json(path.join(dir, 'andamento.json')).then((a) => a && { pid: a.pid, title: a.titulo, label: a.rotulo, phase: a.fase, text: a.texto, start: a.inicio, step: a.passo, findings: a.achados })),
        ]);
        const live = !res && prog && alive(prog.pid) ? prog : null;
        out.push({
          id: `${project}/${name}/${stamp}`, project, name, stamp, dir, kind: res?.kind ?? (name === 'scan' || name === 'varredura' ? 'scan' : 'flow'),
          title: res?.title ?? prog?.title ?? name, label: res?.label ?? prog?.label ?? null,
          status: live ? 'live' : res?.status ?? 'interrupted', live, hasResult: !!res, rerecordable: !!res?.origin?.flow,
          findings: res?.findings?.length ?? res?.cells?.filter((c) => c.findings?.length).length ?? 0,
          thumb: res?.contactSheet ?? res?.findings?.find((f) => f.image)?.image ?? res?.prints?.[0]?.file ?? res?.cells?.find((c) => c.image)?.image ?? null,
          duration: res?.video?.duration ?? null, projectRoot: res?.origin?.project ?? null,
        });
      }
    }
    return out.sort((a, b) => b.stamp.localeCompare(a.stamp));
  }

  const TYPES = { '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.json': 'application/json', '.md': 'text/plain; charset=utf-8' };
  async function file(req, res, f, download = false) {
    const { size } = await stat(f);
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? ''); // sem isto o vídeo não avança / without it the video cannot seek
    const start = m ? +m[1] : 0, end = m?.[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (start > end) return res.writeHead(416).end();
    res.writeHead(m ? 206 : 200, { 'content-type': TYPES[path.extname(f).toLowerCase()], 'content-length': end - start + 1, 'accept-ranges': 'bytes', 'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff', ...(m && { 'content-range': `bytes ${start}-${end}/${size}` }),
      ...(download && { 'content-disposition': `attachment; filename="${path.basename(f).replace(/[^\w.-]/g, '_')}"` }) });
    createReadStream(f, { start, end }).on('error', () => res.destroy()).pipe(res);
  }
  async function body(req, max = 5000) {
    let s = '';
    for await (const part of req) if ((s += part).length > max) throw Object.assign(new Error('body too large'), { code: 413 });
    return s ? JSON.parse(s) : {};
  }
  /** Raízes de projeto conhecidas (para o conhecimento): a atual e as de origem das gravações. */
  /** Known project roots (for knowledge): the current one and the recordings' origins. */
  const projectRoots = (items) => [...new Set([root, ...items.map((x) => x.projectRoot).filter((p) => p && existsSync(p))].map((p) => path.resolve(p)))];

  const server = http.createServer(async (req, res) => {
    const send = (x, c = 200) => res.writeHead(c, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(x));
    try {
      if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return send({ error: 'host' }, 403); // DNS rebinding
      last = Date.now();
      const u = new URL(req.url, `http://localhost:${port}`), id = u.searchParams.get('id');
      if (u.pathname === '/') {
        const html = (await readFile(path.join(HERE, 'index.html'), 'utf8')).replace('__EVREC_KEY__', key);
        return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' }).end(html);
      }
      if (u.pathname === '/api/ping') return send({ studio: 'evrec', dir: base });
      if (req.method === 'POST' && req.headers['x-evrec-key'] !== key) return send({ error: 'key' }, 403);
      if (u.pathname === '/api/stop' && req.method === 'POST') { send({ ok: true }); return setTimeout(() => { rmSync(STATE, { force: true }); process.exit(); }, 100); }
      const items = await list();
      if (u.pathname === '/api/list') return send(items.map(({ dir, projectRoot: pr, ...x }) => x));
      if (u.pathname === '/api/knowledge') {
        const roots = projectRoots(items);
        if (req.method === 'GET') return send(roots.map((r) => ({ root: r.replaceAll('\\', '/'), project: path.basename(r), ...readKnowledge(r) })));
        const b = await body(req);
        const r = roots.find((x) => x.replaceAll('\\', '/') === b.root);
        if (!r) return send({ error: 'unknown project' }, 404);
        try { return send(b.remove ? { ok: removeNote(r, b.id) } : addNote(r, b.text, { route: b.route, id: b.id })); } catch (e) { return send({ error: e.message }, 400); }
      }
      const item = items.find((x) => x.id === id);
      if (req.method === 'POST') {
        if (!item) return send({ error: 'recording not found' }, 404);
        if (u.pathname === '/api/reveal') { openExternal(item.dir); return send({ ok: true }); }
        if (u.pathname === '/api/delete') {
          if (item.live) return send({ error: 'still recording' }, 409);
          await rm(item.dir, { recursive: true, force: true });
          return send({ ok: true });
        }
        if (u.pathname === '/api/export') {
          if (exporting) return send({ error: 'busy' }, 409); // uma por vez, para não pesar na máquina / one at a time, to spare the machine
          const b = await body(req);
          exporting = true;
          try {
            const r = await exportVideo(item.dir, { speed: Number(b.speed ?? 1), strip: !!b.strip, cutWaits: !!b.cutWaits, joined: !!b.joined, root });
            const owner = items.find((x) => path.resolve(x.dir) === path.resolve(r.dir)) ?? item;
            return send({ id: owner.id, file: `exports/${r.name}`, name: r.name, mb: r.mb });
          } finally { exporting = false; last = Date.now(); }
        }
        if (u.pathname === '/api/rerecord') {
          const r = (await json(path.join(item.dir, 'result.json'))) ?? fromLegacy(await json(path.join(item.dir, 'resultado.json')));
          const o = r?.origin;
          if (!o?.project || !existsSync(o.project)) return send({ error: 'the source project is no longer here' }, 409);
          const flow = o.flow && existsSync(o.flow) ? o.flow : [path.join(item.dir, 'flow.mjs'), path.join(item.dir, 'roteiro.mjs')].find(existsSync);
          if (!flow) return send({ error: 'flow file not found' }, 409);
          const args = [BIN, 'record', flow, '--name', o.name ?? item.name, '--mode', o.mode ?? 'video', ...(o.network ? ['--network'] : []), ...(o.gif ? ['--gif'] : []),
            ...(o.viewport && o.viewport !== 'desktop' ? ['--viewport', o.viewport] : []), ...(item.label ? ['--label', item.label] : []),
            ...(o.app ? ['--app', o.app] : []), ...(o.baseURL ? ['--base', o.baseURL] : [])];
          spawn(process.execPath, args, { cwd: o.project, stdio: 'ignore', windowsHide: true, detached: true }).unref();
          return send({ ok: true });
        }
        return send({ error: 'action' }, 404);
      }
      if (!item) return send({ error: 'recording not found' }, 404);
      if (u.pathname === '/api/detail') {
        const [r, legacy, reqs, legacyReqs, md, legacyMd, cmp, legacyCmp] = await Promise.all([
          json(path.join(item.dir, 'result.json')), json(path.join(item.dir, 'resultado.json')),
          json(path.join(item.dir, 'network.json')), json(path.join(item.dir, 'rede.json')),
          readFile(path.join(item.dir, 'evidence.md'), 'utf8').catch(() => null), readFile(path.join(item.dir, 'evidencia.md'), 'utf8').catch(() => ''),
          json(path.join(item.dir, 'comparison.json')), json(path.join(item.dir, 'comparacao.json'))]);
        const comparison = cmp ?? legacyComparison(legacyCmp);
        let beforeId = null;
        if (comparison?.before) beforeId = items.find((x) => path.resolve(x.dir) === path.resolve(comparison.before))?.id ?? null;
        return send({ ...(r ?? fromLegacy(legacy)), requests: reqs ?? legacyRequests(legacyReqs), md: md ?? legacyMd, comparison, beforeId, hasPair: !!(await pairOf(item.dir)),
          appHeight: appHeightOf(r, legacy, Number((r?.video?.resolution ?? legacy?.video?.resolucao)?.split('x')[1])) });
      }
      if (u.pathname === '/api/frame') {
        const q = path.join(item.dir, '.frames'), q2 = path.join(item.dir, '.quadros');
        const pick = async (d) => (await readdir(d).catch(() => [])).filter((n) => /^app-\d+\.jpg$/.test(n)).sort().map((n) => path.join(d, n));
        const names = [...(await pick(q)), ...(await pick(q2))];
        const f = names.at(-2) ?? names.at(-1); // o último pode estar sendo escrito / the last one may still be written
        return f ? await file(req, res, f) : send({ error: 'no frame' }, 404);
      }
      if (u.pathname === '/api/file') {
        const f = path.resolve(item.dir, u.searchParams.get('f') ?? '');
        if (!f.startsWith(path.resolve(item.dir) + path.sep) || !TYPES[path.extname(f).toLowerCase()] || !existsSync(f)) return send({ error: 'file' }, 404);
        return await file(req, res, f, u.searchParams.has('download'));
      }
      send({ error: 'route' }, 404);
    } catch (e) { res.headersSent ? res.destroy() : send({ error: e.message }, e.code === 413 ? 413 : 500); }
  });
  server.on('error', () => process.exit(1));
  server.listen(port, '127.0.0.1', () => {
    mkdirSync(HOME, { recursive: true });
    writeFileSync(STATE, JSON.stringify({ port, pid: process.pid, key, dir: base }), { mode: 0o600 });
  });
}

if (process.argv[2] === '--serve' && path.resolve(process.argv[1]) === SELF) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? undefined : process.argv[i + 1]; };
  serve(Number(arg('--port') ?? 4777), arg('--root') ?? projectRoot());
}
