import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasAccount, createAccount, verifyLogin, isLoggedIn, setLoggedIn, logout, resetAll } from '../js/auth.js';

const mem = () => { const s = {}; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, removeItem: k => { delete s[k]; }, _s: s }; };

test('no account initially', () => assert.equal(hasAccount(mem()), false));
test('create then verify', async () => {
  const s = mem();
  assert.equal(await createAccount(s, ' yasmine ', 'secret123'), true);
  assert.equal(hasAccount(s), true);
  assert.equal(await verifyLogin(s, 'yasmine', 'secret123'), true);
  assert.equal(await verifyLogin(s, 'YASMINE', 'secret123'), true);
  assert.equal(await verifyLogin(s, 'yasmine', 'wrong'), false);
  assert.equal(await verifyLogin(s, 'other', 'secret123'), false);
  assert.ok(!JSON.stringify(s._s).includes('secret123'), 'password not stored in plain text');
});
test('rejects short password or empty user', async () => {
  assert.equal(await createAccount(mem(), 'a', '123'), false);
  assert.equal(await createAccount(mem(), '  ', 'secret123'), false);
});
test('cannot overwrite existing account', async () => {
  const s = mem(); await createAccount(s, 'a', 'secret123');
  assert.equal(await createAccount(s, 'b', 'other1234'), false);
  assert.equal(await verifyLogin(s, 'a', 'secret123'), true);
});
test('session flag and logout', () => {
  const s = mem(); assert.equal(isLoggedIn(s), false);
  setLoggedIn(s); assert.equal(isLoggedIn(s), true);
  logout(s); assert.equal(isLoggedIn(s), false);
});
test('corrupt account data counts as no account', async () => {
  const s = mem(); s.setItem('ai-company:account', '{bad');
  assert.equal(hasAccount(s), false); assert.equal(await verifyLogin(s, 'a', 'b'), false);
});
test('resetAll wipes app data', async () => {
  const s = mem(); await createAccount(s, 'a', 'secret123'); s.setItem('ai-company:tasks', '[]'); s.setItem('other', 'keep');
  resetAll(s); assert.equal(hasAccount(s), false); assert.equal(s.getItem('ai-company:tasks'), null); assert.equal(s.getItem('other'), 'keep');
});
