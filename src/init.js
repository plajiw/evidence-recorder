// Cria .evrec/ no projeto, descobrindo URL e tipo de login pelo próprio projeto. Não mexe no .gitignore da raiz.
// Creates .evrec/ in the project, discovering URL and login type from the project itself. Never edits the root .gitignore.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DIR, FLOWS_DIR, LOCAL_CONFIG, projectRoot } from './config.js';

const PORTS = [['vite', 5173], ['next', 3000], ['react-scripts', 3000], ['nuxt', 3000], ['@angular/core', 4200], ['astro', 4321], ['@remix-run/dev', 3000],
  ['@sveltejs/kit', 5173], ['gatsby', 8000], ['vue-cli-service', 8080], ['webpack-dev-server', 8080], ['parcel', 1234]];
const AUTH = [['keycloak-js', 'Keycloak'], ['oidc-client-ts', 'OIDC'], ['react-oidc-context', 'OIDC'], ['next-auth', 'NextAuth'], ['@auth0/', 'Auth0'],
  ['aws-amplify', 'Cognito'], ['firebase', 'Firebase'], ['@clerk/', 'Clerk'], ['@supabase/', 'Supabase'], ['@azure/msal', 'Microsoft Entra']];

const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

/** Procura package.json na raiz e em pastas comuns de monorepo (frontend, web, apps/*, packages/*). */
/** Looks for package.json at the root and in common monorepo folders (frontend, web, apps/*, packages/*). */
function packages(root) {
  const dirs = ['.', 'frontend', 'web', 'client', 'app', 'ui'];
  for (const group of ['apps', 'packages']) {
    try { dirs.push(...readdirSync(path.join(root, group), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `${group}/${d.name}`)); } catch { /* sem a pasta / no folder */ }
  }
  return dirs.map((d) => ({ dir: d, pkg: readJson(path.join(root, d, 'package.json')) })).filter((x) => x.pkg);
}

/** Descobre URL de desenvolvimento e provedor de login; tudo é palpite revisável. */
/** Discovers the dev URL and login provider; everything is a reviewable guess. */
export function detect(root = projectRoot()) {
  const found = { baseURL: null, framework: null, auth: null, from: [] };
  for (const { dir, pkg } of packages(root)) {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const scripts = Object.values(pkg.scripts ?? {}).join(' ');
    const fw = PORTS.find(([name]) => deps[name] || scripts.includes(name));
    const explicit = /--port[= ](\d{2,5})|-p (\d{2,5})|PORT=(\d{2,5})/.exec(scripts);
    if (!found.baseURL && (fw || explicit)) {
      found.baseURL = `http://localhost:${explicit?.slice(1).find(Boolean) ?? fw[1]}`;
      found.framework = fw?.[0] ?? null;
      found.from.push(`${dir}/package.json`);
    }
    const auth = AUTH.find(([name]) => Object.keys(deps).some((d) => d.startsWith(name)));
    if (auth && !found.auth) found.auth = auth[1];
  }
  // docker compose: porta publicada de um serviço de frontend / published port of a frontend service
  for (const f of ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml']) {
    const p = path.join(root, f);
    if (!existsSync(p)) continue;
    const text = readFileSync(p, 'utf8');
    if (!found.auth && /keycloak/i.test(text)) found.auth = 'Keycloak';
    const m = /(?:frontend|web|client|ui|app)[\s\S]{0,400}?ports:\s*\n\s*-\s*["']?(\d{2,5}):/i.exec(text);
    if (!found.baseURL && m) { found.baseURL = `http://localhost:${m[1]}`; found.from.push(f); }
  }
  return found;
}

const CONFIG = ({ baseURL, auth, framework }) => `// evidence-recorder project config. Trackable: keep secrets in config.local.mjs (ignored).
/** @type {import('evidence-recorder').Config} */
export default {
  baseURL: '${baseURL ?? 'http://localhost:3000'}',${framework ? ` // detected: ${framework}` : ''}
  defaultUser: 'admin',
  // users live in config.local.mjs; passwords there only work on localhost
  notes: '${auth ? `Login goes through ${auth}. ` : ''}Describe here what must be running and any access quirk (tenant, branch, feature flag).',
  // routes: ['/', '/orders'],            // for evrec scan; default = menu links
  // versionUrl: '/api/version',          // stamps the API version on the evidence
  // ignoreNetwork: /\\/realms\\//,          // hide auth-provider noise from the network panel
  // blur: ['cpf', 'email'],              // personal data blurred on screen and in network text
  // detectors: { slowMs: 2000, loadingS: 5, errorSelectors: '.my-error-toast', ignore: [/known noise/] },
  // afterLogin: async (page) => { /* pick tenant, accept terms... */ },
  // shortcuts: { switchTenant: async ({ page, click }, name) => { /* reused by flows */ } },
};
`;

const LOCAL = `// Local secrets for evidence-recorder. Ignored by git (see .evrec/.gitignore). Local dev accounts only.
export default {
  users: {
    // admin: { email: 'admin@example.com', password: '...', totp: 'BASE32SECRET (optional)' },
  },
};
`;

const EXAMPLE = `// Example flow. Run: evrec record example --dry-run, then evrec record example
/** @type {import('evidence-recorder').Flow} */
export default {
  title: 'Home page loads',
  async run({ page, step, check }) {
    await step('Open the home page', async () => {
      await page.goto('/');
    });
    await check('The page has a main heading', page.getByRole('heading').first());
  },
};
`;

/** Cria os arquivos que faltam; com `force`, sobrescreve os modelos (nunca o config.local). */
/** Creates missing files; with `force`, overwrites templates (never config.local). */
export async function init({ root = projectRoot(), baseURL, force = false } = {}) {
  const d = detect(root);
  if (baseURL) d.baseURL = baseURL;
  const files = [
    [path.join(DIR, '.gitignore'), 'evidence/\n.dry-run/\n*.local.*\ninspect.png\n', false],
    [path.join(DIR, 'config.mjs'), CONFIG(d), force],
    [LOCAL_CONFIG, LOCAL, false],
    [path.join(FLOWS_DIR, 'example.flow.mjs'), EXAMPLE, force],
  ];
  const done = [];
  for (const [rel, content, overwrite] of files) {
    const f = path.join(root, rel);
    if (existsSync(f) && !overwrite) { done.push(`kept     ${rel.replaceAll('\\', '/')}`); continue; }
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, content);
    done.push(`created  ${rel.replaceAll('\\', '/')}`);
  }
  const up = d.baseURL ? await fetch(d.baseURL, { signal: AbortSignal.timeout(2000) }).then(() => true).catch(() => false) : false;
  return {
    detected: d,
    text: [...done, '',
      `baseURL: ${d.baseURL ?? 'not detected (set it in .evrec/config.mjs)'}${d.from.length ? ` (from ${d.from.join(', ')})` : ''}${d.baseURL ? (up ? ' - reachable' : ' - not running now') : ''}`,
      `login: ${d.auth ?? 'not detected'}${d.auth ? ' - the generic login handles most providers; add users in .evrec/config.local.mjs' : ''}`,
      '', 'next: add users to .evrec/config.local.mjs, then: evrec doctor, evrec inspect /, evrec agents --write agents'].join('\n'),
  };
}
