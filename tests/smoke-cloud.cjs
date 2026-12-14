// يجرب وضع قاعدة البيانات في المتصفح بعميل Supabase مزيف (من غير نت)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:8765/';
const FAKE = `
window.__db = window.__db || { tasks: [], messages: [], profile: null, users: { 'boss@co.com': 'pass1234' }, session: null };
window.supabase = { createClient: () => {
  const db = window.__db, subs = [];
  const fire = () => subs.forEach(f => setTimeout(f, 0));
  const from = table => { const st = { op: 'select', f: [] }; const run = () => {
      if (st.op === 'select') return { data: table === 'tasks' ? [...db.tasks].sort((a,b)=>b.created_at-a.created_at) : table === 'messages' ? [...db.messages].reverse() : db.profile, error: null };
      if (st.op === 'insert') (table === 'messages' ? db.messages : db.tasks).push({ status: 'new', files: [], created_at: Date.now(), id: Math.random(), ...st.v });
      if (st.op === 'update') db.tasks.filter(t => t.id === st.f[0][1]).forEach(t => Object.assign(t, st.v));
      if (st.op === 'delete') db.tasks = db.tasks.filter(t => t.id !== st.f[0][1]);
      if (st.op === 'upsert') db.profile = st.v;
      fire(); return { data: null, error: null }; };
    const a = { select(){st.op='select';return a}, order(){return a}, insert(v){st.op='insert';st.v=v;return a}, update(v){st.op='update';st.v=v;return a},
      upsert(v){st.op='upsert';st.v=v;return a}, delete(){st.op='delete';return a}, eq(c,v){st.f.push([c,v]);return a}, neq(){return a}, limit(){return a},
      maybeSingle(){return Promise.resolve(run())}, then(r,j){return Promise.resolve(run()).then(r,j)} }; return a; };
  return { from, storage: { from: () => ({ createSignedUrl: async p => ({ data: { signedUrl: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2210%22 height=%2210%22/%3E' }, error: null }) }) },
    channel: () => { const ch = { on(_, __, cb){ subs.push(cb); return ch; }, subscribe(){ return ch; } }; return ch; },
    auth: {
      getSession: async () => ({ data: { session: db.session } }),
      getUser: async () => ({ data: { user: db.session && { email: db.session.email } } }),
      signInWithPassword: async ({ email, password }) => db.users[email] === password ? (db.session = { email }, { error: null }) : { error: { message: 'bad' } },
      signOut: async () => { db.session = null; return {}; },
    } };
} };`;
(async () => {
  const b = await chromium.launch(); const errors = []; const r = {};
  // 1) المكتبة الحقيقية بتحمل وفيها createClient
  { const p = await b.newPage(); await p.goto(BASE + 'vendor/supabase.js'); await p.setContent('<script src="' + BASE + 'vendor/supabase.js"></script>');
    r.realLib = await p.evaluate(() => typeof window.supabase?.createClient); await p.close(); }
  // 2) وضع الأونلاين بعميل مزيف
  const ctx = await b.newContext({ viewport: { width: 375, height: 812 } });
  await ctx.route('**/js/config.js', rt => rt.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://x.supabase.co'; export const SUPABASE_KEY='sb_publishable_test';" }));
  await ctx.route('**/vendor/supabase.js', rt => rt.fulfill({ contentType: 'text/javascript', body: FAKE }));
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await p.goto(BASE); await p.waitForFunction(() => document.querySelector('#lockTitle').textContent);
  r.title = await p.textContent('#lockTitle'); r.hint = await p.textContent('#lockHint'); r.pass2Hidden = await p.isHidden('#lockPass2Row');
  await p.fill('#lockUser', 'boss@co.com'); await p.fill('#lockPass', 'nope'); await p.click('#lockBtn');
  await p.waitForSelector('#lockErr:not([hidden])'); r.wrong = await p.textContent('#lockErr');
  await p.fill('#lockPass', 'pass1234'); await p.click('#lockBtn');
  await p.waitForFunction(() => !document.body.classList.contains('locked'));
  // الشات
  r.chatVisible = await p.isVisible('#chatForm');
  r.chips = await p.locator('[data-suggest]').count();
  await p.fill('#chatInput', 'عايز حملة رمضان'); await p.click('#chatSend');
  await p.waitForFunction(() => window.__db.messages.length === 1);
  r.sent = await p.evaluate(() => [window.__db.messages[0].role, window.__db.messages[0].content]);
  r.waiting = await p.textContent('#chatList');
  await p.evaluate(() => { const db = window.__db; db.messages[0].status = 'working';
    db.messages.push({ id: 'a1', role: 'assistant', content: '✅ المصمم — بوست\n\nعملت البوست', status: 'done', files: [{ path: 't/1.png', name: 'post.png', type: 'image/png' }], created_at: Date.now() }); });
  await p.fill('#chatInput', 'كمان كابشن'); await p.click('#chatSend');
  await p.waitForSelector('.msg.assistant img');
  r.assistantShown = await p.textContent('.msg.assistant');
  await p.screenshot({ path: require('os').tmpdir() + '/chat.png' });
  await p.click('[data-tab="board"]'); await p.fill('#taskTitle', 'ريل العرض'); await p.click('#taskForm .btn');
  await p.waitForSelector('.col.todo .task'); await p.click('.col.todo [data-move]');
  await p.waitForSelector('.col.doing .task');
  await p.click('[data-tab="brand"]'); await p.fill('input[name=brand]', 'Elite'); await p.click('#profileForm .btn');
  r.who = await p.textContent('#whoami'); r.sync = await p.textContent('#syncNote');
  r.db = await p.evaluate(() => ({ tasks: window.__db.tasks.map(t => [t.title, t.employee_id, t.status]), brand: window.__db.profile?.brand }));
  // تغيير من "جهاز تاني" يظهر لوحده
  await p.evaluate(() => { window.__db.tasks.push({ id: 'other', title: 'من الموبايل', employee_id: 'researcher', status: 'todo', created_at: Date.now() }); });
  await p.click('[data-tab="board"]'); await p.fill('#taskTitle', 'تاني'); await p.click('#taskForm .btn');
  await p.waitForFunction(() => document.body.textContent.includes('من الموبايل'), null, { timeout: 3000 }); r.remoteShows = true;
  await p.click('[data-tab="brand"]'); await p.click('#logoutBtn'); r.afterLogout = await p.textContent('#lockTitle');
  r.forgotHidden = await p.isHidden('#forgotBtn');
  console.log(r, 'errors:', errors); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
