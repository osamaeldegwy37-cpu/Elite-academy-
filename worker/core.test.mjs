import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makeWorker } from './core.mjs';
import { fakeDb } from './test-helpers.mjs';

const PLAN = JSON.stringify({ reply: 'تمام، هنعمل الحملة', tasks: [
  { employee_id: 'researcher', title: 'أفكار رمضان', prompt: 'ابحث' },
  { employee_id: 'designer', title: 'بوست العرض', prompt: 'صمم' }] });

test('chat request gets planned, tasks run in order, files uploaded, results posted', async () => {
  const WORK = mkdtempSync(join(tmpdir(), 'work-'));
  const sb = fakeDb({ messages: [{ id: 'm1-aaaaaaaa', role: 'user', content: 'حملة رمضان', status: 'new', created_at: '1' }] });
  const prompts = [];
  const runClaude = async (prompt, { json }) => {
    prompts.push(prompt);
    if (json) return PLAN;
    const out = prompt.match(/بالظبط: (\S+)/)[1];
    if (prompt.includes('مهمتك: بوست العرض')) writeFileSync(join(WORK, out, 'post.png'), 'PNGDATA');
    return prompt.includes('مهمتك: أفكار رمضان') ? '١٠ أفكار' : 'عملت البوست';
  };
  const w = makeWorker({ sb, runClaude, WORK });
  assert.equal(await w.tick(), true);
  const { db } = sb;
  assert.equal(db.messages[0].status, 'done');
  assert.deepEqual(db.tasks.map(t => [t.employee_id, t.status, t.result]), [['researcher', 'done', '١٠ أفكار'], ['designer', 'done', 'عملت البوست']]);
  assert.ok(prompts[0].includes('Elite'), 'brand passed to planner');
  assert.ok(prompts[2].includes('١٠ أفكار'), 'designer sees researcher result');
  assert.equal(db.uploads.length, 1); assert.equal(db.uploads[0].type, 'image/png');
  assert.equal(db.tasks[1].files[0].name, 'post.png');
  const replies = db.messages.filter(m => m.role === 'assistant').map(m => m.content);
  assert.ok(replies[0].includes('وزّعت الشغل') && replies[0].includes('المصمم'));
  assert.equal(replies.length, 4);
  assert.equal(await w.tick(), false, 'nothing left');
});

test('simple chat with no tasks just replies', async () => {
  const sb = fakeDb({ messages: [{ id: 'm2', role: 'user', content: 'إزيك', status: 'new', created_at: '1' }] });
  const w = makeWorker({ sb, runClaude: async () => '{"reply":"الحمد لله! أقدر أساعدك في إيه؟","tasks":[]}', WORK: tmpdir() });
  await w.tick();
  assert.deepEqual(sb.db.messages.map(m => m.content), ['إزيك', 'الحمد لله! أقدر أساعدك في إيه؟']); assert.equal(sb.db.tasks.length, 0);
});

test('a failing task is reported and does not stop the rest', async () => {
  const WORK = mkdtempSync(join(tmpdir(), 'work-'));
  const sb = fakeDb({ messages: [{ id: 'm3', role: 'user', content: 'x', status: 'new', created_at: '1' }] });
  const w = makeWorker({ sb, WORK, runClaude: async (p, { json }) => { if (json) return PLAN; if (p.includes('مهمتك: أفكار رمضان')) throw new Error('claude not logged in'); return 'تم'; } });
  await w.tick();
  assert.deepEqual(sb.db.tasks.map(t => t.status), ['todo', 'done']);
  assert.ok(sb.db.messages.some(m => m.content.includes('⚠️') && m.content.includes('claude not logged in')));
  assert.equal(sb.db.messages[0].status, 'done');
});

test('planner crash marks message as error and tells the user', async () => {
  const sb = fakeDb({ messages: [{ id: 'm4', role: 'user', content: 'x', status: 'new', created_at: '1' }] });
  const w = makeWorker({ sb, WORK: tmpdir(), runClaude: async () => { throw new Error('claude: command not found'); } });
  await w.tick();
  assert.equal(sb.db.messages[0].status, 'error'); assert.ok(sb.db.messages[1].content.includes('command not found'));
});

