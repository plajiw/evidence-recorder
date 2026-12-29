import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalize } from '../../src/config.js';

test('normalize maps pt-BR aliases to English names', () => {
  const c = normalize({
    base: 'http://localhost:5173', usuarioPadrao: 'admin', instrucoes: 'x', ignorarRede: /realms/,
    usuarios: { admin: { email: 'a@x', senha: 'p' } }, sentinelas: { lentaMs: 3000, ignorar: [/x/] },
    apps: { erp: { base: 'http://localhost:3000', depoisDeEntrar: () => {} } },
  });
  assert.equal(c.baseURL, 'http://localhost:5173');
  assert.equal(c.defaultUser, 'admin');
  assert.equal(c.notes, 'x');
  assert.ok(c.ignoreNetwork instanceof RegExp);
  assert.deepEqual(c.users.admin, { email: 'a@x', password: 'p' });
  assert.equal(c.sentinels.slowMs, 3000);
  assert.equal(c.apps.erp.baseURL, 'http://localhost:3000');
  assert.equal(typeof c.apps.erp.afterLogin, 'function');
});
