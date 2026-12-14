import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCloud, displayName } from '../js/cloud.js';

// عميل Supabase مزيف بيسجل الاستدعاءات
function fakeClient({ rows = [], profile = null, session = null, loginError = null, msgs = [] } = {}) {
  const calls = [];
  const q = (table) => {
    const st = { table, op: 'select', filters: [] };
    const run = () => {
      calls.push(st);
      if (st.op === 'select' && table === 'tasks') return { data: rows, error: null };
      if (st.op === 'select' && table === 'profile') return { data: profile, error: null };
      if (st.op === 'select' && table === 'messages') return { data: msgs, error: null };
      return { data: null, error: null };
    };
    const api = {
      select() { st.op = 'select'; return api; }, order(c, o) { st.order = [c, o]; return api; },
      insert(v) { st.op = 'insert'; st.value = v; return api; }, update(v) { st.op = 'update'; st.value = v; return api; },
      upsert(v) { st.op = 'upsert'; st.value = v; return api; }, delete() { st.op = 'delete'; return api; },
      eq(c, v) { st.filters.push([c, v]); return api; }, neq(c, v) { st.filters.push(['!' + c, v]); return api; }, limit(n) { st.limit = n; return api; }, maybeSingle() { return Promise.resolve(run()); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    return api;
  };
  return {
    calls, from: q,
    storage: { from: b => ({ createSignedUrl: async (p, s) => ({ data: { signedUrl: `https://signed/${b}/${p}?e=${s}` }, error: null }) }) },
    auth: {
      getSession: async () => ({ data: { session } }),
      signInWithPassword: async (c) => { calls.push({ login: c }); return { error: loginError }; },
      signOut: async () => { calls.push({ logout: true }); return {}; },
      getUser: async () => ({ data: { user: session?.user ?? null } }),
    },
  };
}

test('restore reflects session', async () => {
  assert.equal(await makeCloud(fakeClient()).restore(), false);
  assert.equal(await makeCloud(fakeClient({ session: { user: { email: 'a@b.com' } } })).restore(), true);
});
test('login trims/lowercases email and reports errors', async () => {
  const c = fakeClient(); const cloud = makeCloud(c);
  assert.equal(await cloud.login('  Me@Mail.com ', 'pw'), true);
  assert.deepEqual(c.calls[0].login, { email: 'me@mail.com', password: 'pw' });
  assert.equal(await makeCloud(fakeClient({ loginError: { message: 'Invalid login' } })).login('a@b.com', 'x'), false);
  assert.equal(await makeCloud(fakeClient()).login('', 'x'), false);
});
test('listTasks maps rows to app shape, newest first', async () => {
  const c = fakeClient({ rows: [{ id: 'x1', title: 'بوست', employee_id: 'designer', status: 'doing', created_at: '1700' }] });
  assert.deepEqual(await makeCloud(c).listTasks(), [{ id: 'x1', title: 'بوست', employeeId: 'designer', status: 'doing', createdAt: 1700, result: '', files: [] }]);
  assert.deepEqual(c.calls[0].order, ['created_at', { ascending: false }]);
});
test('addTask / setStatus / removeTask send right queries', async () => {
  const c = fakeClient(); const cloud = makeCloud(c);
  await cloud.addTask({ id: 'a', title: 't', employeeId: 'editor', status: 'todo', createdAt: 5 });
  await cloud.setStatus('a', 'done'); await cloud.removeTask('a');
  assert.deepEqual(c.calls[0], { table: 'tasks', op: 'insert', filters: [], value: { id: 'a', title: 't', employee_id: 'editor', status: 'todo', created_at: 5 } });
  assert.deepEqual([c.calls[1].op, c.calls[1].value, c.calls[1].filters], ['update', { status: 'done' }, [['id', 'a']]]);
  assert.deepEqual([c.calls[2].op, c.calls[2].filters], ['delete', [['id', 'a']]]);
});
test('profile get/save uses single shared row id=1', async () => {
  const c = fakeClient({ profile: null }); const cloud = makeCloud(c);
  assert.deepEqual(await cloud.getProfile(), {});
  await cloud.saveProfile({ brand: 'B', niche: 'N', audience: 'A', platform: 'P' });
  const up = c.calls[1]; assert.equal(up.op, 'upsert'); assert.equal(up.value.id, 1); assert.equal(up.value.brand, 'B');
});
test('displayName shows part before @', () => { assert.equal(displayName('yas@mail.com'), 'yas'); assert.equal(displayName(''), ''); });

test('chat: list oldest-first, send trims and skips empty, signed file urls', async () => {
  const c = fakeClient({ msgs: [{ id: 2, role: 'assistant', content: 'تمام', status: 'done', files: null, created_at: 'b' }, { id: 1, role: 'user', content: 'حملة', status: 'done', files: [], created_at: 'a' }] });
  const cloud = makeCloud(c);
  const list = await cloud.listMessages();
  assert.deepEqual(list.map(m => m.id), [1, 2]); assert.deepEqual(list[1].files, []);
  assert.equal(c.calls[0].limit, 150);
  assert.equal(await cloud.sendMessage('   '), false);
  assert.equal(await cloud.sendMessage('  اعمل بوست  '), true);
  assert.deepEqual(c.calls.at(-1).value, { role: 'user', content: 'اعمل بوست' });
  assert.equal(await cloud.fileUrl('t1/a.png'), 'https://signed/outputs/t1/a.png?e=3600');
});
