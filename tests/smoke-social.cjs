// يجرب الملفات المرفقة ومكتبة البراند وتبويب صفحاتي في المتصفح بعميل Supabase مزيف (من غير نت)
// التشغيل: python3 -m http.server 8765 (من فولدر المشروع) وبعدين: node tests/smoke-social.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const BASE = process.argv[2] || 'http://localhost:8765/';

const FAKE = `
window.__db = window.__db || { messages: [], tasks: [], profile: [], library_files: [], social_accounts: [], posts: [], post_targets: [],
  comment_replies: [], activity: [], settings: [{ id: 1, team_enabled: true }], social_connect: [], uploads: [], removed: [],
  users: { 'boss@co.com': 'pass1234' }, session: null };
window.supabase = { createClient: () => {
  const db = window.__db, subs = [];
  const fire = () => subs.forEach(f => setTimeout(f, 0));
  const from = table => {
    const st = { op: 'select', f: [] };
    const match = r => st.f.every(fn => fn(r));
    const run = () => {
      const rows = db[table] = db[table] || [];
      let out = null;
      if (st.op === 'select') {
        out = rows.filter(match);
        if (st.order) { const [c, asc] = st.order; out = [...out].sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1)); }
        if (st.sel && st.sel.includes('post_targets(')) out = out.map(p => ({ ...p, post_targets: db.post_targets.filter(t => t.post_id === p.id) }));
        if (st.limit) out = out.slice(0, st.limit);
      } else if (st.op === 'insert' || st.op === 'upsert') {
        out = (Array.isArray(st.v) ? st.v : [st.v]).map(v => {
          const old = st.op === 'upsert' && rows.find(r => r.id === v.id);
          if (old) return Object.assign(old, v);
          const row = { id: 'id' + Math.random().toString(36).slice(2), created_at: new Date().toISOString(),
            ...(table === 'messages' ? { status: 'new', files: [] } : {}), ...v };
          rows.push(row); return row;
        });
      } else if (st.op === 'update') { out = rows.filter(match); out.forEach(r => Object.assign(r, st.v)); }
      else if (st.op === 'delete') { out = rows.filter(match); db[table] = rows.filter(r => !match(r)); }
      if (st.op !== 'select') fire();
      return { data: st.single ? (out && out[0]) || null : out, error: null };
    };
    const a = {
      select(s) { if (st.op === 'select') st.sel = s; return a; },
      insert(v) { st.op = 'insert'; st.v = v; return a; }, upsert(v) { st.op = 'upsert'; st.v = v; return a; },
      update(v) { st.op = 'update'; st.v = v; return a; }, delete() { st.op = 'delete'; return a; },
      eq(c, v) { st.f.push(r => r[c] === v); return a; }, neq(c, v) { st.f.push(r => r[c] !== v); return a; }, in(c, vs) { st.f.push(r => vs.includes(r[c])); return a; },
      order(c, o = {}) { st.order = [c, o.ascending !== false]; return a; }, limit(n) { st.limit = n; return a; },
      maybeSingle() { st.single = true; return Promise.resolve(run()); }, single() { st.single = true; return Promise.resolve(run()); },
      then(r, j) { return Promise.resolve(run()).then(r, j); },
    };
    return a;
  };
  const img = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2210%22 height=%2210%22/%3E';
  return { from,
    storage: { from: bucket => ({
      createSignedUrl: async p => ({ data: { signedUrl: img }, error: null }),
      upload: async (p, file, o) => { if (String(file.name).includes('boom')) return { error: { message: 'net' } }; db.uploads.push({ bucket, path: p, size: file.size, type: o && o.contentType }); return { error: null }; },
      remove: async ps => { db.removed.push(...ps); return { error: null }; } }) },
    channel: () => { const ch = { on(_, __, cb) { subs.push(cb); return ch; }, subscribe() { return ch; } }; return ch; },
    auth: {
      getSession: async () => ({ data: { session: db.session } }),
      getUser: async () => ({ data: { user: db.session && { email: db.session.email } } }),
      signInWithPassword: async ({ email, password }) => db.users[email] === password ? (db.session = { email }, { error: null }) : { error: { message: 'bad' } },
      signOut: async () => { db.session = null; return {}; },
    } };
} };`;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function start(b, { config, seed } = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('**/js/config.js', rt => rt.fulfill({ contentType: 'text/javascript', body: config ||
    "export const SUPABASE_URL='https://x.supabase.co'; export const SUPABASE_KEY='sb_publishable_test'; export const META_APP_ID='123'; export const TIKTOK_CLIENT_KEY='tk1'; export const SOCIAL_AUTH_URL='https://x.supabase.co/functions/v1/social-auth';" }));
  await ctx.route('**/vendor/supabase.js', rt => rt.fulfill({ contentType: 'text/javascript', body: FAKE }));
  if (seed) await ctx.addInitScript(seed);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  return { ctx, p, errors };
}
async function login(p, url = BASE) {
  await p.goto(url); await p.waitForFunction(() => document.querySelector('#lockTitle').textContent);
  await p.fill('#lockUser', 'boss@co.com'); await p.fill('#lockPass', 'pass1234'); await p.click('#lockBtn');
  await p.waitForFunction(() => !document.body.classList.contains('locked'));
}
const toastHas = (p, re) => p.waitForFunction(src => { const t = document.querySelector('#toast'); return t && !t.hidden && new RegExp(src).test(t.textContent); }, re.source, { timeout: 5000 });
const toastText = p => p.waitForSelector('#toast:not([hidden])').then(() => p.textContent('#toast'));

