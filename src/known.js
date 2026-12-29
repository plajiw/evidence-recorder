// Problemas conhecidos em .evrec/known.json: continuam aparecendo, marcados, e o resumo destaca só os novos.
// Known issues in .evrec/known.json: they still show, labeled, and the summary highlights only new ones.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR, projectRoot } from './config.js';

const file = (root) => path.join(root, DIR, 'known.json');

export function readKnown(root = projectRoot()) {
  try { return { issues: [], ...JSON.parse(readFileSync(file(root), 'utf8')) }; } catch (e) { if (e.code !== 'ENOENT') throw e; return { issues: [] }; }
}

function save(root, k) {
  const dest = file(root);
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(`${dest}.${process.pid}`, `${JSON.stringify(k, null, 2)}\n`);
  renameSync(`${dest}.${process.pid}`, dest);
}

/** "/regex/flags" vira RegExp; texto comum casa por trecho, sem diferenciar maiúsculas. */
/** "/regex/flags" becomes a RegExp; plain text matches as a substring, case-insensitive. */
function matcher(pattern) {
  const m = /^\/(.+)\/([a-z]*)$/.exec(pattern);
  if (m) { const re = new RegExp(m[1], m[2]); return (s) => re.test(s); }
  const p = pattern.toLowerCase();
  return (s) => s.toLowerCase().includes(p);
}

/** Marca cada achado conhecido com `known: <id>`; devolve quantos são novos. */
/** Labels each known finding with `known: <id>`; returns how many are new. */
export function labelFindings(findings, root = projectRoot()) {
  const { issues } = readKnown(root);
  const tests = issues.map((i) => ({ id: i.id, test: matcher(i.pattern) }));
  for (const f of findings) { const hit = tests.find((x) => x.test(f.text)); if (hit) f.known = hit.id; }
  return findings.filter((f) => !f.known).length;
}

export function addKnown(root, pattern, note = '') {
  const s = String(pattern ?? '').trim();
  if (!s) throw new Error('empty pattern');
  matcher(s); // valida a regex / validates the regex
  const k = readKnown(root);
  const found = k.issues.find((i) => i.pattern === s);
  if (found) return Object.assign(found, { note: note || found.note });
  const item = { id: Math.max(0, ...k.issues.map((i) => i.id)) + 1, pattern: s, note, since: new Date().toLocaleDateString('sv') };
  k.issues.push(item);
  save(root, k);
  return item;
}

export function removeKnown(root, id) {
  const k = readKnown(root), n = k.issues.length;
  k.issues = k.issues.filter((i) => i.id !== Number(id));
  save(root, k);
  return k.issues.length < n;
}

/** Aceita todos os achados de uma evidência como conhecidos (texto exato). / Accepts all findings of an evidence as known. */
export function acceptEvidence(root, resultFile, note = '') {
  const r = JSON.parse(readFileSync(resultFile, 'utf8'));
  const texts = [...new Set((r.findings ?? r.cells?.flatMap((c) => c.findings) ?? []).map((f) => (typeof f === 'string' ? f : f.text)))];
  return texts.map((s) => addKnown(root, s, note || `accepted from ${path.basename(path.dirname(resultFile))}`));
}

export function knownText(root = projectRoot()) {
  const { issues } = readKnown(root);
  return issues.length ? issues.map((i) => `#${i.id} ${i.pattern}${i.note ? ` - ${i.note}` : ''} (${i.since})`).join('\n') : 'no known issues';
}
