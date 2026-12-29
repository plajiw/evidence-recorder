import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeKey } from '../../src/knowledge.js';

test('routeKey normalizes ids, query and origin', () => {
  assert.equal(routeKey('/users/42/edit'), '/users/:id/edit');
  assert.equal(routeKey('http://localhost:5173/users/3f2a1b4c-1111-2222-3333-444455556666?tab=a#x'), '/users/:id');
  assert.equal(routeKey('companies'), '/companies');
  assert.equal(routeKey(''), '/');
});
