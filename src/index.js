// API pública: o mesmo núcleo usado pela CLI, pelo MCP e por quem importar o pacote.
// Public API: the same core used by the CLI, the MCP server and anyone importing the package.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { FLOWS_DIR, projectRoot } from './config.js';

export { record, loadFlow, VIEWPORTS } from './recorder.js';
export { inspect, describeConfig } from './inspect.js';
export { scan } from './scan.js';
export { compare } from './compare.js';
export { exportVideo } from './export.js';
export { codegen, manualLogin } from './codegen.js';
export { brief, read as readKnowledge, addNote, removeNote } from './knowledge.js';
export { loadConfig, outputDir, projectRoot } from './config.js';
export { mask, maskUrl, hidePersonal } from './mask.js';

/**
 * Aceita caminho, nome do arquivo ou só o nome do flow: "orders" -> .evrec/flows/orders.flow.mjs.
 * Accepts a path, a file name or just the flow name: "orders" -> .evrec/flows/orders.flow.mjs.
 */
export function resolveFlow(ref, root = projectRoot()) {
  const candidates = [ref, path.join(root, FLOWS_DIR, ref), path.join(root, FLOWS_DIR, `${ref}.flow.mjs`), path.join(root, FLOWS_DIR, `${ref}.mjs`)];
  const found = candidates.find((c) => existsSync(c) && /\.m?js$/.test(c));
  if (!found) throw new Error(`flow "${ref}" not found; looked in ${FLOWS_DIR}/ (name, name.flow.mjs) and as a path`);
  return path.resolve(found);
}
