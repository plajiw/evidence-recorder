// Login automático genérico (1 ou 2 etapas, SSO, TOTP), sessão manual e cache de sessão.
// Generic automatic login (1 or 2 steps, SSO, TOTP), manual session and session cache.
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { HOME, isLocal } from './config.js';
import { t } from './i18n.js';

/** Código TOTP de 6 dígitos (RFC 6238) a partir do segredo base32. */
/** 6-digit TOTP code (RFC 6238) from the base32 secret. */
export function totp(secret, now = Date.now()) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret.replace(/[\s=]/g, '').toUpperCase()].map((c) => abc.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}

const env = (name) => process.env[`EVREC_${name}`] ?? process.env[`EVIDENCIA_${{ EMAIL: 'EMAIL', PASSWORD: 'SENHA', TOTP: 'TOTP' }[name]}`];

/**
 * Credencial do roteiro: false | apelido de usuário da config | { email, password, totp }.
 * Sem indicação: EVREC_EMAIL/EVREC_PASSWORD, depois o usuário padrão. Senha da config só vale em localhost.
 * Flow credential: false | user alias from the config | { email, password, totp }.
 * Without one: EVREC_EMAIL/EVREC_PASSWORD, then the default user. Config passwords only work on localhost.
 */
export function credential(login, config, base) {
  if (login === false) return null;
  if (login?.email) return { ...login, password: login.password ?? login.senha };
  if (typeof login === 'string' && !config.users?.[login]) {
    throw new Error(t('login.unknownUser', { user: login, list: Object.keys(config.users ?? {}).join(', ') || '-' }));
  }
  if (!login && env('EMAIL')) return { email: env('EMAIL'), password: env('PASSWORD'), totp: env('TOTP') };
  const user = config.users?.[login ?? config.defaultUser];
  if (user && !isLocal(base)) throw new Error(t('login.remoteCreds'));
  return user ?? null;
}

const safe = (s) => s.replace(/[^\w.-]/g, '_');

/** Arquivo de sessão, fora do repositório e com permissão restrita. */
/** Session file, outside the repository and with restricted permission. */
export function sessionFile(config, base, user) {
  const dir = path.join(HOME, 'sessions');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, `${safe([path.basename(config.root ?? ''), config.app, new URL(base).host, user && `auto-${user}`].filter(Boolean).join('-'))}.json`);
}

/** Cache do login automático: só contas locais da config e sem passos de acesso extras. */
/** Automatic login cache: only local config accounts and no extra access steps. */
function cacheFile(config, base, login) {
  const user = login === undefined ? config.defaultUser : login;
  if (config.manualSession || typeof config.login === 'function' || config.afterLogin || config.cacheLogin === false || !isLocal(base)) return null;
  if (env('EMAIL') || typeof user !== 'string' || !config.users?.[user]) return null;
  return sessionFile(config, base, user);
}

/** Guarda a sessão (tokens de renovação giram, então sempre a mais recente). */
/** Saves the session (refresh tokens rotate, so always the latest one). */
export async function saveSession(context, login, config, base) {
  const file = cacheFile(config, base, login);
  if (file) await context.storageState({ path: file, indexedDB: true }).catch(() => {});
}

/** Opções do contexto do navegador, com sessão reaproveitada quando houver. */
/** Browser context options, reusing a session when there is one. */
export function contextOptions(config, base, login, { locale } = {}) {
  const options = {
    baseURL: base, locale: config.browserLocale ?? locale ?? 'pt-BR', timezoneId: config.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    ignoreHTTPSErrors: isLocal(base), // fora daqui, certificado inválido é defeito / elsewhere a bad certificate is a defect
    viewport: { width: 1280, height: 720 }, ...config.context,
  };
  if (login === false) return options;
  const cache = cacheFile(config, base, login);
  if (cache && existsSync(cache) && Date.now() - statSync(cache).mtimeMs < 8 * 3600e3) return { ...options, storageState: cache };
  if (!config.manualSession) return options;
  const file = sessionFile(config, base);
  if (!existsSync(file)) throw new Error(t('access.manualMissing', { app: config.app ? ` --app ${config.app}` : '' }));
  return { ...options, storageState: file };
}

