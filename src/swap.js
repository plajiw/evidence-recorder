// Troca temporária de arquivos pela versão original do git, com volta garantida. Nunca usa stash, checkout,
// restore, reset, branch, commit nem altera o índice: só lê o git (cat-file, diff --name-only, ls-files).
// Temporary swap of files for their original git version, with guaranteed restore. Never uses stash, checkout,
// restore, reset, branch, commit nor touches the index: it only reads git (cat-file, diff --name-only, ls-files).
//
// Camadas de proteção / Protection layers:
//  1. cópia conferida por SHA-256 antes de tocar em qualquer arquivo / copy verified by SHA-256 before touching anything
//  2. manifesto "swapped" gravado antes da primeira escrita / "swapped" manifest written before the first write
//  3. restauração em finally e nos sinais / restore in finally and on signals (caller)
//  4. vigia em processo separado / watchdog in a separate process
//  5. todo comando evrec restaura pendência ao iniciar / every evrec command restores leftovers on start
//  As cópias nunca são apagadas automaticamente / Backups are never deleted automatically.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME, projectRoot } from './config.js';

export const BACKUPS = path.join(HOME, 'backups');
const SELF = fileURLToPath(import.meta.url);
const HEARTBEAT_MS = 2000, STALE_MS = 60000;
// trocar o arquivo não desfaz o banco / swapping the file does not undo the database
const MIGRATION = /(^|\/)(alembic\/versions|migrations?|db\/migrate|prisma\/migrations|flyway|liquibase|db\/changelog)\//i;

const sha = (b) => createHash('sha256').update(b).digest('hex');
const readOrNull = (f) => { try { return readFileSync(f); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const hashOf = (f) => { const b = readOrNull(f); return b && sha(b); };
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const alive = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** Mesma pasta, independente de maiúsculas no Windows e de links. / Same folder regardless of Windows case and links. */
const sameRoot = (p) => { let r = path.resolve(p); try { r = realpathSync.native(r); } catch { /* sumiu / gone */ } return process.platform === 'win32' ? r.toLowerCase() : r; };
const git = (root, ...args) => spawnSync('git', ['-C', root, ...args], { windowsHide: true, maxBuffer: 1 << 28 });

/** Escreve no próprio arquivo (Vite e volumes do Docker acompanham) e força ir ao disco. */
/** Writes in place (Vite and Docker volumes follow it) and forces it to disk. */
function writeDurable(file, bytes) {
  mkdirSync(path.dirname(file), { recursive: true });
  const fd = openSync(file, 'w');
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
}
const manifestOf = (dir) => JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
function saveManifest(dir, m) {
  writeDurable(path.join(dir, 'manifest.tmp'), JSON.stringify(m, null, 2));
  renameSync(path.join(dir, 'manifest.tmp'), path.join(dir, 'manifest.json')); // atômico / atomic
}

/**
 * Em andamento = processo vivo, criado depois do último boot e com sinal de vida recente (cobre PID reutilizado).
 * In progress = process alive, created after the last boot and with a recent heartbeat (covers PID reuse).
 */
export function inProgress(m) {
  const booted = Date.now() - uptime() * 1000;
  return alive(m.pid) && Date.parse(m.created) > booted && Date.now() - Date.parse(m.heartbeat ?? m.created) < STALE_MS;
}

/** Arquivos que diferem de `ref`, inclusive novos (não ignorados) e apagados. */
/** Files that differ from `ref`, including new (not ignored) and deleted ones. */
export function changedFiles(ref = 'HEAD', root = projectRoot()) {
  const list = (r) => r.stdout.toString().split('\0').filter(Boolean);
  return [...new Set([...list(git(root, 'diff', '--name-only', '--no-renames', '-z', ref, '--')), ...list(git(root, 'ls-files', '--others', '--exclude-standard', '-z'))])];
}

export function pending(root = projectRoot()) {
  const me = sameRoot(root);
  return (existsSync(BACKUPS) ? readdirSync(BACKUPS) : []).map((d) => path.join(BACKUPS, d)).filter((d) => {
    try { const m = manifestOf(d); return m.state === 'swapped' && sameRoot(m.root) === me; } catch { return false; }
  });
}

// ---------- trava por projeto / per-project lock ----------
const lockFile = (root) => path.join(BACKUPS, `${sha(Buffer.from(sameRoot(root))).slice(0, 16)}.lock`);
function acquireLock(root) {
  mkdirSync(BACKUPS, { recursive: true });
  const file = lockFile(root);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, 'wx'); // falha se já existir / fails if it exists
      writeFileSync(fd, JSON.stringify({ pid: process.pid, created: new Date().toISOString(), heartbeat: new Date().toISOString() }));
      closeSync(fd);
      return file;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let owner = null;
      try { owner = JSON.parse(readFileSync(file, 'utf8')); } catch { /* corrompida / corrupted */ }
      const fresh = owner && alive(owner.pid) && Date.now() - statSync(file).mtimeMs < STALE_MS;
      // vale também para o mesmo processo (ex.: duas chamadas no servidor MCP) / also applies to the same process (e.g. two MCP calls)
      if (fresh) throw new Error(`another before-after is running in this project (pid ${owner.pid}); wait for it to finish`);
      rmSync(file, { force: true }); // trava órfã / orphan lock
    }
  }
  throw new Error('could not acquire the project lock');
}
/** Libera a trava de uma troca preparada que não seguiu adiante. / Releases the lock of a prepared swap that did not go on. */
export function release(dir) { try { const m = manifestOf(dir); if (m.state === 'prepared') { saveManifest(dir, { ...m, state: 'abandoned' }); releaseLock(m.root); } } catch { /* nada a liberar / nothing to release */ } }
const releaseLock = (root) => { try { const o = JSON.parse(readFileSync(lockFile(root), 'utf8')); if (o.pid === process.pid) rmSync(lockFile(root), { force: true }); } catch { /* já liberada / released */ } };

