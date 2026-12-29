import assert from 'node:assert/strict';
import { test } from 'node:test';
import { credential, totp } from '../../src/auth.js';

test('totp matches the RFC 6238 SHA1 vector', () => {
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59 * 1000), '287082');
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1111111109 * 1000), '081804');
});

test('credential refuses config passwords outside localhost', () => {
  const config = { defaultUser: 'a', users: { a: { email: 'a@x', password: 'p' } } };
  assert.equal(credential(undefined, config, 'http://localhost:5173').email, 'a@x');
  assert.throws(() => credential(undefined, config, 'https://staging.example.com'));
  assert.equal(credential(false, config, 'http://localhost'), null);
  assert.throws(() => credential('ghost', config, 'http://localhost'));
});
