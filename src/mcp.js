// Servidor MCP em stdio (JSON-RPC delimitado por linha), sem dependências. Respostas curtas em texto.
// MCP server over stdio (newline-delimited JSON-RPC), no dependencies. Short text answers.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { FLOWS_DIR, projectRoot } from './config.js';

const PROTOCOL = '2025-06-18';
const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });

const TOOLS = [
  { name: 'evrec_knowledge', description: 'What is already known about the project or a route: notes, inspected screens, existing flows. Call first; it is free.',
    inputSchema: { type: 'object', properties: { route: str('route such as /orders; omit for the whole project') } } },
  { name: 'evrec_config', description: 'Project config summary (base URL, users, shortcuts, notes about access). No passwords.',
    inputSchema: { type: 'object', properties: { app: str('app name for multi-app projects') } } },
  { name: 'evrec_inspect', description: 'Open a route signed in and return elements as Playwright locators, API calls and visible defects. Use before writing a flow for an unknown screen.',
    inputSchema: { type: 'object', required: ['route'], properties: { route: str('route or URL'), user: str('user alias, or "none"'), clicks: { type: 'array', items: { type: 'string' }, description: 'button/link texts to click first (real clicks)' }, within: str('landmark role or CSS selector'), app: str('app name') } } },
  { name: 'evrec_write_flow', description: 'Write or replace .evrec/flows/<name>.flow.mjs. Code must `export default { title, run }` using the flow API (step, click, type, check, highlight, net.wait...).',
    inputSchema: { type: 'object', required: ['name', 'code'], properties: { name: str('file name without extension: letters, digits, - and _'), code: str('full module source') } } },
  { name: 'evrec_record', description: 'Run a flow and record evidence. Returns status, failed checks, automatic findings and the folder. Use dryRun first to validate selectors fast.',
    inputSchema: { type: 'object', required: ['flow'], properties: { flow: str('flow name or path'), dryRun: bool('fast run without video; saves nothing on success'), network: bool('network panel in the video (use for any bug or API change)'),
      mode: { type: 'string', enum: ['video', 'screenshots', 'both'] }, label: { type: 'string', enum: ['before', 'after'] },
      viewport: str('desktop, laptop, wide, tablet, tablet-landscape, mobile, mobile-landscape, mobile-small or WxH like 1440x900'), theme: { type: 'string', enum: ['light', 'dark'] },
      appLocale: str('language of the recorded app, e.g. en-US'), pace: { type: 'string', enum: ['fast', 'normal', 'slow'], description: 'fast when nobody watches at normal speed' },
      gif: bool('short GIF of the key moment'), lang: { type: 'string', enum: ['en', 'pt-BR'], description: 'language of on-screen texts and report: the user\'s language' }, app: str('app name'), baseURL: str('override base URL') } } },
  { name: 'evrec_scan', description: 'Open every route with every user and report problems (HTTP errors, console, raw i18n keys, broken text, endless loading, 403s). No flow needed; never clicks.',
    inputSchema: { type: 'object', properties: { users: { type: 'array', items: { type: 'string' } }, routes: { type: 'array', items: { type: 'string' } },
      viewports: { type: 'array', items: { type: 'string' }, description: 'check every route at each size' }, themes: { type: 'array', items: { type: 'string', enum: ['light', 'dark'] } }, app: str('app name') } } },
  { name: 'evrec_compare', description: 'Side-by-side video and per-step diff of the latest before/after recordings of a flow (or two folders).',
    inputSchema: { type: 'object', properties: { flow: str('flow name recorded with label before and after'), before: str('before folder'), after: str('after folder') } } },
  { name: 'evrec_export', description: 'Turn a finished recording into another video without recording again: no info strip, faster, without waits, before and after joined. The original is kept.',
    inputSchema: { type: 'object', required: ['recording'], properties: { recording: str('recording folder, or flow name for the latest one'), speed: { type: 'number', enum: [1, 1.25, 1.5, 1.75, 2] },
      cutWaits: bool('shorten loading and still parts'), joined: bool('one video: the before, then the after'), strip: bool('keep the info strip (default: removed)') } } },
  { name: 'evrec_before_after', description: 'Fix already in the code: records the after, swaps only the listed fix files back to the git version, records the before, restores and verifies by hash, compares. Never copy the project, stash or checkout. Without files it lists what differs.',
    inputSchema: { type: 'object', required: ['flow'], properties: { flow: str('flow name or path'), files: { type: 'array', items: { type: 'string' }, description: 'fix files only' }, ref: str('git version for the before (default HEAD)'),
      withNotes: bool('keep drawn texts'), network: bool('network panel'), lang: { type: 'string', enum: ['en', 'pt-BR'] } } } },
  { name: 'evrec_restore', description: 'Undo a pending before-after swap (normally automatic).', inputSchema: { type: 'object', properties: {} } },
  { name: 'evrec_note', description: 'Save a fact for next time (access quirks, data needed, known noise). Up to 600 characters.',
    inputSchema: { type: 'object', required: ['text'], properties: { text: str('the note'), route: str('route it applies to; omit for the whole project') } } },
  { name: 'evrec_studio', description: 'Start (or reuse) the local studio to watch and review recordings; returns its URL.',
    inputSchema: { type: 'object', properties: { open: bool('also open it in the browser') } } },
];

