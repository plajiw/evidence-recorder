// Conhecimento do projeto em .evrec/knowledge.json: notas, telas já inspecionadas e índice de flows.
// Project knowledge in .evrec/knowledge.json: notes, screens already inspected and flow index.
// Evita reabrir o navegador para redescobrir o que já se sabe (economia de token e tempo).
// Avoids reopening the browser to rediscover what is already known (saves tokens and time).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR, projectRoot } from './config.js';

const file = (root) => path.join(root, DIR, 'knowledge.json');
const today = () => new Date().toLocaleDateString('sv');

export function read(root = projectRoot()) {
  let k = {};
  try { k = JSON.parse(readFileSync(file(root), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return { schema: 'evrec/knowledge@1', notes: [], screens: {}, flows: {}, ...k };
}

function update(root, fn) {
  const k = read(root), r = fn(k), dest = file(root);
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(`${dest}.${process.pid}`, `${JSON.stringify(k, null, 2)}\n`);
  renameSync(`${dest}.${process.pid}`, dest); // escrita atômica / atomic write
  return r;
}

/** /users/3f2a.../edit -> /users/:id/edit */
export const routeKey = (r) => `/${String(r ?? '').replace(/^https?:\/\/[^/]+/, '').replace(/^([A-Z]:)?.*\/Git\//i, '').split(/[?#]/)[0].split('/').filter(Boolean)
  .map((p) => (/^\d+$|^[0-9a-f]{8}-[0-9a-f-]{27}$|•/i.test(p) ? ':id' : p)).join('/')}`;

/** Guarda ou atualiza uma nota; sem rota vale para o projeto todo. */
/** Saves or updates a note; without a route it applies to the whole project. */
export function addNote(root, text, { route, id } = {}) {
  const s = String(text ?? '').trim();
  if (!s) throw new Error('empty note');
  if (s.length > 600) throw new Error('note too long: up to 600 characters; split by topic');
  return update(root, (k) => {
    const target = route && route !== '*' ? routeKey(route) : null;
    const found = k.notes.find((n) => (id ? n.id === Number(id) : n.text === s && n.route === target));
    if (id && !found) throw new Error(`no note ${id}`);
    if (found) return Object.assign(found, { text: s, route: target, date: today() });
    const note = { id: Math.max(0, ...k.notes.map((n) => n.id)) + 1, route: target, text: s, date: today() };
    k.notes.push(note);
    return note;
  });
}

export const removeNote = (root, id) => update(root, (k) => { const n = k.notes.length; k.notes = k.notes.filter((x) => x.id !== Number(id)); return k.notes.length < n; });

/** Gravado pelo inspect: o que havia na tela na última visita. */
/** Saved by inspect: what was on screen on the last visit. */
export const rememberScreen = (root, route, elements) => update(root, (k) => { k.screens[routeKey(route)] = { date: today(), elements: elements.slice(0, 70) }; });

/** Gravado pelo record quando passa: flow reaproveitável, com as rotas que percorre. */
/** Saved by record when it passes: reusable flow, with the routes it visits. */
/** Só escreve quando título ou rotas mudam, para não sujar o git a cada execução. */
/** Only writes when title or routes change, so every run does not dirty git. */
export function rememberFlow(root, flowPath, { title, routes }) {
  const rel = path.relative(root, flowPath).replaceAll('\\', '/');
  const next = { title, routes: [...new Set(routes.map(routeKey))].slice(0, 12) };
  const known = read(root).flows[rel];
  if (known && known.title === next.title && JSON.stringify(known.routes) === JSON.stringify(next.routes)) return;
  update(root, (k) => { k.flows[rel] = { ...next, date: today() }; });
}

/** Texto compacto do que se sabe (geral ou de uma rota) para a IA ler antes de agir. */
/** Compact text of what is known (overall or for one route) for the AI to read before acting. */
export function brief(root = projectRoot(), route) {
  const k = read(root), r = route === undefined ? null : routeKey(route);
  const fits = (x) => !r || x === r || x.startsWith(`${r}/`) || r.startsWith(`${x}/`);
  const notes = k.notes.filter((n) => !n.route || fits(n.route)), screen = r && k.screens[r];
  const flows = Object.entries(k.flows).filter(([, x]) => !r || x.routes.includes(r));
  return [`knowledge: ${path.basename(root)}${r ? ` ${r}` : ''}`,
    ...(notes.length ? notes.map((n) => `  #${n.id} ${n.route ?? 'all'}: ${n.text}`) : ['  no notes']),
    ...(flows.length ? ['flows:', ...flows.slice(0, 12).map(([f, x]) => `  ${f}  "${x.title}" (${x.routes.join(', ')})`)] : []),
    ...(screen ? [`screen seen ${screen.date} (confirm with --dry-run):`, ...screen.elements.map((e) => `  ${e}`)]
      : r ? ['screen not inspected yet'] : Object.keys(k.screens).length ? [`inspected screens: ${Object.keys(k.screens).join(', ')}`] : []),
  ].join('\n');
}
