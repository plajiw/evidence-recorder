// Diagnóstico do ambiente: Node, navegador, FFmpeg, config, saída e app no ar.
// Environment check: Node, browser, FFmpeg, config, output and app reachability.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { gitIgnores, isGitRepo, loadConfig, outputDir, projectRoot } from './config.js';
import { browserStatus, findFfmpeg } from './runtime.js';

export async function doctor({ root = projectRoot() } = {}) {
  const items = [];
  const add = (ok, name, detail, fix) => items.push({ ok, name, detail, ...(fix && !ok && { fix }) });
  const major = Number(process.versions.node.split('.')[0]);
  add(major >= 20, 'node', process.versions.node, 'install Node 20 or newer');
  const b = await browserStatus();
  add(b.ok, 'browser', b.ok ? `${b.name} ${b.version}` : 'none found', 'npx playwright-core install chromium, or install Google Chrome');
  try { add(true, 'ffmpeg', findFfmpeg()); } catch (e) { add(false, 'ffmpeg', e.message, 'reinstall evidence-recorder or set FFMPEG_PATH'); }
  let config = null;
  try { config = await loadConfig({ root }); } catch (e) { add(false, 'config', e.message, 'fix .evrec/config.mjs'); }
  if (config) {
    add(!!config.file, 'config', config.file ? path.relative(root, config.file).replaceAll('\\', '/') : 'missing', 'evrec init');
    add(!!config.baseURL, 'baseURL', config.baseURL ?? 'not set', 'set baseURL in .evrec/config.mjs');
    if (config.baseURL) {
      const up = await fetch(config.baseURL, { signal: AbortSignal.timeout(3000) }).then((r) => r.status).catch(() => null);
      add(!!up, 'app', up ? `${config.baseURL} answered ${up}` : `${config.baseURL} not reachable`, 'start the dev server');
    }
    add(true, 'users', Object.keys(config.users ?? {}).join(', ') || 'none (flows can use login: false, or EVREC_EMAIL/EVREC_PASSWORD)');
    const local = path.join(root, '.evrec', 'config.local.mjs');
    if (existsSync(local) && isGitRepo(root)) add(gitIgnores(root, local), 'secrets ignored', '.evrec/config.local.mjs', 'add "*.local.*" to .evrec/.gitignore');
  }
  const out = outputDir(root);
  const tracked = isGitRepo(root) && out.startsWith(root + path.sep) && !gitIgnores(root, path.join(out, 'x'));
  add(!tracked, 'output', out.replaceAll('\\', '/'), 'evidence would be trackable by git: add "evidence/" to .evrec/.gitignore');
  const ok = items.every((i) => i.ok);
  return { ok, items, text: items.map((i) => `${i.ok ? 'ok  ' : 'FAIL'} ${i.name.padEnd(16)} ${i.detail}${i.fix ? `\n     fix: ${i.fix}` : ''}`).join('\n') };
}
