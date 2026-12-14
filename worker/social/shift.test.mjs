import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fakeDb } from '../test-helpers.mjs';
import { makeShift } from './shift.mjs';
import { makePublisher } from './publish.mjs';

const NOON = new Date('2026-12-14T10:00:00Z');   // الاتنين 12:00 القاهرة
const SUNDAY = new Date('2026-12-13T08:30:00Z'); // الأحد 10:30 القاهرة

function setup({ rules = {}, now = NOON, extra = {}, comments = [], decisions = [], review = '{"pass":true,"reasons":[]}', accounts } = {}) {
  const WORK = mkdtempSync(join(tmpdir(), 'shift-'));
  const sb = fakeDb({
    settings: [{ id: 1, team_enabled: true }],
    social_accounts: accounts || [
      { id: 'fb', platform: 'facebook', external_id: 'p1', name: 'Elite', status: 'connected', rules: { ...rules } },
      { id: 'ig', platform: 'instagram', external_id: 'ig1', name: '@elite', status: 'connected', rules: {}, rules_from: 'fb' },
      { id: 'tt', platform: 'tiktok', external_id: 'o1', name: 'TT', status: 'connected', rules: { mode: 'auto' } }],
    social_tokens: [{ account_id: 'fb', access_token: 'TFB' }, { account_id: 'ig', access_token: 'TIG' }, { account_id: 'tt', access_token: 'TTT', expires_at: '2027-01-01T00:00:00Z' }],
    posts: [], post_targets: [], comment_replies: [], activity: [], library_files: [], ...extra,
  });
  const calls = [];
  const meta = {
    listComments: async a => { calls.push(['list', a.platform]); return a.platform === 'facebook' ? comments : []; },
    reply: async a => { calls.push(['reply', a]); return { id: 'r1' }; },
    publishFacebook: async a => { calls.push(['fb', a]); return { id: 'p1_1', permalink: 'L1' }; },
    publishInstagram: async a => { calls.push(['ig', a]); return { id: 'm1', permalink: 'L2' }; },
    findRecent: async () => null,
    insights: async a => [{ id: 'x' + a.platform, permalink: 'P' + a.platform, text: 'بوست ' + a.platform, reach: a.platform === 'facebook' ? 500 : 900, likes: 10, comments: 2 }],
  };
  const tiktok = { ensureToken: async r => ({ ...r, changed: false }), uploadDraft: async () => ({ publish_id: 'x' }) };
  const prompts = [];
  const hooks = {};
  const runClaude = async (p, { json } = {}) => {
    prompts.push(p);
    if (hooks.onClaude) hooks.onClaude(p);
    if (p.includes('الكومنتات الجديدة')) return JSON.stringify(decisions);
    if (p.includes('جهّز البوست النهائي')) return JSON.stringify({ title: 'نصيحة اليوم', captions: { fb: 'كابشن فيس', ig: 'كابشن انستا' }, files: ['post.png'] });
    if (p.includes('راجع البوست')) return review;
    const out = (p.match(/بالظبط: (\S+)/) || [])[1];
    if (out && p.includes('"المصمم"')) writeFileSync(join(WORK, out, 'post.png'), 'PNG');
    return 'تم';
  };
  const publisher = makePublisher({ sb, meta, tiktok, now: () => now });
  const shift = makeShift({ sb, meta, publisher, runClaude, WORK, now: () => now });
  return { sb, calls, prompts, hooks, shift };
}
const msgs = sb => (sb.db.messages || []).filter(m => m.role === 'assistant').map(m => m.content);

test('no work outside shift hours', async () => {
  const r = setup({ now: new Date('2026-12-13T23:30:00Z') }); // 01:30 القاهرة
  assert.deepEqual(await r.shift.run(), { replies: 0, proposals: 0, published: 0 });
  assert.equal(r.calls.length, 0); assert.equal(r.prompts.length, 0);
});

