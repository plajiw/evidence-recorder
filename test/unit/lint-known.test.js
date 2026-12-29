import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { addKnown, labelFindings, readKnown, removeKnown } from '../../src/known.js';
import { lintSource } from '../../src/lint.js';

const rules = (src) => lintSource(src).map((i) => i.rule);

test('lint: a good flow has no issues', () => {
  const src = `export default { title: 'x', async run({ page, step, check, highlight }) {
    await step('Open', () => page.goto('/orders'));
    await highlight(page.getByRole('button'), 'Save', { when: async () => true });
    await check('Saved', page.getByText('Saved'));
  } };`;
  assert.deepEqual(rules(src), []);
});

test('lint: weak proofs are errors', () => {
  assert.ok(rules("export default { title: 'x', async run({ page }) { await page.goto('/'); } };").includes('no-proof'));
  assert.ok(rules("export default { title: 'x', async run({ check }) { await check('ok', () => true); } };").includes('constant-check'));
  assert.ok(rules("export default { title: 'x', async run({ check }) { await check('ok', async () => { const a = 1; }); } };").includes('check-no-return'));
  assert.ok(rules("export default { title: 'x', login: { email: 'a', password: 'hunter22' }, async run({ check }) { await check('a', async () => { return 1 === 1; }); } };").includes('hardcoded-secret'));
});

test('lint: fragile proofs are warnings', () => {
  const r = lintSource(`export default { title: 'x', async run({ page, check, highlight, pause }) {
    await page.goto('http://localhost:5173/x');
    await pause(3000);
    await highlight(page.locator('div > div > span:nth-child(2)'), 'Total');
    await check('a', page.getByText('a'));
  } };`);
  const ids = r.map((i) => i.rule);
  for (const id of ['absolute-url', 'fixed-sleep', 'highlight-no-when', 'brittle-selector']) assert.ok(ids.includes(id), id);
  assert.ok(r.every((i) => i.severity === 'warning'));
  assert.equal(r.find((i) => i.rule === 'fixed-sleep').line, 3);
});

test('known issues label findings and count only new ones', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'evrec-known-'));
  const a = addKnown(root, 'HTTP 404 on GET /favicon', 'cosmetic');
  addKnown(root, '/slow response .*\\/reports/i');
  const findings = [{ text: 'HTTP 404 on GET /favicon.ico' }, { text: 'Slow response on GET /api/reports: 2.4 s' }, { text: 'HTTP 500 on POST /api/orders' }];
  assert.equal(labelFindings(findings, root), 1);
  assert.equal(findings[0].known, a.id);
  assert.equal(findings[2].known, undefined);
  assert.ok(removeKnown(root, a.id));
  assert.equal(readKnown(root).issues.length, 1);
});
