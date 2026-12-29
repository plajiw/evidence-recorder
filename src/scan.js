// Scan sem flow: abre cada rota com cada usuário e aponta o que está errado. Só navega; não clica.
// Flowless scan: opens every route with every user and reports what is wrong. Only navigates; never clicks.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { access, contextOptions, saveSession } from './auth.js';
import { cleanRoute, loadConfig, localIso, outputDir, projectRoot, stamp } from './config.js';
import { t } from './i18n.js';
import { maskUrl } from './mask.js';
import { networkQuiet, openBrowser, testedVersion } from './runtime.js';
import { inspectPage, selectorsFor } from './screen.js';
import { parseTheme, parseViewport } from './viewport.js';

const MARK = { ok: 'OK', problem: 'PROBLEM', denied: 'DENIED', empty: 'EMPTY', redirect: 'REDIRECT', error: 'ERROR' };

/**
 * Matriz usuário x rota com status, achados, botões visíveis e um print por célula.
 * User x route matrix with status, findings, visible buttons and one screenshot per cell.
 * @param {{ users?: string[], routes?: string[], viewports?: string[], themes?: string[], app?: string, baseURL?: string, parallel?: number, browser?: string, root?: string }} opts
 */
export async function scan(opts = {}) {
  const root = opts.root ?? projectRoot();
  const config = await loadConfig({ root, app: opts.app });
  const base = opts.baseURL ?? config.baseURL;
  if (!base) throw new Error(t('config.noBase'));
  const users = opts.users?.length ? opts.users : config.users ? Object.keys(config.users) : ['anonymous'];
  let routes = (opts.routes?.length ? opts.routes : config.routes)?.map(cleanRoute);
  // cada rota em cada tamanho e tema pedidos / every route at each requested size and theme
  const variants = [];
  for (const v of opts.viewports?.length ? opts.viewports : [null]) for (const th of opts.themes?.length ? opts.themes : [null]) {
    const vp = v ? parseViewport(v) : null, theme = parseTheme(th);
    variants.push({ vp, theme, key: [vp?.name, theme].filter(Boolean).join('/') });
  }
  const columns = users.flatMap((u) => variants.map((x) => ({ user: u, ...x, label: [u, x.key].filter(Boolean).join(' ') })));
  const dir = path.join(outputDir(root), 'scan', stamp());
  await mkdir(path.join(dir, 'screenshots'), { recursive: true });
  const progressFile = path.join(dir, 'progress.json');
  const cells = [], started = Date.now();
  const ignore = config.detectors?.ignore ?? config.sentinels?.ignore ?? [];
  const selectors = selectorsFor(config.detectors ?? config.sentinels);
  const progress = (text) => writeFile(progressFile, JSON.stringify({ pid: process.pid, title: 'Scan', phase: 'scanning', text, start: started })).catch(() => {});
  await progress('starting');
  const { browser } = await openBrowser({ browser: opts.browser ?? config.browser });

  async function visit(context, user, route, variant = variants[0]) {
    const page = await context.newPage(), findings = new Set(), denied = new Set(), quiet = networkQuiet(page);
    const add = (s) => ignore.some((r) => r.test(s)) || findings.add(s);
    page.on('pageerror', (e) => add(`exception: ${e.message.split('\n')[0].slice(0, 160)}`));
    page.on('console', (m) => m.type() === 'error' && !/^Failed to load resource/.test(m.text()) && add(`console: ${m.text().split('\n')[0].slice(0, 160)}`));
    page.on('response', (r) => {
      if (r.status() < 400 || !['xhr', 'fetch', 'document'].includes(r.request().resourceType()) || config.ignoreNetwork?.test(r.url())) return;
      const s = `HTTP ${r.status()} on ${r.request().method()} ${new URL(maskUrl(r.url())).pathname}`;
      if (r.status() === 403) denied.add(s);
      add(s);
    });
    const cell = { user, route, status: 'ok', findings: [], buttons: [], ...(variant.vp && { viewport: variant.vp.name }), ...(variant.theme && { theme: variant.theme }) };
    try {
      if (variant.vp) await page.setViewportSize({ width: variant.vp.width, height: variant.vp.height });
      if (variant.theme) await page.emulateMedia({ colorScheme: variant.theme });
      await page.goto(route, { timeout: 60000, waitUntil: 'domcontentloaded' });
      await quiet(6000);
      let v;
      for (const end = Date.now() + 9000; ;) {
        v = await page.evaluate(inspectPage, selectors).catch(() => null);
        if ((v && !v.loading && !v.empty) || Date.now() > end) break;
        await page.waitForTimeout(300);
      }
      await page.waitForTimeout(300);
      v = await page.evaluate(inspectPage, selectors);
      const finalPath = new URL(page.url()).pathname;
      v.errors.forEach((x) => add(`message: ${x}`));
      v.broken.forEach((x) => add(`broken text: ${x}`));
      v.keys.forEach((x) => add(`raw i18n key? ${x}`));
      v.images.forEach((x) => add(`broken image: ${x}`));
      if (v.overflow) add('page scrolls horizontally');
      if (v.loading) add('still loading after 9 s');
      cell.buttons = await page.locator('main').getByRole('button').evaluateAll((l) => [...new Set(l.filter((b) => b.checkVisibility() && !b.closest('tr, [role=row]'))
        .map((b) => (b.getAttribute('aria-label') || b.innerText).trim().replace(/\s+/g, ' ').replace(/\s\d+$/, '')).filter((s) => s && s.length < 40))]).catch(() => []);
      if (finalPath.replace(/\/$/, '') !== route.split('?')[0].replace(/\/$/, '')) { cell.status = 'redirect'; cell.to = finalPath; } else if (v.empty) cell.status = 'empty';
      else if (denied.size) cell.status = 'denied';
      else if (findings.size) cell.status = 'problem';
      cell.image = `screenshots/${[user, route.replace(/\W+/g, '-').replace(/^-|-$/g, '') || 'home', variant.vp?.name, variant.theme].filter(Boolean).join('-')}.jpg`;
      await page.screenshot({ path: path.join(dir, cell.image), type: 'jpeg', quality: 75 });
    } catch (e) { cell.status = 'error'; add(e.message.split('\n')[0].slice(0, 160)); }
    cell.findings = [...findings];
    cells.push(cell);
    await page.close();
  }

  try {
    for (const user of users) {
      const login = config.users?.[user] ? user : false;
      const context = await browser.newContext(contextOptions(config, base, login));
      try {
        const page = await context.newPage();
        await access(page, login, config, base);
        if (!routes) {
          if (login === false) await page.goto('/');
          await page.waitForTimeout(1500);
          routes = await page.locator('nav a[href], aside a[href], header a[href]').evaluateAll((l) => [...new Set(l.map((a) => new URL(a.href))
            .filter((u) => u.origin === location.origin && !/logout|sair|signout|auth/i.test(u.pathname)).map((u) => u.pathname))]);
          if (!routes.length) throw new Error(t('scan.noLinks'));
        }
        await saveSession(context, login, config, base);
        await page.close();
        const queue = routes.flatMap((r) => variants.map((v) => [r, v]));
        await Promise.all(Array.from({ length: Number(opts.parallel ?? 3) }, async () => {
          for (let job = queue.shift(); job; job = queue.shift()) { await visit(context, user, job[0], job[1]); await progress(`${user}: ${job[0]} ${job[1].key} (${cells.length})`); }
        }));
        await saveSession(context, login, config, base);
      } catch (e) {
        if (!routes) throw e;
        routes.forEach((route) => variants.forEach((v) => cells.push({ user, route, status: 'error', findings: [e.message.split('\n')[0]], buttons: [], ...(v.vp && { viewport: v.vp.name }), ...(v.theme && { theme: v.theme }) })));
      } finally { await context.close(); }
    }
  } finally { await browser.close(); await rm(progressFile, { force: true }); }

  const version = await testedVersion(config, base);
  const bad = cells.filter((c) => ['problem', 'denied', 'empty', 'error'].includes(c.status));
  cells.sort((a, b) => routes.indexOf(a.route) - routes.indexOf(b.route));
  const at = (col, r) => cells.find((x) => x.user === col.user && x.route === r && (x.viewport ?? null) === (col.vp?.name ?? null) && (x.theme ?? null) === (col.theme ?? null));
  const md = [`## ${t('scan.title')}`, '', `**${t('report.env')}:** ${base} · **${t('report.date')}:** ${localIso().replace('T', ' ').slice(0, 16)}${version.short ? ` · **${t('report.version')}:** ${version.short}` : ''}`, '',
    `| ${t('scan.screen')} | ${columns.map((c) => c.label).join(' | ')} |`, `|---|${columns.map(() => '---|').join('')}`, ...routes.map((r) => `| \`${r}\` | ${columns.map((c) => MARK[at(c, r)?.status] ?? '').join(' | ')} |`), '',
    t('scan.legend'), '', `### ${t('scan.findings')}`, '',
    ...(bad.length ? bad.flatMap((x) => [`- **${[x.user, x.viewport, x.theme].filter(Boolean).join(' ')}** \`${x.route}\` (${MARK[x.status]})`, ...x.findings.map((a) => `  - ${a}`)]) : [t('scan.none')]), ''].join('\n');
  const result = { schema: 'evrec/evidence@1', kind: 'scan', status: bad.length ? 'failed' : 'passed', title: `Scan: ${users.length} user(s) x ${routes.length} route(s)${variants.length > 1 || variants[0].key ? ` x ${variants.length} variant(s)` : ''}`,
    baseURL: base, version, date: localIso(), users, routes, variants: variants.map((v) => v.key).filter(Boolean), cells, dir: dir.replaceAll('\\', '/'), origin: { project: root.replaceAll('\\', '/') } };
  await writeFile(path.join(dir, 'evidence.md'), md);
  await writeFile(path.join(dir, 'result.json'), JSON.stringify(result, null, 2));
  // mesmo achado em várias telas vira uma linha / the same finding on many screens becomes one line
  const groups = new Map();
  for (const x of bad) for (const f of x.findings.length ? x.findings : [x.status]) groups.set(f, [...(groups.get(f) ?? []), `${x.user}:${x.route}${x.viewport ? `@${x.viewport}` : ''}${x.theme ? `/${x.theme}` : ''}`]);
  const text = [`SCAN ${cells.length} screens in ${Math.round((Date.now() - started) / 1000)}s | ${bad.length} with problems | ${cells.filter((x) => x.status === 'redirect').length} redirected`,
    ...[...groups].sort((a, b) => b[1].length - a[1].length).slice(0, 25).map(([f, where]) => `  ${f}  <- ${where.slice(0, 3).join(', ')}${where.length > 3 ? ` +${where.length - 3}` : ''}`),
    `dir: ${dir.replaceAll('\\', '/')}`].join('\n');
  return { result, text };
}
