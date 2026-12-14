import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCloud, displayName, fileAllowed } from '../js/cloud.js';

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
      if (st.op === 'insert' && st.single) return { data: { id: 'state-1' }, error: null };
      return { data: null, error: null };
    };
    const api = {
      select() { if (st.op !== 'insert') st.op = 'select'; return api; }, order(c, o) { st.order = [c, o]; return api; },
      insert(v) { st.op = 'insert'; st.value = v; return api; }, update(v) { st.op = 'update'; st.value = v; return api; },
      upsert(v) { st.op = 'upsert'; st.value = v; return api; }, delete() { st.op = 'delete'; return api; },
      eq(c, v) { st.filters.push([c, v]); return api; }, in(c, v) { st.filters.push(['in:' + c, v]); return api; }, single() { st.single = true; return Promise.resolve(run()); }, neq(c, v) { st.filters.push(['!' + c, v]); return api; }, limit(n) { st.limit = n; return api; }, maybeSingle() { return Promise.resolve(run()); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    return api;
  };
  return {
    calls, from: q,
    storage: { from: b => ({ createSignedUrl: async (p, s) => ({ data: { signedUrl: `https://signed/${b}/${p}?e=${s}` }, error: null }),
      upload: async (p, f, o) => { calls.push({ upload: [b, p, o?.contentType] }); return { error: null }; },
      remove: async ps => { calls.push({ remove: [b, ps] }); return { error: null }; } }) },
    auth: {
      getSession: async () => ({ data: { session } }),
      signInWithPassword: async (c) => { calls.push({ login: c }); return { error: loginError }; },
      signOut: async () => { calls.push({ logout: true }); return {}; },
      getUser: async () => ({ data: { user: session?.user ?? null } }),
    },
    removeAllChannels: async () => { calls.push({ unsub: true }); return []; },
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

// ---------- الملفات وصفحات السوشيال ----------
const file = (name, size, type = 'image/png') => ({ name, size, type });

test('uploadFile rejects > 50 MB without touching storage', async () => {
  const c = fakeClient();
  await assert.rejects(makeCloud(c).uploadFile(file('big.mp4', 52428801, 'video/mp4'), 'chat'), /الملف أكبر من 50 ميجا/);
  assert.equal(c.calls.filter(x => x.upload).length, 0);
});
test('uploadFile refuses unsupported file types without touching storage', async () => {
  const c = fakeClient();
  await assert.rejects(makeCloud(c).uploadFile(file('run.exe', 1000, 'application/x-msdownload'), 'chat'), /نوع الملف ده مش مدعوم/);
  await assert.rejects(makeCloud(c).uploadFile(file('page.html', 1000, 'text/html'), 'chat'), /نوع الملف ده مش مدعوم/);
  assert.equal(c.calls.filter(x => x.upload).length, 0);
});
test('fileAllowed takes images, video, pdf, zip and design/font files even with no type', () => {
  for (const f of [file('a.png', 1), file('c.mp4', 1, 'video/mp4'), file('d.pdf', 1, 'application/pdf'), file('t.psd', 1, ''),
    file('l.ai', 1, ''), file('x.fig', 1, ''), file('f.ttf', 1, ''), file('g.OTF', 1, ''), file('s.svg', 1, 'image/svg+xml'), file('k.zip', 1, 'application/x-zip-compressed')])
    assert.equal(fileAllowed(f), true, f.name);
  for (const f of [file('run.exe', 1, ''), file('x.js', 1, 'text/javascript'), file('noext', 1, '')]) assert.equal(fileAllowed(f), false, f.name);
});
test('uploadFile stores under chat/<uuid>/ in uploads bucket', async () => {
  const c = fakeClient();
  const f = await makeCloud(c).uploadFile(file('صورة 1.png', 1000), 'chat');
  assert.match(f.path, /^chat\/[0-9a-f-]{36}\/_1\.png$/);
  assert.deepEqual({ ...f, path: 'x' }, { path: 'x', name: 'صورة 1.png', type: 'image/png', bucket: 'uploads' });
  assert.deepEqual(c.calls[0].upload, ['uploads', f.path, 'image/png']);
});
test('sendMessage with files only uses placeholder text and files array', async () => {
  const c = fakeClient(); const cloud = makeCloud(c);
  const files = [{ path: 'chat/u/a.png', name: 'a.png', type: 'image/png', bucket: 'uploads' }];
  assert.equal(await cloud.sendMessage('  ', files), true);
  assert.deepEqual(c.calls.at(-1).value, { role: 'user', content: '📎 ملفات مرفقة', files });
});
test('approvePost with time sets scheduled and explicit; without time approved', async () => {
  const c = fakeClient(); const cloud = makeCloud(c);
  await cloud.approvePost('p1', '2026-12-15T16:00:00.000Z');
  assert.deepEqual([c.calls[0].table, c.calls[0].value, c.calls[0].filters], ['posts', { status: 'scheduled', scheduled_at: '2026-12-15T16:00:00.000Z', explicit: true }, [['id', 'p1']]]);
  await cloud.approvePost('p1');
  assert.deepEqual(c.calls[1].value, { status: 'approved', scheduled_at: null, explicit: true });
});
test('startConnect returns inserted id', async () => {
  const c = fakeClient();
  assert.equal(await makeCloud(c).startConnect('meta'), 'state-1');
  assert.deepEqual([c.calls[0].table, c.calls[0].value], ['social_connect', { platform: 'meta' }]);
});
test('fileUrl uses given bucket', async () => {
  assert.equal(await makeCloud(fakeClient()).fileUrl('chat/a.png', 'uploads'), 'https://signed/uploads/chat/a.png?e=3600');
});
test('library add/remove, rules, team switch, replies', async () => {
  const c = fakeClient(); const cloud = makeCloud(c);
  await cloud.addLibrary({ path: 'library/u/t.png', label: 'تمبلت', type: 'image/png' });
  await cloud.removeLibrary('library/u/t.png');
  await cloud.saveRules('fb', { mode: 'auto' }, null);
  await cloud.setTeamEnabled(false);
  await cloud.approveReply('r1', 'شكراً');
  await cloud.skipReply('r2');
  await cloud.rejectPost('p9');
  await cloud.editCaption('t1', 'جديد');
  await cloud.disconnect('fb');
  const sig = c.calls.map(x => x.upload ? 'upload' : x.remove ? `remove:${x.remove[0]}` : `${x.table}:${x.op}`);
  assert.deepEqual(sig, ['library_files:insert', 'library_files:delete', 'remove:uploads', 'social_accounts:update', 'settings:update', 'comment_replies:update', 'comment_replies:update', 'posts:update', 'post_targets:update', 'social_accounts:delete']);
  assert.deepEqual(c.calls[3].value, { rules: { mode: 'auto' }, rules_from: null });
  assert.deepEqual(c.calls[4].value, { team_enabled: false });
  assert.deepEqual(c.calls[5].value, { status: 'approved', reply_text: 'شكراً' });
  assert.deepEqual(c.calls[7].value, { status: 'rejected' });
});
test('message rows carry postId', async () => {
  const c = fakeClient({ msgs: [{ id: 1, role: 'assistant', content: 'x', status: 'done', files: [], post_id: 'p1', created_at: 'a' }] });
  assert.equal((await makeCloud(c).listMessages())[0].postId, 'p1');
});

test('logout drops the live update channels', async () => {
  const c = fakeClient();
  await makeCloud(c).logout();
  assert.ok(c.calls.some(x => x.unsub));
});
