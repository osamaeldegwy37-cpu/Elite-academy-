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
