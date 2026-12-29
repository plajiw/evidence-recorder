// Testes da troca segura (before-after) num repositório git descartável. Nunca roda no código de ninguém.
// Safe swap (before-after) tests in a throwaway git repository. Never runs on anyone's code.
// Cada caso compara hash de todos os arquivos, git status, índice, HEAD, branches e stash antes e depois.
// Each case compares the hash of every file, git status, index, HEAD, branches and stash before and after.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(REPO_ROOT, 'bin', 'evrec.js');
const WORK = mkdtempSync(path.join(tmpdir(), 'evrec-swap-'));
const HOME = path.join(WORK, 'home'); // pasta de usuário isolada / isolated user folder
const REPO = path.join(WORK, 'repo');
const ENV = { ...process.env, USERPROFILE: HOME, HOME, EVREC_OUTPUT: path.join(WORK, 'evidence') };
let server, base;

const sha = (b) => createHash('sha256').update(b).digest('hex');
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Estado completo: arquivos (exceto .git), status, índice, HEAD, branches, stash. */
/** Full state: files (except .git), status, index, HEAD, branches, stash. */
function snapshot() {
  const files = {};
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name), rel = path.relative(REPO, p).replaceAll('\\', '/');
    if (rel === '.git' || rel.startsWith('.evrec/evidence') || rel === '.evrec/knowledge.json') continue;
    if (e.isDirectory()) walk(p); else if (e.isSymbolicLink()) files[rel] = 'link'; else files[rel] = sha(readFileSync(p));
  } };
  walk(REPO);
  return { files, status: git('status', '--porcelain'), index: git('ls-files', '-s'), head: git('rev-parse', 'HEAD'), branches: git('branch', '-a'), stash: git('stash', 'list') };
}

const ORIGINAL_APP = "document.getElementById('msg').textContent = 'Error saving';\n";
const FIXED_APP = "document.getElementById('msg').textContent = 'Saved';\n";

function makeRepo() {
  mkdirSync(path.join(REPO, '.evrec', 'flows'), { recursive: true });
  mkdirSync(path.join(REPO, 'migrations'), { recursive: true });
  mkdirSync(HOME, { recursive: true });
  // servidor de desenvolvimento mínimo: lê do disco a cada pedido / minimal dev server: reads from disk on every request
  writeFileSync(path.join(REPO, 'server.js'), `import http from 'node:http'; import fs from 'node:fs';
const s = http.createServer((q, r) => {
  const f = q.url === '/' ? 'index.html' : q.url.slice(1).split('?')[0];
  try { const b = fs.readFileSync(f); r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'application/javascript' : f.endsWith('.txt') ? 'text/plain' : 'text/html', 'cache-control': 'no-store' }); r.end(b); }
  catch { r.writeHead(404); r.end(); }
});
s.listen(0, '127.0.0.1', () => console.log('listening http://127.0.0.1:' + s.address().port));
`);
  writeFileSync(path.join(REPO, 'package.json'), '{"type":"module"}\n');
  writeFileSync(path.join(REPO, 'index.html'), '<!doctype html><main><h1>Orders</h1><p id="msg">...</p></main><script src="/app.js"></script>\n');
  writeFileSync(path.join(REPO, 'app.js'), ORIGINAL_APP);
  writeFileSync(path.join(REPO, 'legacy.js'), '// removed by the fix\n');
  writeFileSync(path.join(REPO, '.gitattributes'), '*.txt text eol=crlf\n');
  writeFileSync(path.join(REPO, 'crlf.txt'), 'line one\nline two\n');
  writeFileSync(path.join(REPO, 'staged.md'), 'original\n');
  writeFileSync(path.join(REPO, 'notes.md'), 'v1\n');
  writeFileSync(path.join(REPO, 'migrations', '001_init.sql'), 'create table a(id int);\n');
  writeFileSync(path.join(REPO, '.evrec', 'config.mjs'), 'export default { baseURL: process.env.TEST_BASE };\n');
  writeFileSync(path.join(REPO, '.evrec', '.gitignore'), 'evidence/\n*.local.*\nknowledge.json\n');
  writeFileSync(path.join(REPO, '.evrec', 'flows', 'save.flow.mjs'), `export default {
  title: 'Saving shows a confirmation',
  login: false,
  async run({ page, step, check, label, pause }) {
    await step('Open the page', () => page.goto('/'));
    if (label === 'before' && process.env.HOLD_MS) await pause(Number(process.env.HOLD_MS));
    await check('The confirmation says Saved', async () => (await page.locator('#msg').textContent()) === 'Saved');
  },
};
`);
  execFileSync('git', ['init', '-q', REPO]);
  git('config', 'user.email', 't@example.com'); git('config', 'user.name', 'test'); git('config', 'core.autocrlf', 'false');
  git('add', '-A'); git('commit', '-qm', 'base');
  // a correção, ainda não commitada / the fix, not committed yet
  writeFileSync(path.join(REPO, 'app.js'), FIXED_APP);
  writeFileSync(path.join(REPO, 'feature.js'), '// new file added by the fix\n');
  rmSync(path.join(REPO, 'legacy.js'));
  writeFileSync(path.join(REPO, 'crlf.txt'), 'line one\r\nline two fixed\r\n');
  writeFileSync(path.join(REPO, 'notes.md'), 'v2\n');
  writeFileSync(path.join(REPO, 'staged.md'), 'staged change\n');
  git('add', 'staged.md'); // algo já no índice / something already in the index
}

