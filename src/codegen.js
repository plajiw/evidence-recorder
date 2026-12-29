// Gravar ações e login manual: o usuário age numa janela; sai um rascunho de flow ou uma sessão salva.
// Action recording and manual login: the user acts in a window; out comes a draft flow or a saved session.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, rmSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { access, contextOptions, saveSession, sessionFile } from './auth.js';
import { FLOWS_DIR, loadConfig, projectRoot } from './config.js';
import { t } from './i18n.js';

/** Converte o código do codegen do Playwright em um flow com passos, click/type e um check a preencher. */
/** Converts Playwright codegen output into a flow with steps, click/type and a check to fill in. */
export function toFlow(code, { name, base }) {
  const origin = new URL(base).origin;
  const lines = code.split('\n').map((l) => l.trim()).filter((l) => /^await page\d*\./.test(l) && !/\.close\(\)/.test(l)).map((l) => {
    let m;
    if ((m = /^await page\.goto\('([^']+)'\)/.exec(l))) return { nav: true, c: `await page.goto('${m[1].replace(origin, '') || '/'}');` };
    if ((m = /^await (page\..+)\.click\(\);$/.exec(l))) return { c: `await click(${m[1]});` };
    if ((m = /^await (page\..+)\.fill\((.+)\);$/.exec(l))) return { c: /senha|password|secret/i.test(m[1]) ? `await type(${m[1]}, process.env.EVREC_TYPED_SECRET); // typed secret was not saved` : `await type(${m[1]}, ${m[2]});` };
    return { c: l };
  });
  const steps = [];
  for (const l of lines) { if (!steps.length || l.nav || steps.at(-1).length >= 4) steps.push([]); steps.at(-1).push(l.c); }
  return { count: lines.length, steps: steps.length, code: `// Draft from your actions: rename the steps and replace the check with a real proof.
/** @type {import('evidence-recorder').Flow} */
export default {
  title: ${JSON.stringify(name)},
  async run({ page, step, click, type, check }) {
${steps.map((s, i) => `    await step('Step ${i + 1}', async () => {\n${s.map((c) => `      ${c}`).join('\n')}\n    });`).join('\n')}
    await check('TODO: what proves it worked?', async () => false);
  },
};
` };
}

/**
 * Abre uma janela já logada com o gravador do Playwright; ao fechar, grava .evrec/flows/<name>.flow.mjs.
 * Opens an already signed-in window with the Playwright recorder; on close, writes .evrec/flows/<name>.flow.mjs.
 */
export async function codegen(name = 'flow', { route = '', app, baseURL, root = projectRoot(), convert } = {}) {
  const config = await loadConfig({ root, app });
  const base = baseURL ?? config.baseURL;
  if (!base) throw new Error(t('config.noBase'));
  const session = path.join(tmpdir(), `evrec-${process.pid}.json`), raw = `${session}.js`;
  try {
    if (!convert) {
      const browser = await chromium.launch(); // entra sozinho; a janela já abre logada / signs in alone; the window opens signed in
      const context = await browser.newContext(contextOptions(config, base));
      await access(await context.newPage(), undefined, config, base);
      await context.storageState({ path: session, indexedDB: true });
      await saveSession(context, undefined, config, base);
      await browser.close();
      const cli = path.join(path.dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'cli.js');
      spawnSync(process.execPath, [cli, 'codegen', '--target', 'javascript', '--viewport-size', '1280,720', '--load-storage', session, '-o', raw,
        new URL(`/${route.replace(/^\//, '')}`, base).href], { stdio: 'ignore' });
    }
    const code = await readFile(convert ?? raw, 'utf8').catch(() => { throw new Error('nothing recorded: the window closed before the first action'); });
    const draft = toFlow(code, { name, base });
    const dest = path.join(root, FLOWS_DIR, `${name}.flow.mjs`);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, draft.code, { flag: 'wx' }).catch((e) => { throw e.code === 'EEXIST' ? new Error(`${dest} already exists; pick another name`) : e; });
    return { file: dest.replaceAll('\\', '/'), text: `draft: ${dest.replaceAll('\\', '/')} (${draft.count} actions in ${draft.steps} steps)` };
  } finally { await Promise.all([rm(session, { force: true }), rm(raw, { force: true })]); }
}

/**
 * Login manual para SSO corporativo, captcha ou MFA no celular: abre a janela, o usuário entra e fecha.
 * Manual login for corporate SSO, captcha or phone MFA: opens a window, the user signs in and closes it.
 */
export async function manualLogin({ app, baseURL, seconds = 300, remove = false, root = projectRoot() } = {}) {
  const config = await loadConfig({ root, app });
  const base = baseURL ?? config.baseURL;
  if (!base) throw new Error(t('config.noBase'));
  const file = sessionFile(config, base);
  if (remove) { rmSync(file, { force: true }); return { ok: true, removed: file }; }
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ ...contextOptions({ ...config, manualSession: false }, base, false), viewport: null });
  const page = await context.newPage();
  await page.goto(config.loginUrl ?? '/');
  let saved = false;
  // salva a cada segundo: depois que a janela fecha já não dá para ler / saves every second: after close it cannot be read
  for (const end = Date.now() + seconds * 1000; Date.now() < end && context.pages().length && browser.isConnected();) {
    try { await context.storageState({ path: file, indexedDB: true }); saved = true; } catch { break; }
    await new Promise((r) => setTimeout(r, 1000));
  }
  await browser.close().catch(() => {});
  if (existsSync(file)) chmodSync(file, 0o600);
  return { ok: saved, session: file, note: 'contains access cookies: never copy or commit it; evrec login --remove deletes it' };
}