/** Deixa a página pronta: login (se houver) e os passos de acesso próprios do app. */
/** Gets the page ready: login (if any) and the app's own access steps. */
export async function access(page, login, config, base) {
  page.setDefaultNavigationTimeout(60000); // servidor de dev frio / cold dev server
  const cred = config.manualSession ? null : credential(login, config, base);
  if (cred) await signIn(page, cred, { ...config, base });
  if (login === false || !config.afterLogin) return;
  if (!cred) await page.goto('/');
  try {
    await config.afterLogin(page, { user: login ?? config.defaultUser ?? null, base });
  } catch (e) {
    throw new Error(t('access.afterLoginFailed', { msg: e.message }));
  }
}

const PASSWORD = 'input[type=password]:visible';
const USER = 'input[autocomplete=username]:visible, input[type=email]:visible, #username:visible, input[name*=user i]:visible, input[name*=login i]:visible, input[name*=email i]:visible';
const OTP = '#otp:visible, input[autocomplete=one-time-code]:visible, input[name*=otp i]:visible, input[name*=totp i]:visible';
const ENTER = /^(entrar|acessar|continuar|sign in|log ?in|continue|next|iniciar sesi[oó]n|próximo)$/i;
const ERROR_TEXT = '[role=alert]:visible, [id*=error]:visible, [class*=error]:visible, .kc-feedback-text';

/**
 * Login genérico: e-mail e senha em uma ou duas telas, botão de SSO, TOTP. Tela fora do padrão: `login` na config.
 * Generic login: e-mail and password on one or two screens, SSO button, TOTP. Non-standard screen: `login` in config.
 */
export async function signIn(page, cred, config) {
  await page.goto(config.loginUrl ?? '/', { waitUntil: 'domcontentloaded' });
  if (typeof config.login === 'function') return config.login(page, cred, { totp });
  const visible = (s) => page.locator(s).first().isVisible().catch(() => false);
  const submit = async () => {
    const button = page.locator('button[type=submit]:visible, input[type=submit]:visible').first();
    await ((await button.isVisible().catch(() => false)) ? button.click() : page.keyboard.press('Enter'));
    await page.waitForTimeout(700);
  };
  const origin = new URL(config.base).origin;
  const inApp = () => { const u = new URL(page.url()); return u.origin === origin && !/auth|login|callback|signin/i.test(u.pathname); };
  let sentPassword = false, usedOtp = false, usedEmail = false, quiet = 0, settled = 0;
  for (const end = Date.now() + 90000; Date.now() < end; await page.waitForTimeout(250)) {
    if (!usedOtp && cred.totp && (await visible(OTP))) {
      await page.locator(OTP).first().fill(totp(cred.totp));
      usedOtp = true;
      await submit();
    } else if (await visible(PASSWORD)) {
      if (sentPassword) {
        const msg = await page.locator(ERROR_TEXT).first().textContent({ timeout: 300 }).catch(() => '');
        if ((quiet += 1) > 16) throw new Error(t('login.refused', { msg: msg?.trim() ? `: ${msg.trim().slice(0, 200)}` : '' }));
        continue;
      }
      if (await visible(USER)) await page.locator(USER).first().fill(cred.email);
      await page.locator(PASSWORD).first().fill(cred.password);
      sentPassword = true;
      await submit();
    } else if (!sentPassword && !usedEmail && (await visible(USER))) {
      await page.locator(USER).first().fill(cred.email);
      usedEmail = true;
      await submit();
    } else if (!sentPassword) {
      const button = page.getByRole('button', { name: ENTER }).or(page.getByRole('link', { name: ENTER })).first();
      if (await button.isVisible().catch(() => false)) { settled = 0; await button.click().catch(() => {}); }
      // sessão reaproveitada: a aplicação abriu com conteúdo e assim ficou / reused session: app opened with content
      else if (inApp() && (await page.locator('main :is(button, a, input), nav :is(button, a)').count().catch(() => 0))) {
        if ((settled += 1) >= 5) return;
      } else settled = 0;
    } else if (inApp() && !(await visible(OTP))) {
      return;
    } else if (new URL(page.url()).origin === origin && !(await visible(OTP)) && (quiet += 1) > 40) {
      break; // o provedor aceitou, mas a aplicação voltou ao login / provider accepted, app went back to login
    }
  }
  throw new Error(t('login.incomplete', { path: new URL(page.url()).pathname }));
}
