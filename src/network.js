// Captura de rede pelo protocolo do DevTools (mesma fonte da aba Network): HTTP, WebSocket e SSE.
// Network capture through the DevTools protocol (same source as the Network tab): HTTP, WebSocket and SSE.
import { mask, maskUrl } from './mask.js';

const LIMIT = 6000;
const TYPES = new Set(['XHR', 'Fetch', 'EventSource', 'WebSocket', 'Document']);
// hot reload de Vite, Next e webpack não interessa à evidência / dev hot reload is not evidence
const HMR = /^wss?:\/\/[^/]+\/(\?token=[\w-]+$|_next\/webpack-hmr)|\/@vite|\/__vite|sockjs-node|\/__webpack_hmr/;
const cut = (t) => (t.length > LIMIT ? `${t.slice(0, LIMIT)}\n... (truncated)` : t);

/** Resposta sem content-type chega em base64 mesmo sendo texto. */
/** A response without content-type arrives as base64 even when it is text. */
function asText(base64) {
  try {
    const s = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(base64, 'base64'));
    return /[\u0000-\u0008]/.test(s) ? '(binary)' : s;
  } catch { return '(binary)'; }
}

export class Network {
  /**
   * @param {{ filter?: RegExp, ignore?: RegExp, onChange?: Function, onDone?: Function, hide?: (s: string) => string }} options
   */
  constructor({ filter, ignore, onChange = () => {}, onDone = () => {}, hide = (s) => s } = {}) {
    Object.assign(this, { filter, ignore, onChange, onDone, hide });
    this.items = new Map();
    this.focus = null;
    this.t0 = Date.now();
  }

  async attach(cdp) {
    this.cdp = cdp;
    const on = (name, fn) => cdp.on(`Network.${name}`, (e) => {
      const r = this.items.get(e.requestId);
      if (r || name === 'requestWillBeSent' || name === 'webSocketCreated') { fn(e, r); this.onChange(); }
    });
    on('requestWillBeSent', (e) => {
      if (e.request.method === 'OPTIONS') return;
      this.create(e.requestId, e.request.url, e.type, { method: e.request.method, start: e.timestamp, payload: cut(this.hide(mask(e.request.postData))) });
    });
    on('responseReceived', (e, r) => {
      r.status = e.response.status;
      if (!/event-stream/.test(e.response.mimeType)) return;
      r.type = 'eventsource';
      r.open = true;
      // sem isto os pedaços de um fetch em streaming chegam vazios / without this, streamed fetch chunks arrive empty
      cdp.send('Network.streamResourceContent', { requestId: e.requestId }).then((x) => this.chunk(r, x.bufferedData)).catch(() => {});
    });
    on('dataReceived', (e, r) => {
      r.size += e.dataLength;
      if (r.type === 'eventsource') this.chunk(r, e.data);
    });
    on('loadingFinished', (e, r) => {
      this.close(r, e.timestamp);
      if (r.type === 'eventsource' || r.type === 'document') return;
      r.reading = cdp.send('Network.getResponseBody', { requestId: e.requestId })
        .then((b) => { r.response = cut(this.hide(mask(b.base64Encoded ? asText(b.body) : b.body))); this.onChange(); }).catch(() => {});
    });
    on('loadingFailed', (e, r) => { r.failure = e.canceled ? 'canceled' : e.errorText; this.close(r, e.timestamp); });
    on('webSocketCreated', (e) => this.create(e.requestId, e.url, 'WebSocket', { method: 'GET', open: true }));
    on('webSocketHandshakeResponseReceived', (e, r) => { r.status = e.response.status; });
    on('webSocketFrameSent', (e, r) => this.message(r, 'out', e.response));
    on('webSocketFrameReceived', (e, r) => this.message(r, 'in', e.response));
    on('webSocketFrameError', (e, r) => { r.failure = e.errorMessage; });
    on('webSocketClosed', (e, r) => { r.open = false; });
    await cdp.send('Network.enable');
  }

  create(id, url, type, data) {
    if (!TYPES.has(type) || HMR.test(url) || this.ignore?.test(url) || /^(data|blob|chrome-extension):/.test(url)) return;
    if (this.filter && !this.filter.test(url)) return;
    this.items.set(id, { n: this.items.size + 1, t: this.now(), url: this.hide(maskUrl(url)), type: type.toLowerCase(),
      status: null, size: 0, ms: null, messages: [], payload: '', response: '', ...data });
  }

  now() { return Math.max(0, (Date.now() - this.t0) / 1000); }

  close(r, end) {
    r.open = false;
    if (r.start) r.ms = Math.round((end - r.start) * 1000);
    this.onDone(r);
  }

  message(r, direction, frame) {
    const data = frame.opcode === 1 ? this.hide(mask(frame.payloadData)) : '(binary)';
    r.messages.push({ t: this.now(), direction, data: cut(data) });
  }

  chunk(r, base64) {
    if (!base64) return;
    r.rest = Buffer.concat([r.rest ?? Buffer.alloc(0), Buffer.from(base64, 'base64')]);
    const text = r.rest.toString('utf8').replace(/\r\n/g, '\n');
    const end = text.lastIndexOf('\n\n');
    if (end < 0) return;
    r.rest = Buffer.from(text.slice(end + 2));
    for (const block of text.slice(0, end).split('\n\n')) {
      const field = (n) => block.split('\n').filter((l) => l.startsWith(`${n}:`)).map((l) => l.slice(n.length + 1).trim()).join('\n');
      const data = field('data');
      if (data || field('event')) r.messages.push({ t: this.now(), direction: 'in', event: field('event') || 'message', data: cut(this.hide(mask(data))) });
    }
    this.onChange();
  }

  /** Item em destaque: o fixado pelo flow, senão o último erro, senão o mais recente. */
  /** Highlighted item: the one pinned by the flow, else the last error, else the latest. */
  highlighted() {
    const list = [...this.items.values()].filter((r) => r.type !== 'document');
    return (this.focus && list.findLast((r) => this.focus.test(r.url)))
      || list.findLast((r) => r.status >= 400 || (r.failure && r.failure !== 'canceled')) || list.at(-1);
  }

  list() { return [...this.items.values()].map(({ rest, reading, start, ...r }) => r); }

  async settle() { await Promise.all([...this.items.values()].map((r) => r.reading)); }
}

export const isError = (r) => r.status >= 400 || (r.failure && r.failure !== 'canceled');
