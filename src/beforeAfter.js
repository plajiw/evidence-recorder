// Grava a correção (depois) e o erro (antes) com o mesmo flow, trocando os arquivos da correção só durante o "antes".
// Records the fix (after) and the bug (before) with the same flow, swapping the fix files only during the "before".
// Ordem / Order: 1) after com o código atual / after with current code  2) cópia + hash / copy + hash
// 3) manifesto pendente / pending manifest  4) troca e espera o recarregamento / swap and wait for reload
// 5) before  6) restaura e confere / restore and verify  7) comparativo / comparison
import path from 'node:path';
import { compare } from './compare.js';
import { loadConfig, projectRoot } from './config.js';
import { loadFlow, record } from './recorder.js';
import { changedFiles, describe, heartbeat, prepare, release, restore, swap, validate } from './swap.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SERVABLE = /javascript|ecmascript|css|json|typescript|text\/plain/;

/** Conteúdo que o servidor entrega para cada arquivo, tentando todos os sufixos do caminho (monorepos). */
/** Content the server returns for each file, trying every path suffix (monorepos). */
async function served(files, base) {
  const out = {};
  for (const f of files) {
    const parts = f.split('/');
    for (let i = 0; i < parts.length; i++) {
      const candidate = parts.slice(i).join('/');
      const r = await fetch(new URL(candidate, `${base.replace(/\/$/, '')}/`), { signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (r?.ok && SERVABLE.test(r.headers.get('content-type') ?? '')) { out[f] = (await r.text()).replace(/[?&](t|v|import)=[\w.]+/g, ''); break; }
    }
  }
  return out;
}

/**
 * Espera o servidor de desenvolvimento entregar a nova versão. Sem arquivo servível (backend), espera fixa e avisa.
 * Waits for the dev server to serve the new version. Without a servable file (backend), fixed wait and a warning.
 */
async function waitReload(files, base, reference, wantSame, fixedWaitMs) {
  const keys = Object.keys(reference);
  if (!keys.length) { await sleep(fixedWaitMs); return `no swapped file is served directly (backend?): waited a fixed ${fixedWaitMs / 1000} s for the reload`; }
  for (const end = Date.now() + 40000; Date.now() < end; await sleep(400)) {
    const now = await served(keys, base);
    if (keys.every((k) => (wantSame ? now[k] === reference[k] : now[k] !== undefined && now[k] !== reference[k]))) { await sleep(800); return null; }
  }
  return 'the dev server did not show the change within 40 s';
}

/**
 * @param {string} flowFile
 * @param {{ files?: string[], ref?: string, withNotes?: boolean, reloadWait?: number, root?: string, log?: (s: string) => void } & Record<string, unknown>} opts
 * @returns {Promise<{ code: number, text: string, result: object }>}
 */
export async function beforeAfter(flowFile, opts = {}) {
  const log = opts.log ?? ((s) => console.log(s));
  const ref = opts.ref ?? 'HEAD';
  const root = opts.root ?? projectRoot(path.dirname(flowFile));
  if (!opts.files?.length) {
    const changed = changedFiles(ref, root);
    return { code: 2, result: { changed }, text: `list the fix files with --files "a,b" (never all by default). Files that differ from ${ref}:\n${changed.map((f) => `  ${f}`).join('\n') || '  (none)'}` };
  }
  const flow = await loadFlow(flowFile);
  const config = await loadConfig({ root, app: opts.app ?? flow.app });
  const base = opts.baseURL ?? flow.baseURL ?? config.baseURL;
  const recOpts = { ...opts, root, mode: opts.mode ?? 'both', plain: !opts.withNotes };
  delete recOpts.files; delete recOpts.log;

  validate(opts.files, { ref, root }); // recusas antes de gastar tempo gravando / refusals before spending time recording
  log('AFTER: recording the current (fixed) code');
  const after = await record(flowFile, { ...recOpts, label: 'after' });
  log(after.text);
  if (after.result.status !== 'passed') {
    return { code: 1, result: { after: after.result }, text: 'STOPPED: the fix does not pass this flow, so the code was not touched. Fix the flow or the code first.' };
  }

  const prep = prepare(opts.files, { ref, root }); // só copia e confere / only copies and verifies
  const reference = await served(prep.files, base);
  let back = null, before = null, swapWarning = null;
  const giveBack = () => { back ??= restore(prep.dir); return back; };
  const onSignal = () => { const r = giveBack(); process.stderr.write(`\ninterrupted. ${describe(r)}\n`); process.exit(r.ok ? 130 : 3); };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'].filter((s) => process.platform === 'win32' || s !== 'SIGBREAK');
  signals.forEach((s) => process.on(s, onSignal));
  process.on('exit', giveBack);
  let stopBeat = () => {};
  try {
    log(`SWAP START: ${prep.files.length} file(s) temporarily back to ${ref}: ${prep.files.join(', ')}. Do not save or commit these files until SWAP END.`);
    try { swap(prep.dir); } catch (e) { release(prep.dir); throw e; }
    stopBeat = heartbeat(prep.dir);
    swapWarning = await waitReload(prep.files, base, reference, false, opts.reloadWait ?? 6000);
    log(`BEFORE: recording ${ref}`);
    before = await record(flowFile, { ...recOpts, label: 'before' });
    log(before.text);
  } finally {
    giveBack();
    stopBeat();
    signals.forEach((s) => process.off(s, onSignal));
    process.off('exit', giveBack);
    log(`SWAP END: ${describe(back)}`);
  }
  if (!back.ok) return { code: 3, result: { after: after.result, before: before?.result, restore: back }, text: 'CRITICAL: restore failed; see the paths above. Do not discard anything.' };

  const backWarning = Object.keys(reference).length ? await waitReload(prep.files, base, reference, true, 0) : null;
  const warnings = [swapWarning, backWarning && `files restored, but ${backWarning}; reload the dev server`].filter(Boolean);
  const cmp = await compare(before.result.dir, after.result.dir, { root }).catch((e) => ({ text: `comparison failed: ${e.message}` }));
  const status = before.result.status;
  const valid = status === 'failed';
  const verdict = valid ? 'VALID EVIDENCE: the before fails and the after passes with the same flow and checks.'
    : status === 'passed'
      ? 'INVALID EVIDENCE: the before ALSO passed. Either the dev server did not reload, the checks do not prove the bug, or a fix file is missing from --files. Do not use this as evidence.'
      : `INVALID EVIDENCE: the before stopped (${before.result.failure?.step}) instead of failing a check; the flow must reach its checks on both sides.`;
  return {
    code: valid ? 0 : 1,
    result: { valid, ref, files: prep.files, backup: prep.dir.replaceAll('\\', '/'), after: after.result, before: before.result, comparison: cmp.result ?? null, warnings },
    text: [verdict, ...warnings.map((w) => `warning: ${w}`), cmp.text].join('\n'),
  };
}