test('ask mode makes a proposal card; auto + pass publishes', async () => {
  const a = setup();
  const out = await a.shift.run();
  assert.equal(out.proposals, 1);
  const [post] = a.sb.db.posts;
  assert.equal(post.status, 'proposed'); assert.equal(post.origin, 'shift'); assert.equal(post.explicit, false); assert.equal(post.slot, '2026-12-14#0');
  assert.equal(post.files[0].bucket, 'outputs');
  assert.ok(a.sb.db.messages.some(m => m.post_id === post.id));
  assert.ok(!a.calls.some(c => c[0] === 'fb'));
  const b = setup({ rules: { mode: 'auto' } });
  const outB = await b.shift.run();
  assert.equal(outB.published, 2);
  assert.deepEqual(b.calls.filter(c => c[0] === 'fb' || c[0] === 'ig').map(c => c[0]), ['fb', 'ig']);
});

test('fb+ig sharing rules get one post with two targets; tiktok never gets a shift post', async () => {
  const r = setup({ rules: { mode: 'auto' } });
  await r.shift.run();
  assert.equal(r.sb.db.posts.length, 1);
  assert.deepEqual(r.sb.db.post_targets.map(t => t.account_id).sort(), ['fb', 'ig']);
  assert.ok(r.prompts.some(p => p.includes('PNG') && p.includes('مفيش فيديو')));
});

test('auto + failed review becomes a card, not a post', async () => {
  const r = setup({ rules: { mode: 'auto' }, review: '{"pass":false,"reasons":["برة المواضيع"]}' });
  await r.shift.run();
  assert.equal(r.sb.db.posts[0].status, 'proposed');
  assert.ok(!r.calls.some(c => c[0] === 'fb'));
  assert.ok(msgs(r.sb).some(m => m.includes('برة المواضيع')));
});

test('kill switch read right before each publish', async () => {
  const r = setup({ rules: { mode: 'auto' } });
  r.hooks.onClaude = p => { if (p.includes('راجع البوست')) r.sb.db.settings[0].team_enabled = false; };
  await r.shift.run();
  assert.ok(!r.calls.some(c => c[0] === 'fb' || c[0] === 'ig'));
  assert.notEqual(r.sb.db.posts[0]?.status, 'done');
});

test('no new proposal while slot used or 3 open', async () => {
  const used = setup({ extra: { posts: [{ id: 'old', origin: 'shift', slot: '2026-12-14#0', status: 'proposed', created_at: '2026-12-14T08:00:00Z' }],
    post_targets: [{ id: 't', post_id: 'old', account_id: 'fb', caption: 'c', status: 'pending' }] } });
  assert.equal((await used.shift.run()).proposals, 0);
  const open = Array.from({ length: 3 }, (_, i) => ({ id: 'o' + i, origin: 'chat', slot: null, status: 'proposed', created_at: '2026-12-14T08:00:00Z' })); // كروت الشات مابتقعش، وبتتحسب في الحد
  const full = setup({ extra: { posts: open, post_targets: open.map(p => ({ id: 't' + p.id, post_id: p.id, account_id: 'fb', caption: 'c', status: 'pending' })) } });
  assert.equal((await full.shift.run()).proposals, 0);
});

test('old proposals expire', async () => {
  const r = setup({ rules: { mode: 'off' }, extra: { posts: [
    { id: 'a', origin: 'shift', slot: '2026-12-13#0', status: 'proposed', created_at: '2026-12-13T08:00:00Z' },
    { id: 'b', origin: 'shift', slot: '2026-12-14#0', status: 'proposed', created_at: '2026-12-14T08:00:00Z' },
    { id: 'c', origin: 'chat', slot: null, status: 'proposed', created_at: '2026-12-10T08:00:00Z' }] } });
  await r.shift.run();
  assert.deepEqual(r.sb.db.posts.map(p => p.status), ['expired', 'proposed', 'proposed']);
});

const C = (id, text) => ({ id, postId: 'p1_1', text, from: 'Ali', created: '2026-12-14T09:00:00Z' });

test('escalated comment notifies owner and is not answered', async () => {
  const r = setup({ rules: { mode: 'off', comments: 'auto' }, comments: [C('c1', 'المنتج وصل بايظ')], decisions: [{ comment_id: 'c1', action: 'escalate', text: '' }] });
  await r.shift.run();
  assert.equal(r.sb.db.comment_replies[0].status, 'escalated');
  assert.ok(!r.calls.some(c => c[0] === 'reply'));
  assert.ok(msgs(r.sb).some(m => m.includes('كومنت محتاج ردك') && m.includes('المنتج وصل بايظ')));
  assert.ok(r.prompts.some(p => p.includes('شكوى')), 'escalation list in prompt');
});

