// Leitura da tela: elementos com locator pronto (barato em token) e sinais visíveis de defeito.
// Screen reading: elements with ready locators (cheap in tokens) and visible defect signals.

const ROLES = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'spinbutton', 'slider', 'tab',
  'menuitem', 'treeitem', 'option', 'heading', 'dialog', 'alertdialog', 'alert']);
const LANDMARKS = /^(alertdialog|dialog|main|navigation|banner|table|form|region|menu|listbox|tabpanel|complementary|contentinfo)$/;

/**
 * Lista curta de elementos já como locator do Playwright. Sem `within`, foca no modal aberto, senão no main.
 * Short list of elements as Playwright locators. Without `within`, focuses on the open dialog, else on main.
 */
export async function summarizeScreen(page, { within, max = 60 } = {}) {
  let note = null;
  if (!within) {
    for (const role of ['alertdialog', 'dialog', 'main']) if (await page.getByRole(role).first().isVisible().catch(() => false)) { within = role; break; }
    if (within) note = `(only ${within}; use --within navigation|<css> or --full for other areas)`;
  }
  const root = within ? (LANDMARKS.test(within) ? page.getByRole(within) : page.locator(within)).first() : page.locator('body');
  const tree = await root.ariaSnapshot({ timeout: 5000 });
  const seen = new Map();
  let rows = 0;
  for (const line of tree.split('\n')) {
    const m = /^\s*- '?([a-z]+)(?: "((?:[^"\\]|\\.)*)")?([^:]*)/.exec(line);
    if (!m) continue;
    const [, role, raw, state] = m;
    if (role === 'row') rows += 1;
    if (!ROLES.has(role) || (!raw && !['dialog', 'textbox', 'combobox'].includes(role))) continue;
    const name = raw?.replace(/\\(.)/g, '$1');
    const key = name ? `getByRole('${role}', { name: ${JSON.stringify(name).replace(/^"|"$/g, "'").replace(/\\"/g, '"')}${name.length < 4 ? ', exact: true' : ''} })` : `getByRole('${role}')`;
    const v = seen.get(key) ?? { n: 0, state: /\[(disabled|checked|expanded|selected|level=\d)/.exec(state)?.[1] };
    v.n += 1;
    seen.set(key, v);
  }
  const list = [...seen].map(([k, v]) => k + (v.state ? `  [${v.state}]` : '') + (v.n > 1 ? `  x${v.n}` : ''));
  return [...(note ? [note] : []), ...list.slice(0, max), ...(list.length > max ? [`... ${list.length - max} more; use --within or --full`] : []),
    ...(rows ? [`table: ${rows} rows (header included)`] : [])];
}

/** Roda dentro da página: procura sinais visíveis de defeito. Precisa ser autocontida. */
/** Runs inside the page: looks for visible defect signals. Must be self-contained. */
export function inspectPage({ errorSelectors, loadingSelectors }) {
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false; };
  const text = (e) => e.innerText?.trim().replace(/\s+/g, ' ').slice(0, 160);
  const all = (s) => { try { return [...document.querySelectorAll(s)].filter(visible); } catch { return []; } };
  const broken = new Set(), keys = new Set();
  const check = (raw) => {
    const s = raw.trim();
    if (!s || s.length > 400) return;
    if (/\bundefined\b|\[object \w+\]|(^|[\s:(])NaN($|[\s%.,)])|\bInvalid Date\b|\{\{\s*[\w.]+\s*\}\}|\$\{[\w.]+\}/.test(s) || s === 'null') broken.add(s.slice(0, 120));
    // chave de tradução crua: ns:key.sub, a.b.c ou algoCamel.outro; fora domínios, arquivos e versões
    // raw translation key: ns:key.sub, a.b.c or someCamel.other; excluding domains, files and versions
    const parts = s.replace(/^[\w-]+:/, '').split('.');
    if (/^(?:[a-z][\w-]*:)?[a-z][\w-]*(?:\.[a-zA-Z][\w-]*)+$/.test(s) && (/^[\w-]+:/.test(s) || parts.length >= 3 || parts.some((p) => /[a-z][A-Z]/.test(p)))
      && !/\.(com|br|net|org|io|dev|gov|local|live|app|test|pdf|csv|xlsx?|png|jpe?g|svg|json|xml|zip|txt|js|ts|py|md)$/i.test(s)) keys.add(s);
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const p = n.parentElement;
    if (n.data.trim() && p && !p.closest('script,style,noscript,pre,code,textarea,[contenteditable=true],[data-evrec-ignore]') && visible(p)) check(n.data);
  }
  for (const e of all('input[placeholder],textarea[placeholder]')) check(e.placeholder);
  // botão só com ícone e sem nome acessível: leitor de tela e testes não o encontram
  // icon-only button without an accessible name: screen readers and tests cannot find it
  const unlabeled = all('button, [role=button], a[href]').filter((b) => !(b.getAttribute('aria-label') || b.getAttribute('aria-labelledby') || b.title || b.innerText.trim()
    || b.querySelector('img[alt]:not([alt=""])'))).length;
  return {
    errors: [...new Set(all(errorSelectors).map(text).filter(Boolean))],
    loading: all(loadingSelectors).length > 0,
    broken: [...broken], keys: [...keys], unlabeled,
    images: [...document.images].filter((i) => i.complete && !i.naturalWidth && i.currentSrc && visible(i)).map((i) => i.currentSrc.split('?')[0].slice(-80)),
    overflow: document.documentElement.scrollWidth > innerWidth + 4,
    empty: (document.querySelector('main') ?? document.body).innerText.trim().length < 3,
  };
}

export const SELECTORS = {
  errorSelectors: '[data-sonner-toast][data-type=error], .toast-error, .Toastify__toast--error, .MuiAlert-standardError, .MuiAlert-filledError, .ant-message-error, .ant-alert-error, .alert-danger, .chakra-alert[data-status=error], .p-toast-message-error, [data-evrec-error]',
  loadingSelectors: '[aria-busy=true], [role=progressbar]:not([aria-valuenow]), .animate-spin, .animate-pulse, .spinner, .skeleton, .MuiCircularProgress-root, .MuiSkeleton-root, .ant-spin-spinning, .ant-skeleton, [data-evrec-loading]',
};

/** Junta os seletores padrão com os extras da config. */
/** Merges default selectors with extra ones from the config. */
export const selectorsFor = (extra = {}) => ({
  errorSelectors: [SELECTORS.errorSelectors, extra.errorSelectors].filter(Boolean).join(', '),
  loadingSelectors: [SELECTORS.loadingSelectors, extra.loadingSelectors].filter(Boolean).join(', '),
});