// ---------- الملفات والمكتبة والبوستات من الشات ----------
import { existsSync, readFileSync } from 'node:fs';

const ACCS = [{ id: 'fb', platform: 'facebook', external_id: 'p1', name: 'Elite', status: 'connected', rules: { mode: 'auto' } },
  { id: 'ig', platform: 'instagram', external_id: 'ig1', name: '@elite', status: 'connected', rules: {}, rules_from: 'fb' },
  { id: 'off', platform: 'tiktok', external_id: 'o', name: 'TT', status: 'connected', rules: { mode: 'off' } }];

function socialRun({ publish, review = '{"pass":true,"reasons":[]}', msgFiles = [] } = {}) {
  const WORK = mkdtempSync(join(tmpdir(), 'work-'));
  const sb = fakeDb({
    messages: [{ id: 'm9-aaaaaaaa', role: 'user', content: 'انزل بوست عن العرض', status: 'new', created_at: '1', files: msgFiles }],
    social_accounts: ACCS, posts: [], post_targets: [], settings: [{ id: 1, team_enabled: true }],
    library_files: [{ path: 'library/u1/tmpl.png', label: 'تمبلت بوست', type: 'image/png' }],
  });
  sb.db.files['uploads/library/u1/tmpl.png'] = Buffer.from('TMPL');
  sb.db.files['uploads/chat/u2/a.png'] = Buffer.from('ATTACH');
  const prompts = [];
  const seen = {};
  const runClaude = async (p, { json }) => {
    prompts.push(p);
    if (p.includes('جهّز البوست النهائي')) return JSON.stringify({ title: 'عرض الشتا', captions: { fb: 'كابشن فيس', ig: 'كابشن انستا' }, files: ['post.png'] });
    if (p.includes('راجع البوست')) return review;
    if (json) {
      seen.attach = existsSync(join(WORK, 'input', 'm9-aaaaaaaa', 'a.png'));
      seen.lib = existsSync(join(WORK, 'brand', 'library', 'tmpl.png'));
      return JSON.stringify({ reply: 'تمام', tasks: [{ employee_id: 'designer', title: 'تصميم', prompt: 'صمم' }], publish });
    }
    writeFileSync(join(WORK, p.match(/بالظبط: (\S+)/)[1], 'post.png'), 'PNG');
    return 'صممت البوست';
  };
  return { WORK, sb, prompts, seen, w: makeWorker({ sb, runClaude, WORK }) };
}

test('attachments are downloaded before planning and listed in the plan prompt', async () => {
  const r = socialRun({ msgFiles: [{ path: 'chat/u2/a.png', name: 'a.png', type: 'image/png', bucket: 'uploads' }] });
  await r.w.tick();
  assert.equal(r.seen.attach, true); assert.equal(r.seen.lib, true);
  assert.equal(readFileSync(join(r.WORK, 'brand', 'library', 'tmpl.png'), 'utf8'), 'TMPL');
  assert.ok(r.prompts[0].includes('input/m9-aaaaaaaa/a.png') && r.prompts[0].includes('تمبلت بوست'));
  assert.ok(r.prompts[1].includes('input/m9-aaaaaaaa/a.png'), 'task sees attachment');
  assert.equal(r.sb.db.posts.length, 0, 'no publish block → no post');
});

test('chat order with publish creates proposed post with targets per account', async () => {
  const r = socialRun({ publish: { accounts: ['all'], at: null, direct: false } });
  await r.w.tick();
  const [post] = r.sb.db.posts;
  assert.equal(post.status, 'proposed'); assert.equal(post.origin, 'chat'); assert.equal(post.explicit, true); assert.equal(post.title, 'عرض الشتا');
  assert.equal(post.message_id, 'm9-aaaaaaaa');
  assert.equal(post.files.length, 1); assert.equal(post.files[0].name, 'post.png'); assert.equal(post.files[0].bucket, 'outputs');
  assert.deepEqual(r.sb.db.post_targets.map(t => [t.account_id, t.caption, t.status]), [['fb', 'كابشن فيس', 'pending'], ['ig', 'كابشن انستا', 'pending']]);
  const card = r.sb.db.messages.find(m => m.post_id === post.id);
  assert.ok(card && card.content.includes('جهزت البوست'));
  assert.ok(!r.prompts.find(p => p.includes('جهّز البوست النهائي')).includes('"off"'), 'paused account excluded');
});

