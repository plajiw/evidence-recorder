import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HIDDEN, hidePersonal, isSensitive, mask, maskUrl } from '../../src/mask.js';

test('isSensitive flags secret field names', () => {
  for (const k of ['password', 'accessToken', 'client_secret', 'apiKey', 'Authorization', 'newPassword', 'refresh-token', 'senha']) assert.equal(isSensitive(k), true, k);
});

test('isSensitive keeps ordinary field names', () => {
  for (const k of ['passos', 'hotpath', 'secretaria', 'token_type', 'password_policy', 'description', 'code']) assert.equal(isSensitive(k), false, k);
});

test('mask hides secrets in JSON, keeping structure', () => {
  const out = JSON.parse(mask(JSON.stringify({ email: 'a@b.com', password: 'p1', nested: { accessToken: 'x' }, token_type: 'Bearer', steps: 3 })));
  assert.equal(out.password, HIDDEN);
  assert.equal(out.nested.accessToken, HIDDEN);
  assert.equal(out.email, 'a@b.com');
  assert.equal(out.token_type, 'Bearer');
  assert.equal(out.steps, 3);
});

test('mask hides form fields, Bearer and JWT in free text', () => {
  assert.equal(mask('user=ana&password=s3cret&x=1'), `user=ana&password=${HIDDEN}&x=1`);
  assert.match(mask('Authorization: Bearer abc.def'), new RegExp(`Bearer ${HIDDEN}`));
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig';
  assert.equal(mask(`token is ${jwt} ok`).includes('eyJhbGci'), false);
});

test('maskUrl hides OAuth and token params and long token segments, not UUIDs', () => {
  const u = maskUrl('https://x.test/cb?code=abc&state=def&page=2&access_token=zzz');
  assert.match(u, new RegExp(`code=${HIDDEN}`));
  assert.match(u, new RegExp(`state=${HIDDEN}`));
  assert.match(u, new RegExp(`access_token=${HIDDEN}`));
  assert.match(u, /page=2/);
  assert.equal(maskUrl('https://x.test/reset/a1b2c3d4e5f6a7b8c9d0e1f2a3b4').includes('a1b2c3'), false);
  const uuid = '3f2a1b4c-1111-2222-3333-444455556666';
  assert.ok(maskUrl(`https://x.test/users/${uuid}`).includes(uuid));
});

test('hidePersonal replaces chosen kinds only', () => {
  const hide = hidePersonal(['cpf', 'email']);
  assert.equal(hide('CPF 123.456.789-09, mail ana@ex.com, tel (11) 91234-5678'), `CPF ${HIDDEN}, mail ${HIDDEN}, tel (11) 91234-5678`);
});