(async () => {
  const b = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));
  const big = path.join(tmp, 'big.mp4'); fs.writeFileSync(big, Buffer.alloc(52428801));

  // ---------- الملفات المرفقة في الشات ----------
  {
    const { p, errors, ctx } = await start(b);
    await login(p);
    await p.setInputFiles('#chatFiles', { name: 'a.png', mimeType: 'image/png', buffer: PNG });
    await p.waitForSelector('#chatChips .file-chip');
    assert.equal(await p.locator('#chatChips .file-chip').count(), 1);
    await p.fill('#chatInput', 'حط ده في بوست'); await p.click('#chatSend');
    await p.waitForFunction(() => window.__db.messages.length === 1);
    const m = await p.evaluate(() => window.__db.messages[0]);
    assert.equal(m.content, 'حط ده في بوست'); assert.equal(m.files.length, 1); assert.equal(m.files[0].bucket, 'uploads');
    assert.match(m.files[0].path, /^chat\//);
    assert.equal(await p.evaluate(() => window.__db.uploads.length), 1);
    assert.equal(await p.locator('#chatChips .file-chip').count(), 0, 'chips cleared after send');
    await p.waitForSelector('.msg.user img');

    await p.setInputFiles('#chatFiles', big);
    assert.equal(await toastText(p), 'الملف أكبر من 50 ميجا');
    assert.equal(await p.locator('#chatChips .file-chip').count(), 0);
    assert.equal(await p.evaluate(() => window.__db.messages.length), 1);

    // ⭐ مكتبة: الملف يتحفظ في المكتبة كمان
    await p.setInputFiles('#chatFiles', { name: 'tmpl.png', mimeType: 'image/png', buffer: PNG });
    await p.click('#chatChips [data-star]');
    await p.click('#chatSend');
    await p.waitForFunction(() => window.__db.messages.length === 2);
    const lib = await p.evaluate(() => window.__db.library_files);
    assert.equal(lib.length, 1); assert.match(lib[0].path, /^chat\//);

    // نوع مش مدعوم يترفض وقت الاختيار
    await p.setInputFiles('#chatFiles', { name: 'run.exe', mimeType: 'application/x-msdownload', buffer: PNG });
    await toastHas(p, /نوع الملف ده مش مدعوم/);
    assert.equal(await p.locator('#chatChips .file-chip').count(), 0);

    // لو ملف فشل في الرفع، مفيش حاجة تتضاف للمكتبة ولا رسالة تتبعت
    await p.setInputFiles('#chatFiles', [{ name: 'tmpl2.png', mimeType: 'image/png', buffer: PNG }, { name: 'boom.png', mimeType: 'image/png', buffer: PNG }]);
    await p.click('#chatChips [data-star]');
    await p.click('#chatSend');
    await toastHas(p, /الرفع فشل/);
    assert.equal(await p.evaluate(() => window.__db.library_files.length), 1, 'no library row when a later upload fails');
    assert.equal(await p.evaluate(() => window.__db.messages.length), 2);
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ---------- مكتبة البراند ----------
  {
    const { p, errors, ctx } = await start(b);
    await login(p);
    await p.click('[data-tab="brand"]');
    p.once('dialog', d => d.accept('تمبلت بوست'));
    await p.setInputFiles('#libFile', { name: 'post.png', mimeType: 'image/png', buffer: PNG });
    await p.waitForSelector('#libGrid .lib-item');
    assert.ok((await p.textContent('#libGrid')).includes('تمبلت بوست'));
    const lib = await p.evaluate(() => window.__db.library_files);
    assert.equal(lib.length, 1); assert.match(lib[0].path, /^library\//); assert.equal(lib[0].label, 'تمبلت بوست');
    await p.click('#libGrid [data-libdel]');
    await p.waitForFunction(() => window.__db.library_files.length === 0);
    assert.equal(await p.evaluate(() => window.__db.removed.length), 1);
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ---------- صفحاتي ----------
  const SEED = `window.__db = { messages: [{ id: 'mm1', role: 'assistant', content: '📝 بوست مقترح', status: 'done', files: [], post_id: 'P1', created_at: '2026-12-14T09:00:00Z' }],
    tasks: [], profile: [], library_files: [], social_connect: [], uploads: [], removed: [],
    settings: [{ id: 1, team_enabled: true }],
    social_accounts: [{ id: 'fb', platform: 'facebook', external_id: 'p1', name: 'Elite Page', status: 'connected', rules: {}, connected_at: '1' },
      { id: 'ig', platform: 'instagram', external_id: 'ig1', name: '@elite', status: 'needs_reconnect', rules: {}, rules_from: 'fb', connected_at: '2' }],
    posts: [{ id: 'P1', origin: 'shift', title: 'نصيحة اليوم', status: 'proposed', files: [{ path: 's/1.png', name: '1.png', type: 'image/png', bucket: 'outputs' }], review: { pass: true, reasons: [] }, created_at: '2026-12-14T09:00:00Z' },
      { id: 'P3', origin: 'chat', title: 'عرض الشتا', status: 'proposed', files: [], review: { pass: false, reasons: ['فيه سعر'] }, created_at: '2026-12-14T08:00:00Z' },
      { id: 'P2', origin: 'shift', title: 'بوست قديم', status: 'done', files: [], created_at: '2026-12-13T09:00:00Z' }],
    post_targets: [{ id: 'T1', post_id: 'P1', account_id: 'fb', caption: 'كابشن فيس', status: 'pending' }, { id: 'T2', post_id: 'P1', account_id: 'ig', caption: 'كابشن انستا', status: 'pending' },
      { id: 'T3', post_id: 'P3', account_id: 'fb', caption: 'خصم', status: 'pending' }, { id: 'T4', post_id: 'P2', account_id: 'fb', caption: 'قديم', status: 'published', permalink: 'https://fb/p' }],
    comment_replies: [{ id: 'R1', account_id: 'fb', comment_id: 'c1', comment_text: 'حلو قوي', reply_text: 'شكراً', status: 'proposed', created_at: '2026-12-14T09:00:00Z' },
      { id: 'R2', account_id: 'fb', comment_id: 'c2', comment_text: 'المنتج وصل بايظ', reply_text: '', status: 'escalated', created_at: '2026-12-14T09:01:00Z' }],
    activity: [{ id: 1, account_id: 'fb', kind: 'post', summary: 'بوست قديم', link: 'https://fb/p', created_at: '2026-12-13T09:00:00Z' }],
    users: { 'boss@co.com': 'pass1234' }, session: null };`;
  {
    const { p, errors, ctx } = await start(b, { seed: SEED });
    await login(p, BASE + '#pages?connected=1');
    assert.equal(await toastText(p), 'اتربطت ✓');
    assert.ok(await p.isVisible('#tab-pages'), 'pages tab opened from the link');
    assert.equal(await p.locator('#tab-pages .acc').count(), 2);
    assert.ok((await p.textContent('#tab-pages')).includes('الربط اتقطع'));
    assert.equal(await p.locator('#tab-pages [data-card]').count(), 2, 'two proposals waiting');
    assert.ok((await p.textContent('#tab-pages')).includes('فيه سعر'));
    assert.ok((await p.textContent('#tab-pages')).includes('المنتج وصل بايظ'));
    await p.screenshot({ path: require('os').tmpdir() + '/pages.png', fullPage: true });

    await p.click('[data-approve="P1"]');
    await p.waitForFunction(() => window.__db.posts.find(x => x.id === 'P1').status === 'approved');
    assert.equal(await p.evaluate(() => window.__db.posts.find(x => x.id === 'P1').explicit), true);

    await p.click('[data-schedule="P3"]');
    await p.fill('#sched-P3', '2026-12-20T18:00');
    await p.click('[data-schedok="P3"]');
    await p.waitForFunction(() => window.__db.posts.find(x => x.id === 'P3').status === 'scheduled');
    assert.equal(await p.evaluate(() => window.__db.posts.find(x => x.id === 'P3').scheduled_at), '2026-12-20T16:00:00.000Z');

    await p.fill('[data-replytext="R1"]', 'شكراً يا فندم ❤️');
    await p.click('[data-sendreply="R1"]');
    await p.waitForFunction(() => window.__db.comment_replies.find(x => x.id === 'R1').status === 'approved');
    assert.equal(await p.evaluate(() => window.__db.comment_replies.find(x => x.id === 'R1').reply_text), 'شكراً يا فندم ❤️');

    p.once('dialog', d => d.accept());
    await p.click('#teamToggle');
    await p.waitForFunction(() => window.__db.settings[0].team_enabled === false);
    await p.waitForFunction(() => document.querySelector('#teamToggle').textContent.includes('شغّل'));

    await p.click('[data-rules="fb"]');
    await p.fill('#rulesForm [name=from]', '22:00'); await p.fill('#rulesForm [name=to]', '10:00');
    await p.click('#rulesForm button[type=submit]');
    await toastHas(p, /قبل/);
    assert.equal(await p.evaluate(() => document.querySelector('#sheet').open), true, 'sheet stays open to fix it');
    assert.equal(await p.evaluate(() => { const t = document.querySelector('#toast'), r = t.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t.contains(hit); }), true, 'toast visible above the open sheet');
    await p.fill('#rulesForm [name=from]', '10:00'); await p.fill('#rulesForm [name=to]', '22:00');
    await p.fill('#rulesForm [name=perDay]', '3');
    await p.selectOption('#rulesForm [name=mode]', 'auto');
    await p.fill('#rulesForm [name=pillars]', 'نصايح\nعروض');
    await p.click('#rulesForm button[type=submit]');
    await p.waitForFunction(() => window.__db.social_accounts[0].rules.perDay === 3);
    const fbRules = await p.evaluate(() => window.__db.social_accounts[0].rules);
    assert.equal(fbRules.mode, 'auto'); assert.deepEqual(fbRules.pillars, ['نصايح', 'عروض']);

    await p.click('[data-rules="ig"]');
    assert.equal(await p.isChecked('#rulesForm [name=same]'), true, 'ig follows fb rules');
    await p.click('#sheet .x');

    // افتح الكارت من الشات
    await p.click('[data-tab="chat"]');
    await p.click('[data-opencard="P1"]');
    await p.waitForFunction(() => document.querySelector('#tab-pages').classList.contains('active'));

    // الربط بيروح لفيسبوك بالبيانات الصح
    const req = p.waitForRequest(r => r.url().startsWith('https://www.facebook.com/'));
    await ctx.route('https://www.facebook.com/**', rt => rt.fulfill({ body: 'ok' }));
    await p.click('#connectMeta');
    const u = new URL((await req).url());
    assert.equal(u.searchParams.get('client_id'), '123');
    assert.equal(u.searchParams.get('redirect_uri'), 'https://x.supabase.co/functions/v1/social-auth/meta');
    assert.match(u.searchParams.get('state'), /^id\w+/, 'state is the inserted social_connect id (the page has left, so check its shape)');
    assert.deepEqual(errors.filter(e => !/ERR_|net::/.test(e)), []);
    await ctx.close();
  }
  // من غير إعدادات Meta: زرار الربط مقفول وبيقول محتاج إعداد
  {
    const { p, ctx } = await start(b, { seed: SEED, config: "export const SUPABASE_URL='https://x.supabase.co'; export const SUPABASE_KEY='k';" });
    await login(p);
    await p.click('[data-tab="pages"]');
    assert.equal(await p.isDisabled('#connectMeta'), true);
    assert.ok((await p.textContent('#tab-pages')).includes('محتاج إعداد'));
    await ctx.close();
  }
  // الوضع المحلي: مفيش تبويب صفحاتي
  {
    const { p, ctx } = await start(b, { config: "export const SUPABASE_URL=''; export const SUPABASE_KEY='';" });
    await p.goto(BASE); await p.waitForFunction(() => document.querySelector('#lockTitle').textContent);
    assert.equal(await p.isHidden('[data-tab="pages"]'), true);
    await ctx.close();
  }
  console.log('SMOKE SOCIAL PASSED');
  await b.close();
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
