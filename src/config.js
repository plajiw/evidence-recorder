// Projeto, configuração (com aliases em pt-BR) e pasta de saída.
// Project, configuration (with pt-BR aliases) and output folder.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setLocale, t } from './i18n.js';

export const HOME = path.join(homedir(), '.evrec');
const GLOBAL = path.join(HOME, 'config.json');

const git = (cwd, ...args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true });

/** Raiz do projeto: a pasta mais próxima com .evrec/, senão o topo do git, senão a pasta atual. */
/** Project root: the nearest folder with .evrec/, else the git top level, else the current folder. */
export function projectRoot(cwd = process.cwd()) {
  const r = git(cwd, 'rev-parse', '--show-toplevel');
  const top = r.status === 0 ? path.resolve(r.stdout.trim()) : null;
  for (let d = path.resolve(cwd); ; d = path.dirname(d)) {
    if (path.basename(d) !== '.evrec' && existsSync(path.join(d, '.evrec'))) return d;
    if (d === top || path.dirname(d) === d) break;
  }
  return top ?? path.resolve(cwd);
}
export const isGitRepo = (root) => git(root, 'rev-parse', '--show-toplevel').status === 0;
export const gitIgnores = (root, file) => git(root, 'check-ignore', '-q', file).status === 0;
export { git };

// ---------- config global (por máquina) / global config (per machine) ----------
export function readGlobal() {
  try { return JSON.parse(readFileSync(GLOBAL, 'utf8')); } catch { return {}; }
}
export function writeGlobal(changes) {
  const next = { ...readGlobal(), ...changes };
  for (const [k, v] of Object.entries(next)) if (v === null || v === '') delete next[k];
  mkdirSync(HOME, { recursive: true });
  writeFileSync(GLOBAL, JSON.stringify(next, null, 2));
  return next;
}

// ---------- config do projeto / project config ----------
/**
 * Estrutura no projeto: .evrec/config.mjs (versionável, sem senhas), .evrec/config.local.mjs (senhas, ignorado),
 * .evrec/flows/*.flow.mjs, .evrec/knowledge.json e .evrec/evidence/ (ignorado). O último da lista é o perfil legado.
 * Project layout: .evrec/config.mjs (trackable, no secrets), .evrec/config.local.mjs (secrets, ignored),
 * .evrec/flows/*.flow.mjs, .evrec/knowledge.json and .evrec/evidence/ (ignored). The last entry is the legacy profile.
 */
export const DIR = '.evrec';
export const CONFIG_FILES = ['.evrec/config.mjs', 'evrec.config.mjs', '.claude/devtools-recorder.config.mjs'];
export const LOCAL_CONFIG = '.evrec/config.local.mjs';
export const FLOWS_DIR = '.evrec/flows';

/** Mescla em profundidade dois níveis (users, apps), o suficiente para o arquivo local de senhas. */
/** Merges two levels deep (users, apps), enough for the local secrets file. */
function merge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof RegExp) && typeof v !== 'function' && a?.[k] && typeof a[k] === 'object'
      ? merge(a[k], v) : v;
  }
  return out;
}

const ALIASES = {
  base: 'baseURL', usuarios: 'users', usuarioPadrao: 'defaultUser', instrucoes: 'notes', urlLogin: 'loginUrl',
  entrar: 'login', depoisDeEntrar: 'afterLogin', sessao: 'manualSession', ignorarRede: 'ignoreNetwork', contexto: 'context',
  rotas: 'routes', borrar: 'blur', atalhos: 'shortcuts', versao: 'versionUrl', sentinelas: 'sentinels', appPadrao: 'defaultApp',
  cacheLogin: 'cacheLogin', idioma: 'locale',
};
const SENTINEL_ALIASES = { lentaMs: 'slowMs', carregandoS: 'loadingS', seletoresErro: 'errorSelectors', ignorar: 'ignore' };
const CRED_ALIASES = { senha: 'password', usuario: 'email', login: 'email' };