/**
 * Confere a lista sem escrever nada: recusa caminhos fora do repo, .git, links, pastas e migrations.
 * Checks the list without writing anything: refuses paths outside the repo, .git, links, folders and migrations.
 */
export function validate(files, { ref = 'HEAD', root = projectRoot() } = {}) {
  if (git(root, 'rev-parse', '--show-toplevel').status !== 0) throw new Error('not a git repository');
  const top = path.resolve(git(root, 'rev-parse', '--show-toplevel').stdout.toString().trim());
  if (pending(top).length) throw new Error('a swap is still pending in this project; run: evrec restore');
  if (git(top, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).status) throw new Error(`version "${ref}" not found in git`);
  const realTop = sameRoot(top);
  const entries = files.map((name, i) => {
    const target = path.resolve(top, name);
    const rel = path.relative(top, target).replaceAll('\\', '/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`outside the repository: ${name}`);
    if (/^\.git(\/|$)/i.test(rel)) throw new Error(`inside .git: ${name}`);
    if (MIGRATION.test(`${rel}`)) throw new Error(`${rel} is a database migration: swapping the file does not undo the database. Record the "before" another way`);
    let st = null;
    try { st = lstatSync(target); } catch { /* não existe agora / does not exist now */ }
    if (st?.isSymbolicLink()) throw new Error(`${rel} is a symbolic link; refusing to swap it`);
    if (st?.isDirectory()) throw new Error(`${rel} is a folder; list files`);
    if (st && !sameRoot(target).startsWith(realTop + (process.platform === 'win32' ? '\\' : path.sep))) throw new Error(`${rel} resolves outside the repository`);
    for (let d = path.dirname(target); sameRoot(d) !== realTop && d !== path.dirname(d); d = path.dirname(d)) {
      try { if (lstatSync(d).isSymbolicLink()) throw new Error(`${rel} is under a symbolic link folder; refusing`); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    const original = git(top, 'cat-file', '--filters', `${ref}:${rel}`); // --filters respeita CRLF e .gitattributes / honors CRLF
    const before = original.status === 0 ? original.stdout : null;
    const now = st ? readFileSync(target) : null;
    if (!now && !before) throw new Error(`${rel} exists neither now nor in ${ref}`);
    return { i, rel, now, before };
  }).filter((e) => !(e.now && e.before && e.now.equals(e.before)));
  if (!entries.length) throw new Error(`none of these files differs from ${ref}`);
  return { top, entries };
}

/**
 * Valida (sem escrever) e então guarda as duas versões, confere por hash e grava o manifesto "prepared".
 * Validates (without writing), then saves both versions, verifies by hash and writes the "prepared" manifest.
 */
export function prepare(files, { ref = 'HEAD', root = projectRoot() } = {}) {
  const { top, entries } = validate(files, { ref, root });
  const lock = acquireLock(top);
  try {
    const dir = path.join(BACKUPS, `${path.basename(top)}-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`);
    for (const e of entries) {
      if (e.now) writeDurable(path.join(dir, 'fixed', String(e.i)), e.now);
      if (e.before) writeDurable(path.join(dir, 'original', String(e.i)), e.before);
    }
    const m = { schema: 'evrec/swap@1', root: top, ref, pid: process.pid, created: new Date().toISOString(), heartbeat: new Date().toISOString(), state: 'prepared',
      files: entries.map((e) => ({ i: e.i, rel: e.rel, fixed: e.now && sha(e.now), original: e.before && sha(e.before) })) };
    for (const f of m.files) for (const side of ['fixed', 'original']) {
      if (f[side] && hashOf(path.join(dir, side, String(f.i))) !== f[side]) throw new Error('backup copy does not match; nothing was changed');
    }
    saveManifest(dir, m);
    return { dir, files: m.files.map((f) => f.rel), lock };
  } catch (e) { releaseLock(top); throw e; }
}

/**
 * Escreve as versões originais. Confere antes que nada mudou desde a cópia; grava "swapped" antes da primeira escrita
 * e sobe o vigia. Arquivo novo some; arquivo apagado reaparece.
 * Writes the original versions. First checks nothing changed since the copy; writes "swapped" before the first write
 * and starts the watchdog. A new file disappears; a deleted file reappears.
 */
export function swap(dir) {
  const m = manifestOf(dir);
  for (const f of m.files) {
    if (hashOf(path.join(m.root, f.rel)) !== f.fixed) throw new Error(`${f.rel} changed after the backup; nothing was changed`);
  }
  saveManifest(dir, { ...m, state: 'swapped', heartbeat: new Date().toISOString() });
  // lançador intermediário que sai na hora: o vigia fica sem pai e sobrevive a "matar a árvore" (agente interrompendo)
  // intermediate launcher that exits at once: the watchdog is orphaned and survives a process-tree kill (agent interrupt)
  spawn(process.execPath, [SELF, '--launch-watch', dir], { detached: true, stdio: 'ignore', windowsHide: true, cwd: HOME }).unref();
  for (let i = 0; i < 60 && !manifestOf(dir).watchdogPid; i++) sleepSync(50);
  if (!manifestOf(dir).watchdogPid) {
    saveManifest(dir, { ...manifestOf(dir), state: 'prepared' }); // nada foi trocado ainda / nothing was swapped yet
    throw new Error('the watchdog did not start; nothing was changed');
  }
  for (const f of m.files) {
    const target = path.join(m.root, f.rel);
    if (f.original) writeDurable(target, readFileSync(path.join(dir, 'original', String(f.i))));
    else rmSync(target, { force: true });
  }
}

/** Mantém o sinal de vida do processo dono da troca. / Keeps the swap owner's heartbeat. */
export function heartbeat(dir) {
  const timer = setInterval(() => {
    try {
      const m = manifestOf(dir);
      if (m.state === 'swapped') saveManifest(dir, { ...m, heartbeat: new Date().toISOString() });
      const lock = lockFile(m.root);
      if (existsSync(lock)) writeFileSync(lock, JSON.stringify({ pid: process.pid, created: m.created, heartbeat: new Date().toISOString() }));
    } catch { /* manifesto em escrita / manifest being written */ }
  }, HEARTBEAT_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * Devolve o código corrigido e confere byte a byte. Edição feita durante a troca é guardada em edited-during/.
 * Arquivo bloqueado (editor, antivírus): tenta por ~10 s. Síncrona, para funcionar em sinais e no exit.
 * Restores the fixed code and verifies it byte by byte. An edit made during the swap is kept in edited-during/.
 * Locked file (editor, antivirus): retries for ~10 s. Synchronous, so it works in signal handlers and on exit.
 */
export function restore(dir) {
  const m = manifestOf(dir), edited = [], failed = [];
  if (m.state !== 'swapped') return { ok: true, edited, failed, dir, already: true };
  for (const f of m.files) {
    const target = path.join(m.root, f.rel);
    for (let attempt = 1; ; attempt++) {
      try {
        const now = readOrNull(target), h = now && sha(now);
        if (h !== f.fixed) {
          if (now && h !== f.original) { // alguém editou durante a troca / someone edited during the swap
            const copy = path.join(dir, 'edited-during', f.rel);
            writeDurable(copy, now);
            if (!edited.includes(copy)) edited.push(copy);
          }
          if (f.fixed) writeDurable(target, readFileSync(path.join(dir, 'fixed', String(f.i))));
          else rmSync(target, { force: true });
        }
        if (hashOf(target) !== f.fixed) throw new Error('content does not match after writing');
        break;
      } catch (e) {
        if (attempt >= 40) { failed.push(`${f.rel}: ${e.message}`); break; }
        sleepSync(250);
      }
    }
  }
  if (!failed.length) {
    saveManifest(dir, { ...m, state: 'restored', restored: new Date().toISOString(), edited });
    releaseLock(m.root);
  }
  return { ok: !failed.length, edited, failed, dir };
}

/** Texto curto do resultado de uma restauração. / Short text for a restore result. */
export function describe(r) {
  return [r.ok ? `fixed code restored and verified (backup kept at ${r.dir})` : `CRITICAL: could not restore ${r.failed.join('; ')}. Your fixed files are in ${path.join(r.dir, 'fixed')} (manifest.json maps numbers to paths)`,
    ...(r.edited.length ? [`files edited during the swap were saved apart: ${r.edited.join(', ')}`] : [])].join('\n');
}

/**
 * Chamada no início de todo comando: restaura troca cujo dono não está mais em andamento.
 * Called at the start of every command: restores a swap whose owner is no longer in progress.
 */
export function recoverPending({ root, log = console.error } = {}) {
  let top;
  try { top = path.resolve(git(root ?? process.cwd(), 'rev-parse', '--show-toplevel').stdout.toString().trim()); } catch { return []; }
  if (!top) return [];
  const results = [];
  for (const d of pending(top)) {
    if (inProgress(manifestOf(d))) continue;
    const r = restore(d);
    results.push(r);
    log(`pending swap found and undone: ${describe(r)}`);
  }
  return results;
}

/** Restauração manual: `evrec restore`. Restaura mesmo com dono vivo apenas com `force`. */
/** Manual restore: `evrec restore`. Restores even with a live owner only with `force`. */
export function restoreAll({ root = projectRoot(), force = false } = {}) {
  const list = pending(root);
  if (!list.length) return { ok: true, text: 'no pending swap in this project', results: [] };
  const results = [], lines = [];
  for (const d of list) {
    const m = manifestOf(d);
    if (inProgress(m) && !force) { lines.push(`a before-after is running right now (pid ${m.pid}); it will restore by itself. Use --force only if it is stuck`); continue; }
    const r = restore(d);
    results.push(r);
    lines.push(describe(r));
  }
  return { ok: results.every((r) => r.ok), text: lines.join('\n'), results };
}

// ---------- vigia / watchdog ----------
if (process.argv[2] === '--launch-watch' && path.resolve(process.argv[1] ?? '') === SELF) {
  const dir = process.argv[3];
  const dog = spawn(process.execPath, [SELF, '--watch', dir], { detached: true, stdio: 'ignore', windowsHide: true, cwd: HOME });
  dog.unref();
  saveManifest(dir, { ...manifestOf(dir), watchdogPid: dog.pid });
  process.exit(0);
}
if (process.argv[2] === '--watch' && path.resolve(process.argv[1] ?? '') === SELF) {
  const dir = process.argv[3];
  const timer = setInterval(() => {
    let m;
    try { m = manifestOf(dir); } catch { return; }
    if (m.state !== 'swapped') { clearInterval(timer); process.exit(0); }
    if (!alive(m.pid)) { restore(dir); clearInterval(timer); process.exit(0); }
  }, 500);
}
