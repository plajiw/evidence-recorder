// Lint de flows: barra provas fracas antes de gravar. Estático e sem navegador: custa milissegundos.
// Flow lint: blocks weak proofs before recording. Static and browserless: costs milliseconds.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { FLOWS_DIR, projectRoot } from './config.js';

/**
 * Regras / Rules. error = a evidência mente ou não prova nada; warning = prova frágil ou lenta.
 * error = the evidence lies or proves nothing; warning = fragile or slow proof.
 */
const RULES = [
  { id: 'no-proof', severity: 'error', test: (src) => !/\b(check|verificar)\s*\(|\bexpect\.\w+\s*\(/.test(src) && !/\bproblem\s*\(/.test(src),
    message: 'the flow has no check() or expect.*: it is a demo, not a proof' },
  { id: 'constant-check', severity: 'error', re: /\b(?:check|verificar)\s*\(\s*(['"`])[^'"`]*\1\s*,\s*(?:async\s*)?\(\s*\)\s*=>\s*(?:\{\s*return\s+)?(true|false|1|0|!0|!1)\s*\}?\s*\)/g,
    message: 'this check returns a constant: it can never fail (or never pass)' },
  { id: 'check-no-return', severity: 'error', re: /\b(?:check|verificar)\s*\(\s*(['"`])[^'"`]*\1\s*,\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{(?![^{}]*\breturn\b)[^{}]*\}\s*\)/g,
    message: 'this check has a block body without return: it returns undefined (the run will stop)' },
  { id: 'highlight-no-when', severity: 'warning', re: /\b(?:highlight|destacar)\s*\((?:(?!\bwhen\b|\bse\b)[^;])*?\)\s*;/g,
    message: 'highlight without { when }: the on-screen claim is not verified' },
  { id: 'fixed-sleep', severity: 'warning', re: /\b(?:pause|pausa|waitForTimeout)\s*\(\s*(\d{4,})\s*\)/g,
    message: 'fixed wait of 1 s or more: wait for an element or a response instead (or use speedUp)' },
  { id: 'absolute-url', severity: 'warning', re: /\bgoto\s*\(\s*(['"`])https?:\/\/(?:localhost|127\.0\.0\.1)[^'"`]*\1/g,
    message: 'absolute local URL in goto: use a path so --base and the config apply' },
  { id: 'hardcoded-secret', severity: 'error', re: /\b(?:password|senha|secret|token)\s*:\s*(['"`])(?!\s*\1)[^'"`]{4,}\1/gi,
    message: 'a secret is written in the flow: use a user alias from config.local.mjs or environment variables' },
  { id: 'brittle-selector', severity: 'warning', re: /\blocator\s*\(\s*(['"`])(?:[^'"`]*(?:nth-child|:nth-of-type|>\s*div\s*>|\.css-[a-z0-9]{5,}|\.sc-[a-zA-Z]{5,}|\/\/))[^'"`]*\1\s*\)/g,
    message: 'brittle selector (nth-child, generated class, XPath): prefer getByRole/getByLabel/getByText' },
  { id: 'page-request', severity: 'warning', re: /\bpage\.request\.\w+\s*\(/g,
    message: 'page.request bypasses the browser and is not captured: call fetch inside page.evaluate' },
];

const lineOf = (src, index) => src.slice(0, index).split('\n').length;

/** Analisa o código de um flow. / Analyzes a flow's source. */
export function lintSource(src, file = 'flow') {
  const issues = [];
  if (!/export\s+default/.test(src)) issues.push({ file, line: 1, rule: 'no-export', severity: 'error', message: 'missing export default { title, run }' });
  else if (!/\b(run|executar)\s*[:(]/.test(src)) issues.push({ file, line: 1, rule: 'no-run', severity: 'error', message: 'missing run(api)' });
  for (const r of RULES) {
    if (r.test) { if (r.test(src)) issues.push({ file, line: 1, rule: r.id, severity: r.severity, message: r.message }); continue; }
    for (const m of src.matchAll(r.re)) issues.push({ file, line: lineOf(src, m.index), rule: r.id, severity: r.severity, message: r.message });
  }
  return issues.sort((a, b) => a.line - b.line);
}

/**
 * Lint dos arquivos indicados, ou de todos em .evrec/flows. Texto compacto: arquivo:linha regra mensagem.
 * Lints the given files, or all in .evrec/flows. Compact text: file:line rule message.
 */
export function lint(files = [], { root = projectRoot() } = {}) {
  const dir = path.join(root, FLOWS_DIR);
  const list = files.length ? files : existsSync(dir) ? readdirSync(dir).filter((f) => /\.m?js$/.test(f)).map((f) => path.join(dir, f)) : [];
  const issues = list.flatMap((f) => lintSource(readFileSync(f, 'utf8'), path.relative(root, path.resolve(f)).replaceAll('\\', '/')));
  const errors = issues.filter((i) => i.severity === 'error').length;
  return {
    ok: errors === 0, files: list.length, errors, warnings: issues.length - errors, issues,
    text: list.length ? [...issues.map((i) => `${i.file}:${i.line} ${i.severity} ${i.rule}: ${i.message}`),
      `${list.length} flow(s), ${errors} error(s), ${issues.length - errors} warning(s)`].join('\n') : `no flows found in ${FLOWS_DIR}/`,
  };
}
