// Inspeciona uma tela: elementos com locator pronto, chamadas de API e defeitos visíveis, mais um print.
// Inspects a screen: elements with ready locators, API calls and visible defects, plus a screenshot.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { access, contextOptions, saveSession } from './auth.js';
import { cleanRoute, loadConfig, outputDir, projectRoot } from './config.js';
import { t } from './i18n.js';
import { rememberScreen } from './knowledge.js';
import { maskUrl } from './mask.js';
import { networkQuiet, openBrowser } from './runtime.js';
import { inspectPage, selectorsFor, summarizeScreen } from './screen.js';

/** Resumo da config para a IA, sem abrir o navegador e sem senhas. */
/** Config summary for the AI, without opening the browser and without passwords. */
export async function describeConfig({ root = projectRoot(), app } = {}) {
  const c = await loadConfig({ root, app });
  return {
    file: c.file && path.relative(root, c.file).replaceAll('\\', '/'), app: c.app, apps: c.apps, baseURL: c.baseURL, defaultUser: c.defaultUser,
    users: Object.keys(c.users ?? {}), manualSession: !!c.manualSession, afterLogin: !!c.afterLogin, shortcuts: Object.keys(c.shortcuts ?? {}),
    routes: c.routes, blur: c.blur, notes: c.notes, output: outputDir(root).replaceAll('\\', '/'),
  };
}

/**
 * Abre uma rota (com login), aplica cliques opcionais e devolve texto compacto.
 * Opens a route (with login), applies optional clicks and returns compact text.
 * @param {string} route
 * @param {{ app?: string, baseURL?: string, user?: string, clicks?: string[], within?: string, full?: boolean, browser?: string, root?: string }} opts
 */
export async function inspect(route = '/', opts = {}) {
  const root = opts.root ?? projectRoot();
  const config = await loadConfig({ root, app: opts.app });
  const base = opts.baseURL ?? config.baseURL;
  if (!base) throw new Error(t('config.noBase'));
  const login = opts.user === 'none' ? false : opts.user;
  const { browser } = await openBrowser({ browser: opts.browser ?? config.browser });
  try {
    const context = await browser.newContext(contextOptions(config, base, login));
    const page = await context.newPage();
    const quiet = networkQuiet(page);
    await access(page, login, config, base);
    await saveSession(context, login, config, base);
    const calls = new Map();
    page.on('response', (r) => {
      if (!['xhr', 'fetch'].includes(r.request().resourceType()) || config.ignoreNetwork?.test(r.url())) return;
      const u = new URL(maskUrl(r.url())), k = `${r.request().method()} ${u.pathname}${u.search.slice(0, 90)} -> ${r.status()}`;
      calls.set(k, (calls.get(k) ?? 0) + 1);
    });
    const selectors = selectorsFor(config.detectors ?? config.sentinels);
    const settle = async () => {
      await quiet(6000);
      for (const end = Date.now() + 10000; Date.now() < end && (await page.evaluate(inspectPage, selectors).catch(() => null))?.loading;) await page.waitForTimeout(300);
      await page.waitForTimeout(400);
    };
    // Git Bash converte "/rota" em caminho do Windows; aceita também "rota" / Git Bash turns "/route" into a Windows path
    const target = cleanRoute(route);
    await page.goto(target);
    await settle();
    for (const name of opts.clicks ?? []) {
      await page.getByRole('button', { name }).or(page.getByRole('link', { name })).or(page.getByRole('tab', { name })).or(page.getByRole('treeitem', { name }))
        .or(page.getByText(name, { exact: true })).first().click({ timeout: 8000 });
      await settle();
    }
    const out = outputDir(root);
    await mkdir(out, { recursive: true });
    const shot = path.join(out, 'inspect.png');
    await page.screenshot({ path: shot });
    const v = await page.evaluate(inspectPage, selectors);
    const defects = [...v.errors.map((x) => `error message: ${x}`), ...v.broken.map((x) => `broken text: ${x}`), ...v.keys.map((x) => `raw i18n key? ${x}`),
      ...v.images.map((x) => `broken image: ${x}`), ...(v.overflow ? ['page scrolls horizontally'] : []), ...(v.unlabeled ? [`${v.unlabeled} control(s) without accessible name`] : [])];
    const body = opts.full ? [await page.locator('body').ariaSnapshot()] : await summarizeScreen(page, { within: opts.within });
    const finalPath = new URL(page.url()).pathname;
    if (!opts.full && !opts.within && !opts.clicks?.length) rememberScreen(root, finalPath, body.filter((l) => !l.startsWith('(')));
    await saveSession(context, login, config, base);
    const apiLines = [...calls].slice(-25).map(([k, n]) => `  ${k}${n > 1 ? ` x${n}` : ''}`);
    return {
      url: maskUrl(page.url()), screenshot: shot.replaceAll('\\', '/'), elements: body, api: apiLines.map((l) => l.trim()), defects,
      text: [`url: ${maskUrl(page.url())}`, `screenshot: ${shot.replaceAll('\\', '/')}`, ...body, 'api:', ...(apiLines.length ? apiLines : ['  (none)']),
        ...(defects.length ? ['defects:', ...defects.map((d) => `  ${d}`)] : [])].join('\n'),
    };
  } finally {
    await browser.close();
  }
}
