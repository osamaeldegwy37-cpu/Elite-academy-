import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATUSES, createTask, moveTask, deleteTask, loadTasks, saveTasks } from '../js/board.js';
import { fillPrompt } from '../js/prompts.js';

const mem = (init = {}) => { const s = { ...init }; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, _s: s }; };

test('statuses', () => assert.deepEqual(STATUSES, ['todo', 'doing', 'done']));
test('createTask builds todo task', () => {
  const t = createTask('  بوست عن العروض ', 'designer', 1000);
  assert.equal(t.title, 'بوست عن العروض'); assert.equal(t.employeeId, 'designer');
  assert.equal(t.status, 'todo'); assert.equal(t.createdAt, 1000); assert.ok(t.id);
});
test('createTask rejects empty title', () => { assert.equal(createTask('   ', 'x'), null); assert.equal(createTask('', 'x'), null); });
test('moveTask changes only target, ignores bad status', () => {
  const a = createTask('a', 'x', 1), b = createTask('b', 'x', 2);
  const moved = moveTask([a, b], a.id, 'done');
  assert.equal(moved[0].status, 'done'); assert.equal(moved[1].status, 'todo'); assert.equal(a.status, 'todo');
  assert.equal(moveTask([a], a.id, 'nope')[0].status, 'todo');
});
test('deleteTask removes', () => { const a = createTask('a', 'x'); assert.deepEqual(deleteTask([a], a.id), []); });
test('save/load roundtrip', () => { const s = mem(); const a = createTask('a', 'x'); saveTasks(s, [a]); assert.deepEqual(loadTasks(s), [a]); });
test('load tolerates missing/corrupt data', () => {
  assert.deepEqual(loadTasks(mem()), []);
  assert.deepEqual(loadTasks(mem({ 'ai-company:tasks': '{bad' })), []);
  assert.deepEqual(loadTasks(mem({ 'ai-company:tasks': '{"a":1}' })), []);
  assert.deepEqual(loadTasks(null), []);
});
test('fillPrompt substitutes profile', () => {
  assert.equal(fillPrompt('براند {brand} في {niche} لـ {audience} على {platform}', { brand: 'إيليت', niche: 'التعليم', audience: 'الطلبة', platform: 'إنستجرام' }),
    'براند إيليت في التعليم لـ الطلبة على إنستجرام');
});
test('fillPrompt with empty profile uses neutral text', () => {
  const out = fillPrompt('{brand} {niche} {audience} {platform}', {});
  assert.ok(!out.includes('undefined') && !out.includes('{'));
  assert.ok(!fillPrompt('{brand}', null).includes('undefined'));
});

// ---------- صفحاتي ----------
import { metaLoginUrl, tiktokLoginUrl, redirectFor, rulesToForm, formToRules, rulesProblem, safeHref, statusLabel, cairoLocalToIso, isoToCairoLocal, DEFAULT_RULES as APP_RULES } from '../js/social.js';
import { DEFAULT_RULES as WORKER_RULES } from '../worker/social/rules.mjs';

test('metaLoginUrl encodes redirect, state and scopes', () => {
  const u = new URL(metaLoginUrl({ appId: '123', redirect: 'https://x.supabase.co/functions/v1/social-auth?platform=meta', state: 's1' }));
  assert.equal(u.origin + u.pathname, 'https://www.facebook.com/v21.0/dialog/oauth');
  assert.equal(u.searchParams.get('client_id'), '123'); assert.equal(u.searchParams.get('state'), 's1');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://x.supabase.co/functions/v1/social-auth?platform=meta');
  assert.match(u.searchParams.get('scope'), /instagram_content_publish/); assert.equal(u.searchParams.get('response_type'), 'code');
});
test('metaLoginUrl with a Login-for-Business config id sends config_id instead of scope', () => {
  const u = new URL(metaLoginUrl({ appId: '1', redirect: 'r', state: 's', configId: 'cfg9' }));
  assert.equal(u.searchParams.get('config_id'), 'cfg9'); assert.equal(u.searchParams.get('scope'), null);
});
test('redirectFor uses a path per platform (TikTok refuses query strings)', () => {
  assert.equal(redirectFor('https://x.supabase.co/functions/v1/social-auth', 'tiktok'), 'https://x.supabase.co/functions/v1/social-auth/tiktok');
});
test('tiktokLoginUrl', () => {
  const u = new URL(tiktokLoginUrl({ clientKey: 'tk', redirect: 'https://r?platform=tiktok', state: 's2' }));
  assert.equal(u.origin + u.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(u.searchParams.get('client_key'), 'tk'); assert.equal(u.searchParams.get('scope'), 'user.info.basic,video.upload');
});
test('formToRules(rulesToForm(DEFAULT_RULES)) round-trips; app and worker defaults match', () => {
  assert.deepEqual(formToRules(rulesToForm(APP_RULES)), { ...WORKER_RULES });
  assert.deepEqual({ ...APP_RULES }, { ...WORKER_RULES });
  const f = rulesToForm(APP_RULES);
  assert.equal(f.escalate, 'شكوى\nاسترجاع فلوس\nسؤال عن السعر');
  assert.deepEqual(formToRules({ ...f, perDay: '3', pillars: 'نصايح\n\n عروض ', days: ['1', '3'] }).pillars, ['نصايح', 'عروض']);
  assert.equal(formToRules({ ...f, perDay: '3' }).perDay, 3);
  assert.deepEqual(formToRules({ ...f, days: ['1', '3'] }).days, [1, 3]);
});
test('statusLabel', () => {
  assert.equal(statusLabel({ status: 'published' }), 'منشور ✓');
  assert.equal(statusLabel({ status: 'failed', error: 'النشر فشل: x' }), 'فشل: النشر فشل: x');
  assert.equal(statusLabel({ status: 'draft_sent' }), 'مسودة على تيك توك — انشره من التطبيق');
  assert.equal(statusLabel({ status: 'pending' }, { status: 'proposed' }), 'مستني موافقتك');
  assert.equal(statusLabel({ status: 'pending' }, { status: 'scheduled' }), 'متجدول');
});
test('Cairo local time ↔ ISO (winter and summer)', () => {
  assert.equal(cairoLocalToIso('2026-12-15T18:00'), '2026-12-15T16:00:00.000Z');
  assert.equal(cairoLocalToIso('2026-07-15T18:00'), '2026-07-15T15:00:00.000Z');
  assert.equal(isoToCairoLocal('2026-12-15T16:00:00.000Z'), '2026-12-15T18:00');
  assert.equal(cairoLocalToIso(''), null);
});

test('rulesProblem flags a posting window that ends before it starts', () => {
  assert.equal(rulesProblem({ ...APP_RULES, from: '10:00', to: '22:00' }), null);
  assert.match(rulesProblem({ ...APP_RULES, from: '22:00', to: '10:00' }), /قبل/);
  assert.match(rulesProblem({ ...APP_RULES, from: '12:00', to: '12:00' }), /قبل/);
  assert.equal(rulesProblem({ ...APP_RULES, mode: 'off', from: '22:00', to: '10:00' }), null, 'stopped page needs no window');
});

test('safeHref only lets web links through', () => {
  assert.equal(safeHref('https://facebook.com/p/1'), 'https://facebook.com/p/1');
  assert.equal(safeHref('http://x.com'), 'http://x.com');
  assert.equal(safeHref('javascript:alert(1)'), '');
  assert.equal(safeHref(' JavaScript:alert(1)'), '');
  assert.equal(safeHref('data:text/html,x'), '');
  assert.equal(safeHref(null), '');
});
