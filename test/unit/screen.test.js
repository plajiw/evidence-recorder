import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openBrowser } from '../../src/runtime.js';
import { inspectPage, SELECTORS } from '../../src/screen.js';

let browser, page;
before(async () => { ({ browser } = await openBrowser()); page = await browser.newPage(); });
after(async () => { await browser?.close(); });

test('inspectPage finds raw i18n keys, broken text and unlabeled controls', async () => {
  await page.setContent(`<main>
    <h1>Users</h1><p>users.table.emptyState</p><p>Last login: undefined</p><p>Score NaN</p>
    <p>Visit example.com or read report.pdf, version 1.2.3</p>
    <button><svg width="10" height="10"><rect width="10" height="10"/></svg></button>
    <button aria-label="Close">x</button>
  </main>`);
  const v = await page.evaluate(inspectPage, SELECTORS);
  assert.ok(v.keys.includes('users.table.emptyState'), `keys: ${v.keys}`);
  assert.ok(v.broken.some((s) => s.includes('undefined')), `broken: ${v.broken}`);
  assert.ok(v.broken.some((s) => s.includes('NaN')), `broken: ${v.broken}`);
  assert.equal(v.keys.some((k) => /example\.com|report\.pdf|1\.2\.3/.test(k)), false, `false positive: ${v.keys}`);
  assert.equal(v.unlabeled, 1);
  assert.equal(v.loading, false);
});

test('inspectPage sees error toasts and spinners', async () => {
  await page.setContent('<main><div class="toast-error">Could not save</div><div aria-busy="true" style="width:20px;height:20px"></div></main>');
  const v = await page.evaluate(inspectPage, SELECTORS);
  assert.deepEqual(v.errors, ['Could not save']);
  assert.equal(v.loading, true);
});