test('direct order that passes review becomes approved; with a time becomes scheduled', async () => {
  const a = socialRun({ publish: { accounts: ['fb'], at: null, direct: true } });
  await a.w.tick();
  assert.equal(a.sb.db.posts[0].status, 'approved'); assert.equal(a.sb.db.post_targets.length, 1);
  const b = socialRun({ publish: { accounts: ['fb'], at: '2026-12-15T16:00:00Z', direct: true } });
  await b.w.tick();
  assert.equal(b.sb.db.posts[0].status, 'scheduled'); assert.equal(b.sb.db.posts[0].scheduled_at, '2026-12-15T16:00:00.000Z');
});

test('direct order failing review stays proposed with reasons', async () => {
  const r = socialRun({ publish: { accounts: ['fb'], at: null, direct: true }, review: '{"pass":false,"reasons":["فيه سعر"]}' });
  await r.w.tick();
  assert.equal(r.sb.db.posts[0].status, 'proposed');
  assert.deepEqual(r.sb.db.posts[0].review, { pass: false, reasons: ['فيه سعر'] });
  assert.ok(r.sb.db.messages.some(m => m.content.includes('فيه سعر')));
});

import { isPending, shiftDue } from './core.mjs';
test('a shift is due in working hours when a page is connected and no shift ran in the last 2 hours', async () => {
  const now = new Date('2026-12-14T10:00:00Z'); // 12:00 القاهرة
  const acc = [{ id: 'a', status: 'connected' }];
  const ago = m => new Date(now - m * 60000).toISOString();
  assert.equal(await shiftDue(fakeDb({ social_accounts: acc, activity: [] }), now), true);
  assert.equal(await shiftDue(fakeDb({ social_accounts: acc, activity: [{ kind: 'shift', created_at: ago(60) }] }), now), false);
  assert.equal(await shiftDue(fakeDb({ social_accounts: acc, activity: [{ kind: 'shift', created_at: ago(120) }] }), now), true);
  assert.equal(await shiftDue(fakeDb({ social_accounts: acc, activity: [{ kind: 'reply', created_at: ago(5) }] }), now), true);
  assert.equal(await shiftDue(fakeDb({ social_accounts: acc, activity: [] }), new Date('2026-12-14T04:00:00Z')), false); // 6 الصبح
  assert.equal(await shiftDue(fakeDb({ social_accounts: [], activity: [] }), now), false);
  assert.equal(await shiftDue(fakeDb({ social_accounts: [{ id: 'a', status: 'needs_reconnect' }], activity: [] }), now), false);
  assert.equal(await isPending(fakeDb({ social_accounts: acc, activity: [] }), now), true);
});

test('check is pending when a post is approved, a scheduled post is due, or a reply is approved', async () => {
  const now = new Date('2026-12-14T10:00:00Z');
  assert.equal(await isPending(fakeDb({ posts: [], comment_replies: [] }), now), false);
  assert.equal(await isPending(fakeDb({ messages: [{ id: 'm', role: 'user', status: 'new' }] }), now), true);
  assert.equal(await isPending(fakeDb({ posts: [{ id: 'p', status: 'approved' }] }), now), true);
  assert.equal(await isPending(fakeDb({ posts: [{ id: 'p', status: 'scheduled', scheduled_at: '2026-12-14T11:00:00Z' }] }), now), false);
  assert.equal(await isPending(fakeDb({ posts: [{ id: 'p', status: 'scheduled', scheduled_at: '2026-12-14T09:00:00Z' }] }), now), true);
  assert.equal(await isPending(fakeDb({ comment_replies: [{ id: 'r', status: 'approved' }] }), now), true);
});
