// Máscara de segredos (JSON, form, texto, URL) e de dados pessoais.
// Masking of secrets (JSON, form, text, URL) and personal data.

export const HIDDEN = '•••';
const JWT = /eyJ[\w-]{8,}\.[\w-]+\.[\w-]*/g;
const EXACT = new Set(['pass', 'pwd', 'otp', 'totp', 'jwt', 'cookie', 'cookies', 'authorization', 'signature', 'credential', 'credentials']);
// fim da palavra: pega "accesstoken" e "newpassword" sem esconder "passos", "hotpath" ou "secretaria"
// word ending: catches "accesstoken" and "newpassword" without hiding "passos", "hotpath" or "secretaria"
const ROOTS = /(password|passwd|passphrase|passcode|senhas?|secrets?|segredos?|tokens?)$/;
const COMPOUND = /(api|private|secret|access|encryption)key/;
const NEUTRAL = new Set(['type', 'expires', 'expiry', 'count', 'policy']); // token_type, password_policy

/** Diz se o nome de um campo indica segredo, comparando por palavra (snake, kebab, camel). */
/** Tells whether a field name means a secret, comparing per word (snake, kebab, camel). */
export function isSensitive(key, inUrl = false) {
  const words = String(key).replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
  if (inUrl && words.length === 1 && ['code', 'state'].includes(words[0])) return true; // OAuth; em JSON `code` é código de erro
  if (NEUTRAL.has(words.at(-1))) return false;
  return words.some((w) => EXACT.has(w) || ROOTS.test(w)) || COMPOUND.test(words.join(''));
}

function clean(value, key = '') {
  // objetos "credentials" são percorridos: só o segredo dentro deles some
  const walk = value && typeof value === 'object' && /credentials?$/i.test(key);
  if (!walk && isSensitive(key) && value !== null && typeof value !== 'boolean') return HIDDEN;
  if (Array.isArray(value)) return value.map((x) => clean(x));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, clean(x, k)]));
  return typeof value === 'string' ? value.replace(JWT, HIDDEN) : value;
}

/** Mascara JSON, form-urlencoded e texto solto. */
/** Masks JSON, form-urlencoded and free text. */
export function mask(text) {
  if (!text) return '';
  try { return JSON.stringify(clean(JSON.parse(text)), null, 2); } catch { /* não é JSON / not JSON */ }
  return String(text)
    .replace(JWT, HIDDEN)
    .replace(/\bBearer\s+\S+/gi, `Bearer ${HIDDEN}`)
    .replace(/([\w-]+)(["']?\s*[=:]\s*["']?)([^&\s"',}]+)/g, (all, k, sep) => (isSensitive(k) && !/^authorization$/i.test(k) ? k + sep + HIDDEN : all));
}

/** Mascara parâmetros sensíveis e trechos de caminho que parecem token (não UUID). */
/** Masks sensitive params and path segments that look like tokens (not UUIDs). */
export function maskUrl(url) {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (isSensitive(k, true)) u.searchParams.set(k, HIDDEN);
    const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    const parts = u.pathname.split('/').map((p) => (p.length >= 24 && /\d/.test(p) && !uuid.test(p) ? HIDDEN : p));
    let search = u.search;
    try { search = decodeURIComponent(search); } catch { /* fica como veio / keep as is */ }
    let pathname = parts.join('/');
    try { pathname = decodeURI(pathname); } catch { /* idem */ }
    return u.origin + pathname + search;
  } catch { return url; }
}

// ---------- dados pessoais / personal data ----------
export const PERSONAL = {
  cpf: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/,
  cnpj: /\b[\dA-Z]{2}\.?[\dA-Z]{3}\.?[\dA-Z]{3}\/?[\dA-Z]{4}-?\d{2}\b/,
  email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/,
  phone: /\(\d{2}\)\s?9?\d{4}-?\d{4}/,
  card: /\b(?:\d[ -]?){13,16}\b/,
};
PERSONAL.telefone = PERSONAL.phone;

/** Devolve uma função que troca os tipos escolhidos (cpf, cnpj, email, phone, card) por •••. */
/** Returns a function that replaces the chosen kinds (cpf, cnpj, email, phone, card) with •••. */
export const hidePersonal = (kinds = []) => (text) => kinds.filter((k) => PERSONAL[k])
  .reduce((s, k) => s.replace(new RegExp(PERSONAL[k].source, 'g'), HIDDEN), text ?? '');