const rename = (obj, map) => (obj && typeof obj === 'object' && !Array.isArray(obj)
  ? Object.fromEntries(Object.entries(obj).map(([k, v]) => [map[k] ?? k, v])) : obj);

/** Normaliza uma config (ou app) com nomes em pt-BR para os nomes em inglês. */
/** Normalizes a config (or app) written with pt-BR names to the English names. */
export function normalize(raw = {}) {
  const c = rename(raw, ALIASES);
  if (c.users) c.users = Object.fromEntries(Object.entries(c.users).map(([k, v]) => [k, rename(v, CRED_ALIASES)]));
  if (c.sentinels && typeof c.sentinels === 'object') c.sentinels = rename(c.sentinels, SENTINEL_ALIASES);
  if (c.apps) c.apps = Object.fromEntries(Object.entries(c.apps).map(([k, v]) => [k, normalize(v)]));
  return c;
}

/**
 * Carrega a config do projeto e escolhe o app. O que está fora de `apps` vale para todos.
 * Loads the project config and picks the app. Whatever is outside `apps` applies to all.
 */
export async function loadConfig({ root = projectRoot(), app } = {}) {
  const file = CONFIG_FILES.map((f) => path.join(root, f)).find(existsSync) ?? null;
  const load = async (f) => (f && existsSync(f) ? (await import(pathToFileURL(f).href)).default ?? {} : {});
  const raw = merge(normalize(await load(file)), normalize(await load(path.join(root, LOCAL_CONFIG))));
  const { apps, defaultApp, ...shared } = raw;
  const name = app ?? defaultApp;
  if (name && !apps?.[name]) throw new Error(t('config.unknownApp', { app: name, list: Object.keys(apps ?? {}).join(', ') || '-' }));
  const config = { ...shared, ...(name ? apps[name] : {}), app: name ?? null, apps: Object.keys(apps ?? {}), file, root };
  setLocale(process.env.EVREC_LANG ?? config.locale ?? readGlobal().locale ?? 'en');
  return config;
}

// ---------- saída / output ----------
/**
 * Pasta das evidências deste projeto: `output` global + nome do projeto; senão .evrec/evidence se o git a ignora;
 * senão ~/evrec-evidence/<projeto>. Nunca cria arquivo versionável sem querer.
 * Evidence folder for this project: global `output` + project name; else .evrec/evidence if git ignores it;
 * else ~/evrec-evidence/<project>. Never creates a trackable file by accident.
 */
export function outputDir(root = projectRoot()) {
  const name = path.basename(root);
  const output = process.env.EVREC_OUTPUT ?? readGlobal().output;
  if (output) return path.join(path.resolve(output), name);
  const local = path.join(root, '.evrec', 'evidence');
  if (!isGitRepo(root) || gitIgnores(root, path.join(local, 'x'))) return local;
  return path.join(homedir(), 'evrec-evidence', name);
}

/** Pasta que agrupa vários projetos (para o estúdio listar todos), ou null. */
/** Folder that groups several projects (so the studio lists them all), or null. */
export function projectsDir(root = projectRoot()) {
  const out = outputDir(root);
  return out === path.join(root, '.evrec', 'evidence') ? null : path.dirname(out);
}

/** Git Bash no Windows transforma "/rota" em "C:/Program Files/Git/rota"; desfaz isso. */
/** Git Bash on Windows turns "/route" into "C:/Program Files/Git/route"; undo that. */
export const cleanRoute = (r) => (/^https?:/.test(r ?? '') ? r : `/${String(r ?? '').replace(/^([A-Z]:)?.*\/Git\//i, '').replace(/^\//, '')}`);

export const LOCAL = /^https?:\/\/([\w-]+\.)?(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/;
export const isLocal = (url) => LOCAL.test(url);

/** Hora local em ISO sem fuso, para nomes de pasta e textos. */
/** Local time in ISO without zone, for folder names and texts. */
export const localIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19);
export const stamp = () => localIso().replace(/[-:]/g, '').replace('T', '-');
export const slug = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 50);
