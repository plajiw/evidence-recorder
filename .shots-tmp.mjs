import { chromium } from 'playwright-core';
const out = process.argv[2], base = 'http://localhost:4861/';
const b = await chromium.launch();
const errors = [];
async function shot(name, { lang, theme, id, tab, after }) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(([l, t]) => { localStorage.setItem('evrec.lang', l); localStorage.setItem('evrec.theme', t); }, [lang, theme]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${name} console: ${m.text()}`));
  await p.goto(base + (id ? `#${encodeURIComponent(id)}` : ''));
  await p.waitForTimeout(1500);
  if (tab) { await p.getByRole('tab', { name: new RegExp(tab, 'i') }).first().click(); await p.waitForTimeout(900); }
  if (after) await after(p);
  await p.screenshot({ path: `${out}/${name}.png` });
  await ctx.close();
}
const before = 'buggy-app/orders-save/20261229-174857-before', afterId = 'buggy-app/orders-save/20261229-174944-after';
await shot('01-overview-light-en', { lang: 'en', theme: 'light', id: before });
await shot('02-video-dark-en', { lang: 'en', theme: 'dark', id: before, tab: '^Video', after: async (p) => { await p.locator('video').first().evaluate((v) => new Promise((r) => { v.currentTime = 6.5; v.onseeked = r; })); await p.waitForTimeout(500); } });
await shot('03-network-dropdown-light-pt', { lang: 'pt-BR', theme: 'light', id: before, tab: '^Rede', after: async (p) => { await p.locator('.ntable tr.r').nth(1).click(); await p.locator('.dd-btn').click(); await p.waitForTimeout(300); } });
await shot('04-palette-dark-pt', { lang: 'pt-BR', theme: 'dark', id: before, after: async (p) => { await p.keyboard.press('Control+k'); await p.waitForTimeout(200); await p.keyboard.type('ord'); await p.waitForTimeout(300); } });
await shot('05-compare-light-en', { lang: 'en', theme: 'light', id: afterId, tab: '^Compare', after: async (p) => { await p.waitForTimeout(1200); await p.mouse.wheel(0, 500); await p.waitForTimeout(400); } });
await shot('06-scan-dark-en', { lang: 'en', theme: 'dark', id: 'buggy-app/scan/20261229-175011' });
await shot('07-live-light-en', { lang: 'en', theme: 'light', id: 'docs-site/checkout/20261229-175500' });
await shot('08-tablet-video-light-pt', { lang: 'pt-BR', theme: 'light', id: 'docs-site/home-page/20261229-172924-tablet', tab: '^V' });
await shot('09-confirm-dark-en', { lang: 'en', theme: 'dark', id: before, after: async (p) => { await p.getByRole('button', { name: 'Delete recording' }).click(); await p.waitForTimeout(250); } });
await shot('10-shots-light-en', { lang: 'en', theme: 'light', id: before, tab: '^Screenshots' });
await shot('11-narrow-dark-en', { lang: 'en', theme: 'dark', id: before, after: async (p) => { await p.setViewportSize({ width: 860, height: 900 }); await p.waitForTimeout(300); } });
await b.close();
console.log(errors.length ? errors.join('\n') : 'no page errors');
