// E2E: records the demo app with planted bugs through the CLI and checks the evidence.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI = path.join(ROOT, 'bin', 'evrec.js');
const APP = path.join(ROOT, 'examples', 'buggy-app');
const OUTPUT = mkdtempSync(path.join(tmpdir(), 'evrec-e2e-'));
const servers = [];

/** Starts the demo server on a random port and resolves with its URL. */
function startServer(env = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(APP, 'server.js'), '--port', '0'], { env: { ...process.env, ...env }, windowsHide: true });
    servers.push(p);
    let out = '';
    p.stdout.on('data', (d) => { out += d; const m = /listening (http:\/\/\S+)/.exec(out); if (m) resolve(m[1]); });
    p.on('exit', (c) => reject(new Error(`server exited ${c}`)));
    setTimeout(() => reject(new Error('server did not start')), 10000);
  });
}

/** Runs the CLI with --json and returns the parsed result. */
function evrec(args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [CLI, ...args, '--json'], { cwd: APP, env: { ...process.env, EVREC_OUTPUT: OUTPUT }, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => {
      const start = out.indexOf('{');
      let json = null;
      try { json = JSON.parse(out.slice(start)); } catch { /* reported below */ }
      resolve({ code, json, out, err });
    });
  });
}

after(() => servers.forEach((p) => p.kill()));

describe('record (e2e)', { skip: !existsSync(CLI) && 'bin/evrec.js not found', timeout: 240000 }, () => {
  test('buggy orders save fails with an HTTP 500 finding and a video', async () => {
    const base = await startServer();
    const { code, json, err } = await evrec(['record', '.evrec/flows/orders-save.flow.mjs', '--base', base]);
    assert.ok(json, `no JSON output; stderr: ${err}`);
    assert.equal(json.status, 'failed');
    assert.notEqual(code, 0);
    assert.ok(json.checks.some((c) => !c.ok), 'a check must fail');
    assert.ok(json.findings.some((f) => f.type === 'http' && /500/.test(f.text)), `findings: ${JSON.stringify(json.findings)}`);
    assert.ok(existsSync(path.join(json.dir, 'video.mp4')), 'video.mp4');
    assert.ok(existsSync(path.join(json.dir, 'contact-sheet.png')), 'contact-sheet.png');
    assert.ok(existsSync(path.join(json.dir, 'evidence.md')), 'evidence.md');
  });

  test('users screen gets i18n and broken-text findings', async () => {
    const base = await startServer();
    const { json, err } = await evrec(['record', '.evrec/flows/users-i18n.flow.mjs', '--base', base, '--mode', 'screenshots']);
    assert.ok(json, `no JSON output; stderr: ${err}`);
    const types = new Set(json.findings.map((f) => f.type));
    assert.ok(types.has('i18n'), `findings: ${JSON.stringify(json.findings)}`);
    assert.ok(types.has('text'), `findings: ${JSON.stringify(json.findings)}`);
  });

  test('fixed server makes the same flow pass', async () => {
    const base = await startServer({ BUGGY_FIXED: '1' });
    const { code, json, err } = await evrec(['record', '.evrec/flows/orders-save.flow.mjs', '--base', base, '--mode', 'screenshots']);
    assert.ok(json, `no JSON output; stderr: ${err}`);
    assert.equal(json.status, 'passed', JSON.stringify(json.checks));
    assert.equal(code, 0);
  });
});
