// Gera as instruções para agentes a partir de um guia único: AGENTS.md, skill do Claude Code, regra do Cursor.
// Generates agent instructions from a single guide: AGENTS.md, Claude Code skill, Cursor rule.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectRoot } from './config.js';

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates');
const START = '<!-- evrec:start -->', END = '<!-- evrec:end -->';
const DESCRIPTION = 'Record video/screenshot evidence of a web app flow with network panel and automatic findings: reproduce a bug, prove a fix, demo a feature for a PR/MR, before/after, permissions per user. Not for a single screenshot or writing tests.';

export async function agents({ root = projectRoot(), write } = {}) {
  const guide = readFileSync(path.join(TEMPLATES, 'agent-guide.md'), 'utf8').trim();
  const targets = {
    agents: { file: 'AGENTS.md', content: () => upsert(path.join(root, 'AGENTS.md'), `${START}\n## Evidence recording (evrec)\n\n${guide}\n${END}`) },
    claude: { file: '.claude/skills/evrec/SKILL.md', content: () => `---\nname: evrec\ndescription: ${DESCRIPTION}\n---\n\n# evrec\n\n${guide}\n` },
    cursor: { file: '.cursor/rules/evrec.mdc', content: () => `---\ndescription: ${DESCRIPTION}\nalwaysApply: false\n---\n\n${guide}\n` },
  };
  if (!write) return { text: `${guide}\n\nWrite it into the project with: evrec agents --write agents|claude|cursor|all` };
  const chosen = write === 'all' ? Object.keys(targets) : write.split(',');
  const bad = chosen.filter((c) => !targets[c]);
  if (bad.length) throw new Error(`unknown target: ${bad.join(', ')}; use agents, claude, cursor or all`);
  const lines = [];
  for (const c of chosen) {
    const f = path.join(root, targets[c].file);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, targets[c].content());
    lines.push(`wrote ${targets[c].file}`);
  }
  return { text: lines.join('\n') };
}

/** Insere ou troca só o bloco do evrec, preservando o resto do arquivo. */
/** Inserts or replaces only the evrec block, keeping the rest of the file. */
function upsert(file, block) {
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (current.includes(START) && current.includes(END)) return current.replace(new RegExp(`${START}[\\s\\S]*?${END}`), () => block);
  return `${current}${current && !current.endsWith('\n') ? '\n' : ''}${current ? '\n' : ''}${block}\n`;
}
