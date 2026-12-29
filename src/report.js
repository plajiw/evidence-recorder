// Saída: evidence.md (Issue/PR/MR) e o resumo curto que a IA lê a cada execução.
// Output: evidence.md (Issue/PR/MR) and the short summary the AI reads on every run.
import { t } from './i18n.js';

export const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const section = (title, lines) => (lines.length ? ['', `### ${title}`, '', ...lines] : []);
const pathOf = (url) => { try { return new URL(url).pathname; } catch { return url; } };

/** Markdown pronto para colar em Issue, PR ou MR. */
/** Markdown ready to paste into an Issue, PR or MR. */
export function markdown(r, requests, consoleErrors) {
  const netErrors = requests.filter((x) => x.status >= 400 || (x.failure && x.failure !== 'canceled'));
  const net = r.origin.network ? requests.filter((x) => x.type !== 'document') : netErrors;
  const v = r.version ?? {};
  const version = [v.commit && `\`${v.branch}\` @ \`${v.commit}\`${v.dirty ? ` (${t('report.uncommitted')})` : ''}`, v.api && `API ${v.api}`].filter(Boolean).join(' · ');
  return [`## ${r.title}${r.label ? ` (${r.label})` : ''}`, '',
    `**${t('report.status')}:** ${t(`status.${r.status}`)} · **${t('report.env')}:** ${r.baseURL} · **${t('report.date')}:** ${r.date.replace('T', ' ').slice(0, 16)}`,
    ...(version ? ['', `**${t('report.version')}:** ${version}`] : []),
    ...(r.conditions ? ['', `**${t('report.condition')}:** ${r.conditions}`] : []),
    ...(r.video ? ['', `**${t('report.video')}:** \`${r.video.file}\` · ${mmss(r.video.duration)} · ${r.video.resolution} · ${r.video.mb} MB`] : []),
    ...(r.gif ? ['', `![${t('report.keyMoment')}](${r.gif})`] : []),
    ...(r.failure ? ['', `**${t('report.stoppedAt')}:** ${r.failure.step}`, '```', r.failure.reason, '```'] : []),
    ...section(t('report.steps'), r.steps.map((p) => `${p.n}. ${p.title} (${mmss(p.t)})${p.ok ? '' : ` - ${t('report.notDone')}`}`)),
    ...section(t('report.problem'), r.problems.map((e) => `- **${mmss(e.t)}** ${e.text}`)),
    ...section(t('report.checks'), r.checks.map((c) => `- [${c.ok ? 'x' : ' '}] ${c.description}${c.reason ? ` - ${c.reason}` : ''}`)),
    ...section(t('report.findings'), r.findings.map((f) => `- **${f.severity.toUpperCase()}** ${mmss(f.t)} ${f.text}`)),
    ...section(t('report.notes'), r.notes.map((a) => `- **${mmss(a.t)}** ${a.text}`)),
    ...(r.speedups.length ? ['', `_${t('report.speedups', { n: r.speedups.length })}_`] : []),
    ...section(t('report.prints'), r.prints.flatMap((p) => [`**${p.label}**`, '', `![${p.label}](${p.file})`, ''])),
    ...section(r.origin.network ? t('report.network') : t('report.netErrors'), net.length
      ? [`| ${t('report.when')} | ${t('report.request')} | Status | ${t('report.time')} | ${t('report.messages')} |`, '|---|---|---|---|---|',
        ...net.slice(0, 40).map((x) => `| ${mmss(x.t)} | \`${x.method} ${cell(pathOf(x.url))}\` | ${x.failure ?? x.status ?? 'pending'} | ${x.ms == null ? '-' : `${x.ms} ms`} | ${x.messages.length || ''} |`)] : []),
    ...section(t('report.console'), consoleErrors.length ? consoleErrors.slice(0, 15).map((c) => `- ${mmss(c.t)} \`${c.text.replace(/[`\n]/g, ' ').slice(0, 300)}\``) : [t('report.noErrors')]), ''].join('\n');
}

/**
 * Poucas linhas, ordenadas pelo que decide o próximo passo: status, falha, provas, achados, caminho.
 * A few lines, ordered by what decides the next step: status, failure, proofs, findings, path.
 */
export function summary(r, elements) {
  const failed = r.checks.filter((c) => !c.ok), ok = r.checks.length - failed.length;
  return [
    [r.status.toUpperCase(), r.title + (r.label ? ` (${r.label})` : ''), r.video && `${mmss(r.video.duration)}, ${r.video.mb} MB`, r.prints.length && `${r.prints.length} prints`].filter(Boolean).join(' | '),
    ...(r.failure ? [`stopped at "${r.failure.step}": ${r.failure.reason}`] : []),
    ...failed.map((c) => `FAIL ${mmss(c.t)} ${c.description}${c.reason ? ` - ${c.reason}` : ''}`),
    ...(ok ? [`PASS ${ok}/${r.checks.length} checks`] : r.checks.length || r.failure ? [] : [t('report.noChecks')]),
    ...r.problems.map((p) => `PROBLEM ${mmss(p.t)} ${p.text}`),
    ...(r.findings.length ? [`findings (${r.findings.length}):`, ...r.findings.slice(0, 12).map((f) => `  ${f.severity} ${mmss(f.t)} ${f.text}${f.step ? ` [${f.step}]` : ''}`)] : []),
    ...r.warnings.map((w) => `warning: ${w}`),
    ...(elements ? ['elements on screen when it stopped:', ...elements.slice(0, 30).map((e) => `  ${e}`)] : []),
    `dir: ${r.dir}`,
  ].join('\n');
}