test('draft mode proposes reply, auto mode sends', async () => {
  const d = setup({ rules: { mode: 'off' }, comments: [C('c1', 'حلو')], decisions: [{ comment_id: 'c1', action: 'reply', text: 'شكراً ❤️' }] });
  await d.shift.run();
  assert.deepEqual([d.sb.db.comment_replies[0].status, d.sb.db.comment_replies[0].reply_text], ['proposed', 'شكراً ❤️']);
  assert.ok(!d.calls.some(c => c[0] === 'reply'));
  assert.ok(d.sb.db.social_accounts[0].last_comment_check);
  const a = setup({ rules: { mode: 'off', comments: 'auto' }, comments: [C('c1', 'حلو')], decisions: [{ comment_id: 'c1', action: 'reply', text: 'شكراً' }] });
  assert.equal((await a.shift.run()).replies, 1);
  assert.equal(a.sb.db.comment_replies[0].status, 'sent');
  assert.equal(a.calls.find(c => c[0] === 'reply')[1].commentId, 'c1');
});

test('comments already handled are skipped; comments off means no fetch', async () => {
  const r = setup({ rules: { mode: 'off', comments: 'auto' }, comments: [C('c1', 'حلو')], extra: { comment_replies: [{ id: 'x', account_id: 'fb', comment_id: 'c1', status: 'sent' }] } });
  await r.shift.run();
  assert.ok(!r.prompts.some(p => p.includes('الكومنتات الجديدة')));
  const off = setup({ rules: { mode: 'off', comments: 'off' } });
  await off.shift.run();
  assert.ok(!off.calls.some(c => c[0] === 'list'));
});

test('approved replies get sent by the publisher', async () => {
  const r = setup({ rules: { mode: 'off', comments: 'off' }, extra: { comment_replies: [{ id: 'x', account_id: 'fb', comment_id: 'c9', reply_text: 'تمام', status: 'approved' }] } });
  await r.shift.run();
  assert.equal(r.sb.db.comment_replies[0].status, 'sent');
  assert.equal(r.calls.find(c => c[0] === 'reply')[1].text, 'تمام');
});

test('weekly summary only on Sunday, once', async () => {
  const mon = setup({ rules: { mode: 'off', comments: 'off' } });
  await mon.shift.run();
  assert.ok(!msgs(mon.sb).some(m => m.includes('ملخص الأسبوع')));
  const sun = setup({ rules: { mode: 'off', comments: 'off' }, now: SUNDAY });
  await sun.shift.run();
  assert.ok(msgs(sun.sb).some(m => m.includes('📊 ملخص الأسبوع') && m.includes('بوست instagram')));
  assert.equal(sun.sb.db.activity.filter(a => a.kind === 'weekly').length, 1);
  await sun.shift.run();
  assert.equal(sun.sb.db.activity.filter(a => a.kind === 'weekly').length, 1);
});

test('stopping the team while the designer works leaves no card behind', async () => {
  const r = setup();
  r.hooks.onClaude = p => { if (p.includes('"المصمم"')) r.sb.db.settings[0] = { id: 1, team_enabled: false }; };
  const out = await r.shift.run();
  assert.equal(out.proposals, 0);
  assert.equal(r.sb.db.posts.length, 0);
  assert.ok(!msgs(r.sb).some(m => m.includes('بوست مقترح')));
});

test('stopping the team while comments are read writes no decisions and keeps them for later', async () => {
  const r = setup({ rules: { mode: 'off' }, comments: [C('c1', 'حلو'), C('c2', 'المنتج وصل بايظ')],
    decisions: [{ comment_id: 'c1', action: 'reply', text: 'شكراً' }, { comment_id: 'c2', action: 'escalate', text: '' }] });
  r.hooks.onClaude = p => { if (p.includes('الكومنتات الجديدة')) r.sb.db.settings[0] = { id: 1, team_enabled: false }; };
  await r.shift.run();
  assert.equal(r.sb.db.comment_replies.length, 0);
  assert.ok(!msgs(r.sb).some(m => m.includes('كومنت محتاج ردك')));
  assert.ok(!r.sb.db.social_accounts[0].last_comment_check);
});
