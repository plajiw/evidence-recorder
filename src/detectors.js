// Detectores: apontam defeitos que o flow não procurava (rede, console, tela).
// Detectors: point out defects the flow was not looking for (network, console, screen).
import { t } from './i18n.js';
import { inspectPage, selectorsFor } from './screen.js';

export class Detectors {
  /**
   * @param {import('playwright-core').Page} page
   * @param {{ config?: { slowMs?: number, loadingS?: number, errorSelectors?: string, loadingSelectors?: string, ignore?: RegExp[], unlabeled?: boolean },
   *   now: () => number, step: () => string|null, onFind?: Function }} options
   */
  constructor(page, { config = {}, now, step, onFind = () => {} }) {
    Object.assign(this, { page, now, step, onFind, findings: [], slowMs: config.slowMs ?? 2000, loadingS: config.loadingS ?? 5, unlabeledOn: config.unlabeled ?? false });
    this.ignore = config.ignore ?? [];
    this.selectors = selectorsFor(config);
  }

  /** Registra um achado uma vez só; `severity`: error | warning. */
  /** Records a finding only once; `severity`: error | warning. */
  add(type, severity, text) {
    if (this.stopped || this.ignore.some((r) => r.test(text)) || this.findings.some((f) => f.type === type && f.text === text)) return;
    this.findings.push({ type, severity, text, t: this.now(), step: this.step(), ...(this.size && { size: this.size }) });
    this.onFind();
  }

  request(r) {
    const target = `${r.method} ${new URL(r.url).pathname}`;
    if (r.status >= 400) this.add('http', r.status >= 500 ? 'error' : 'warning', t('finding.http', { status: r.status, target }));
    else if (r.failure && r.failure !== 'canceled') this.add('http', 'error', t('finding.netFail', { target, err: r.failure }));
    else if (r.ms > this.slowMs && r.type !== 'eventsource') this.add('slow', 'warning', t('finding.slow', { target, s: (r.ms / 1000).toFixed(1) }));
  }

  console(text, exception) {
    if (/^Failed to load resource/.test(text)) return; // a rede já apontou / network already reported it
    this.add(exception ? 'exception' : 'console', exception ? 'error' : 'warning', text.split('\n')[0].slice(0, 200));
  }

  /** Aplica o resultado de inspectPage; usado ao vivo e pelo scan. */
  /** Applies an inspectPage result; used live and by scan. */
  screen(v, rawPath) {
    const path = this.size ? `${rawPath} @ ${this.size}` : rawPath; // o mesmo defeito em tamanhos diferentes conta separado / per size
    v.errors.forEach((x) => this.add('message', 'error', t('finding.message', { text: x })));
    v.broken.forEach((x) => this.add('text', 'error', t('finding.broken', { text: x })));
    v.keys.forEach((x) => this.add('i18n', 'warning', t('finding.i18n', { text: x })));
    v.images.forEach((x) => this.add('image', 'warning', t('finding.image', { src: x })));
    if (v.overflow) this.add('layout', 'warning', t('finding.overflow', { path }));
    if (this.unlabeledOn && v.unlabeled) this.add('a11y', 'warning', `${v.unlabeled} control(s) without accessible name at ${path}`);
  }

  start() {
    let busy = false, loadingSince = null, warnedStep;
    this.timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      const v = await this.page.evaluate(inspectPage, this.selectors).catch(() => null); // navegação no meio / mid navigation
      busy = false;
      if (!v || this.stopped) return;
      this.screen(v, new URL(this.page.url()).pathname);
      if (!v.loading) loadingSince = null;
      else if ((loadingSince ??= this.now()) + this.loadingS < this.now() && warnedStep !== this.step()) {
        warnedStep = this.step();
        this.add('loading', 'warning', t('finding.loading', { s: this.loadingS, where: warnedStep ? ` ("${warnedStep}")` : '' }));
      }
    }, 500);
  }

  stop() { this.stopped = true; clearInterval(this.timer); }
}