/** Executa uma ferramenta e devolve texto. */
/** Runs a tool and returns text. */
async function call(name, a = {}) {
  const root = projectRoot();
  switch (name) {
    case 'evrec_knowledge': return (await import('./knowledge.js')).brief(root, a.route);
    case 'evrec_config': return JSON.stringify(await (await import('./inspect.js')).describeConfig({ root, app: a.app }), null, 1);
    case 'evrec_inspect': return (await (await import('./inspect.js')).inspect(a.route, { root, user: a.user, clicks: a.clicks, within: a.within, app: a.app })).text;
    case 'evrec_write_flow': {
      if (!/^[\w-]{1,60}$/.test(a.name ?? '')) throw new Error('invalid name');
      if (!/export\s+default/.test(a.code ?? '')) throw new Error('code must export default { title, run }');
      const file = path.join(root, FLOWS_DIR, `${a.name}.flow.mjs`);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, a.code);
      return `wrote ${path.relative(root, file).replaceAll('\\', '/')}`;
    }
    case 'evrec_record': {
      const { record, resolveFlow } = await import('./index.js');
      return (await record(resolveFlow(a.flow, root), { dryRun: a.dryRun, network: a.network, mode: a.mode, label: a.label, viewport: a.viewport, theme: a.theme, appLocale: a.appLocale, pace: a.pace, gif: a.gif, lang: a.lang, app: a.app, baseURL: a.baseURL })).text;
    }
    case 'evrec_scan': return (await (await import('./scan.js')).scan({ root, users: a.users, routes: a.routes, viewports: a.viewports, themes: a.themes, app: a.app })).text;
    case 'evrec_compare': return (await (await import('./compare.js')).compare(a.before ?? a.flow, a.after, { root })).text;
    case 'evrec_export': {
      const r = await (await import('./export.js')).exportVideo(a.recording, { speed: a.speed, cutWaits: a.cutWaits, joined: a.joined, strip: a.strip, root });
      return `video: ${r.file} (${r.mb} MB)`;
    }
    case 'evrec_before_after': {
      const { resolveFlow } = await import('./index.js');
      const lines = [];
      const r = await (await import('./beforeAfter.js')).beforeAfter(resolveFlow(a.flow, root), { root, files: a.files, ref: a.ref, withNotes: a.withNotes, network: a.network, lang: a.lang, log: (m) => lines.push(m.split('\n')[0]) });
      return [...lines, r.text, `exit: ${r.code}`].join('\n');
    }
    case 'evrec_restore': return (await import('./swap.js')).restoreAll({ root }).text;
    case 'evrec_note': { const n = (await import('./knowledge.js')).addNote(root, a.text, { route: a.route }); return `saved #${n.id} ${n.route ?? 'all'}: ${n.text}`; }
    case 'evrec_studio': { const r = await (await import('./studio/server.js')).studio({ open: a.open, root }); return `studio: ${r.url}`; }
    default: throw new Error(`unknown tool ${name}`);
  }
}

/** Laço do servidor: lê uma mensagem por linha, responde no stdout; logs vão para o stderr. */
/** Server loop: reads one message per line, answers on stdout; logs go to stderr. */
export async function serve({ input = process.stdin, output = process.stdout } = {}) {
  const send = (msg) => output.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  const { version } = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const rl = createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: 'parse error' } }); continue; }
    const { id, method, params } = msg;
    if (method === 'tools/call') (await import('./swap.js')).recoverPending({ log: (m) => process.stderr.write(`${m}\n`) });
    if (id === undefined) continue; // notificação / notification
    try {
      if (method === 'initialize') {
        send({ id, result: { protocolVersion: params?.protocolVersion ?? PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'evidence-recorder', version },
          instructions: 'Call evrec_knowledge first. Inspect only unknown screens. Write a flow, record it with dryRun until it passes, then record. Report app failures as findings.' } });
      } else if (method === 'ping') send({ id, result: {} });
      else if (method === 'tools/list') send({ id, result: { tools: TOOLS } });
      else if (method === 'tools/call') {
        // execução em paralelo: o laço segue lendo / runs concurrently: the loop keeps reading
        call(params.name, params.arguments).then((text) => send({ id, result: { content: [{ type: 'text', text }] } }))
          .catch((e) => send({ id, result: { content: [{ type: 'text', text: `error: ${e.message.split('\n').slice(0, 6).join('\n')}` }], isError: true } }));
      } else send({ id, error: { code: -32601, message: `method not found: ${method}` } });
    } catch (e) { send({ id, error: { code: -32603, message: e.message } }); }
  }
}
