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
      upload: async (p, file, o) => { db.uploads.push({ bucket, path: p, size: file.size, type: o && o.contentType }); return { error: null }; },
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

  // @@PAGES@@
  console.log('SMOKE SOCIAL PASSED');
  await b.close();
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
