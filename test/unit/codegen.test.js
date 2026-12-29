import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toFlow } from '../../src/codegen.js';

test('toFlow turns Playwright codegen into a flow with steps', () => {
  const code = [
    "const { chromium } = require('playwright');",
    "  await page.goto('http://localhost:5173/orders');",
    "  await page.getByPlaceholder('Customer name').fill('Initech');",
    "  await page.getByLabel('Password').fill('hunter2');",
    "  await page.getByRole('button', { name: 'Save' }).click();",
    '  await page.close();',
  ].join('\n');
  const r = toFlow(code, { name: 'orders', base: 'http://localhost:5173' });
  assert.equal(r.count, 4);
  assert.match(r.code, /await page\.goto\('\/orders'\);/);
  assert.match(r.code, /await type\(page\.getByPlaceholder\('Customer name'\), 'Initech'\);/);
  assert.match(r.code, /await click\(page\.getByRole\('button', \{ name: 'Save' \}\)\);/);
  assert.equal(r.code.includes('hunter2'), false, 'typed password must not be saved');
  assert.match(r.code, /check\('TODO/);
});