const cli = (args, extraEnv = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, env: { ...ENV, TEST_BASE: base, ...extraEnv }, encoding: 'utf8', timeout: 300000 });
const backups = () => (existsSync(path.join(HOME, '.evrec', 'backups')) ? readdirSync(path.join(HOME, '.evrec', 'backups')) : [])
  .map((d) => path.join(HOME, '.evrec', 'backups', d)).filter((d) => existsSync(path.join(d, 'manifest.json'))).sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs);
const manifest = (d) => JSON.parse(readFileSync(path.join(d, 'manifest.json'), 'utf8'));
const killHard = (pid) => (process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(pid), '/F']) : process.kill(pid, 'SIGKILL'));

/** Sobe o before-after segurando o "antes" e espera os arquivos estarem trocados. */
/** Starts before-after holding the "before" and waits until the files are swapped. */
async function startHeld(holdMs = 90000) {
  const count = backups().length;
  const child = spawn(process.execPath, [CLI, 'before-after', 'save', '--files', 'app.js,feature.js,legacy.js,crlf.txt', '--mode', 'screenshots'],
    { cwd: REPO, env: { ...ENV, TEST_BASE: base, HOLD_MS: String(holdMs) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  for (const end = Date.now() + 240000; Date.now() < end; await sleep(250)) {
    const list = backups();
    if (list.length > count) {
      const d = list.at(-1), m = manifest(d);
      if (m.state === 'swapped' && readFileSync(path.join(REPO, 'app.js'), 'utf8') === ORIGINAL_APP && /BEFORE: recording/.test(out)) return { child, dir: d, out: () => out };
    }
  }
  child.kill();
  throw new Error(`swap did not start:\n${out}`);
}
const waitFor = async (fn, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (fn()) return true; return false; };

describe('before-after safe swap', { concurrency: false }, () => {
  before(async () => {
    makeRepo();
    server = spawn(process.execPath, ['server.js'], { cwd: REPO, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    base = await new Promise((resolve) => server.stdout.on('data', (d) => { const m = /listening (\S+)/.exec(String(d)); if (m) resolve(m[1]); }));
  });
  after(() => { server?.kill(); });

  test('1. full cycle: edited, new, deleted, CRLF and staged files come back identical', { timeout: 300000 }, () => {
    const s0 = snapshot();
    const r = cli(['before-after', 'save', '--files', 'app.js,feature.js,legacy.js,crlf.txt']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /VALID EVIDENCE/);
    assert.match(r.stdout, /SWAP START[\s\S]*SWAP END: fixed code restored and verified/);
    assert.deepEqual(snapshot(), s0);
    const m = manifest(backups().at(-1));
    assert.equal(m.state, 'restored');
    assert.ok(existsSync(path.join(backups().at(-1), 'fixed')), 'backup kept');
  });

  test('2. process killed mid-swap: the watchdog restores', { timeout: 300000 }, async () => {
    const s0 = snapshot();
    const { child, dir } = await startHeld();
    killHard(child.pid);
    assert.ok(await waitFor(() => manifest(dir).state === 'restored'), 'watchdog did not restore');
    assert.deepEqual(snapshot(), s0);
  });

  test('2b. whole process tree killed (agent interrupt): the orphaned watchdog restores', { timeout: 300000 }, async () => {
    const s0 = snapshot();
    const { child, dir } = await startHeld();
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
    else spawnSync('pkill', ['-KILL', '-P', String(child.pid)]), process.kill(child.pid, 'SIGKILL');
    assert.ok(await waitFor(() => manifest(dir).state === 'restored'), 'watchdog died with the tree');
    assert.deepEqual(snapshot(), s0);
  });

  test('3. process and watchdog killed: the next evrec command restores', { timeout: 300000 }, async () => {
    const s0 = snapshot();
    const { child, dir } = await startHeld();
    const dog = manifest(dir).watchdogPid;
    killHard(dog);
    killHard(child.pid);
    await sleep(1500);
    assert.equal(manifest(dir).state, 'swapped', 'should still be pending');
    assert.equal(readFileSync(path.join(REPO, 'app.js'), 'utf8'), ORIGINAL_APP);
    const r = cli(['knowledge']);
    assert.match(r.stderr, /pending swap found and undone/);
    assert.equal(manifest(dir).state, 'restored');
    assert.deepEqual(snapshot(), s0);
  });

  test('4. file edited during the swap: edit kept apart, fix restored', { timeout: 300000 }, async () => {
    const s0 = snapshot();
    const { child, dir, out } = await startHeld(8000);
    writeFileSync(path.join(REPO, 'app.js'), '// EDIT DURING SWAP\n');
    await new Promise((r) => child.on('close', r));
    assert.match(out(), /edited during the swap were saved apart/);
    assert.equal(readFileSync(path.join(dir, 'edited-during', 'app.js'), 'utf8'), '// EDIT DURING SWAP\n');
    assert.deepEqual(snapshot(), s0);
  });

  test('5. refusals change nothing', { timeout: 120000 }, async () => {
    const s0 = snapshot();
    const cases = [['../outside.js', /outside the repository/], ['.git/config', /inside .git/], ['migrations/001_init.sql', /database migration/], ['migrations', /database migration|folder/], ['nope.js', /exists neither/]];
    try { symlinkSync(path.join(REPO, 'app.js'), path.join(REPO, 'link.js')); cases.push(['link.js', /symbolic link/]); } catch { /* sem permissão de link / no symlink permission */ }
    const s1 = snapshot();
    for (const [file, re] of cases) {
      const r = cli(['before-after', 'save', '--files', file]);
      assert.equal(r.status, 2, `${file}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, re, file);
      assert.deepEqual(snapshot(), s1, file);
    }
    rmSync(path.join(REPO, 'link.js'), { force: true });
    const list = cli(['before-after', 'save']);
    assert.equal(list.status, 2);
    for (const f of ['app.js', 'feature.js', 'legacy.js', 'crlf.txt']) assert.match(list.stdout, new RegExp(f.replace('.', '\\.')));
    assert.deepEqual(snapshot(), s0);
  });

  test('5b. module guards: changed after copy, one swap at a time, locked file', { timeout: 120000 }, async () => {
    process.env.USERPROFILE = HOME; process.env.HOME = HOME;
    const swapMod = await import(`../../src/swap.js?home=${Date.now()}`);
    const s0 = snapshot();
    const p = swapMod.prepare(['app.js'], { root: REPO });
    assert.throws(() => swapMod.prepare(['crlf.txt'], { root: REPO }), /another before-after is running/);
    writeFileSync(path.join(REPO, 'app.js'), '// saved after the copy\n');
    assert.throws(() => swapMod.swap(p.dir), /changed after the backup; nothing was changed/);
    assert.equal(readFileSync(path.join(REPO, 'app.js'), 'utf8'), '// saved after the copy\n');
    writeFileSync(path.join(REPO, 'app.js'), FIXED_APP);
    swapMod.release(p.dir);
    assert.deepEqual(snapshot(), s0);
    // arquivo bloqueado: falha depois das tentativas e mostra a cópia / locked file: fails after retries and shows the copy
    const q = swapMod.prepare(['app.js'], { root: REPO });
    swapMod.swap(q.dir);
    chmodSync(path.join(REPO, 'app.js'), 0o444);
    const r = swapMod.restore(q.dir);
    chmodSync(path.join(REPO, 'app.js'), 0o644);
    if (!r.ok) {
      assert.match(swapMod.describe(r), /CRITICAL: could not restore[\s\S]*fixed/);
      const again = swapMod.restoreAll({ root: REPO, force: true });
      assert.ok(again.ok, again.text);
    }
    assert.deepEqual(snapshot(), s0);
  });

  test('6. a flow that passes on both sides is flagged as invalid evidence', { timeout: 300000 }, () => {
    const s0 = snapshot();
    const r = cli(['before-after', 'save', '--files', 'notes.md', '--mode', 'screenshots', '--reload-wait', '1']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /INVALID EVIDENCE: the before ALSO passed/);
    assert.deepEqual(snapshot(), s0);
  });
});
