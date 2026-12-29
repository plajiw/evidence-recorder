// Camada visual sobre a página gravada: cursor, clique, capítulo, legenda e destaque. Roda dentro da página.
// Visual layer over the recorded page: cursor, click, chapter, caption and highlight. Runs inside the page.

/** Instala `window.__evrec`. Não recebe eventos, não ganha foco e fica fora da árvore de acessibilidade. */
/** Installs `window.__evrec`. Takes no events, never gets focus and stays out of the accessibility tree. */
export function overlay() {
  if (window !== top || window.__evrec) return;
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('data-evrec-ignore', '');
  host.popover = 'manual'; // "top layer": acima de <dialog> e de qualquer z-index / above <dialog> and any z-index
  host.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:none;overflow:hidden;pointer-events:none;z-index:2147483647';
  const root = host.attachShadow({ mode: 'closed' });
  const FONT = 'font-family:Inter,"Segoe UI",system-ui,-apple-system,sans-serif;';
  const add = (css, text) => {
    const e = document.createElement('div');
    e.style.cssText = `box-sizing:border-box;${FONT}${css}`;
    if (text) e.textContent = text;
    root.append(e);
    return e;
  };
  const cursor = add('position:absolute;left:-8px;top:-8px;width:16px;height:16px;border-radius:50%;background:rgba(15,23,42,.35);border:2px solid #fff;box-shadow:0 0 0 1px rgba(15,23,42,.5);opacity:0;transition:transform .22s ease-out;z-index:3');
  const move = (e) => { cursor.style.opacity = '1'; cursor.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; };
  addEventListener('pointermove', move, true);
  addEventListener('pointerdown', (e) => {
    move(e);
    const ring = add(`position:absolute;left:${e.clientX - 20}px;top:${e.clientY - 20}px;width:40px;height:40px;border-radius:50%;border:2px solid #2563eb;z-index:3`);
    ring.animate([{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1.25)', opacity: 0 }], 600).onfinish = () => ring.remove();
  }, true);

  const raise = () => { // reabrir coloca a camada acima de um modal aberto depois / reopening puts it above a later modal
    if (!host.isConnected) document.documentElement.append(host);
    try { host.hidePopover(); } catch { /* fechada / closed */ }
    try { host.showPopover(); } catch { /* sem popover: vale o z-index / no popover: z-index applies */ }
  };
  const TONES = { info: '#1d4ed8', error: '#b91c1c', ok: '#15803d' };
  let card, caption, marks = [];
  window.__evrec = {
    chapter(text, detail) {
      card?.remove();
      card = null;
      if (!text) return;
      raise();
      card = add('position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:64px;text-align:center;background:rgba(15,23,42,.9);color:#fff;font-size:36px;line-height:1.25;font-weight:600;letter-spacing:-.01em;z-index:4', text);
      if (detail) {
        const d = document.createElement('div');
        d.style.cssText = 'font-size:19px;font-weight:400;color:#cbd5e1;max-width:820px';
        d.textContent = detail;
        card.append(d);
      }
      card.animate([{ opacity: 0 }, { opacity: 1 }], 220);
    },
    caption(text) {
      caption?.remove();
      caption = null;
      if (!text) return;
      raise();
      caption = add('position:absolute;left:50%;bottom:24px;transform:translateX(-50%);max-width:80%;padding:9px 16px;border-radius:6px;background:rgba(15,23,42,.92);color:#fff;font-size:19px;line-height:1.35;text-align:center;z-index:2', text);
    },
    highlight(box, text, tone) {
      this.clear();
      raise();
      const color = TONES[tone] ?? TONES.info, m = 6, W = innerWidth, H = innerHeight;
      const x = Math.max(3, box.x - m), y = Math.max(3, box.y - m);
      const w = Math.min(W - 3, box.x + box.width + m) - x, h = Math.min(H - 3, box.y + box.height + m) - y;
      const frame = add(`position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;border:3px solid ${color};border-radius:6px;box-shadow:0 0 0 9999px rgba(15,23,42,.3);z-index:1`);
      const label = add(`position:absolute;max-width:min(520px,80vw);padding:7px 12px;border-radius:6px;background:${color};color:#fff;font-size:18px;font-weight:600;line-height:1.3;box-shadow:0 4px 14px rgba(0,0,0,.3);z-index:2`, text);
      const r = label.getBoundingClientRect();
      const below = y + h + 10 + r.height < H - 4, above = y - 10 - r.height > 4;
      label.style.top = `${below ? y + h + 10 : above ? y - 10 - r.height : y + 12}px`;
      label.style.left = `${Math.max(8, Math.min(below || above ? x : x + 12, W - r.width - 8))}px`;
      marks = [frame, label];
    },
    hide(yes) { host.style.visibility = yes ? 'hidden' : ''; },
    clear() { marks.forEach((e) => e.remove()); marks = []; },
  };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', raise) : raise();
}

/**
 * Esconde dados pessoais sem alterar o conteúdo: texto via CSS Highlight, campos e seletores via blur.
 * Aplica antes de cada pintura, para o dado não aparecer nem por um quadro.
 * Hides personal data without changing content: text via CSS Highlight, fields and selectors via blur.
 * Applied before each paint, so the data never shows even for one frame.
 */
export function blurLayer({ patterns, selectors }) {
  if (window.__evrecBlur) return;
  window.__evrecBlur = true;
  const rules = patterns.map((p) => new RegExp(p, 'g'));
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`::highlight(evrec-hidden){color:transparent;background-color:#94a3b8}${selectors.map((s) => `${s}{filter:blur(7px)!important}`).join('')}`);
  const mark = new Highlight();
  CSS.highlights.set('evrec-hidden', mark);
  const apply = () => {
    if (!document.body) return;
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    mark.clear();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) for (const r of rules) for (const m of n.data.matchAll(new RegExp(r, 'g'))) {
      const range = new Range();
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      mark.add(range);
    }
    for (const c of document.querySelectorAll('input:not([type=password]), textarea')) {
      const hit = rules.some((r) => { r.lastIndex = 0; return r.test(c.value); });
      if (hit) { c.style.filter = 'blur(7px)'; c.dataset.evrecHidden = ''; } else if ('evrecHidden' in c.dataset) { c.style.filter = ''; delete c.dataset.evrecHidden; }
    }
  };
  apply();
  new MutationObserver(apply).observe(document, { childList: true, subtree: true, characterData: true });
  addEventListener('input', apply, true);
  setInterval(apply, 250); // valor trocado por código não gera mutação / values set by code fire no mutation
}
