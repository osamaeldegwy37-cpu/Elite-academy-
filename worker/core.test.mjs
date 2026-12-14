import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makeWorker } from './core.mjs';

// قاعدة بيانات وهمية في الذاكرة بنفس شكل استدعاءات supabase-js
function fakeDb(seed) {
  const db = { messages: [], tasks: [], profile: [{ id: 1, brand: 'Elite' }], uploads: [], ...seed };
  const from = table => {
    const st = { op: 'select', f: [] };
    const match = r => st.f.every(([c, v]) => r[c] === v);
    const run = () => {
      const rows = db[table];
      if (st.op === 'select') { let out = rows.filter(match); if (st.order) out = [...out].sort((a, b) => (a[st.order] > b[st.order] ? 1 : -1)); if (st.limit) out = out.slice(0, st.limit); return { data: st.single ? out[0] ?? null : out, error: null }; }
      if (st.op === 'insert') { (Array.isArray(st.v) ? st.v : [st.v]).forEach(v => rows.push({ ...v })); return { data: null, error: null }; }
      if (st.op === 'update') { const hit = rows.filter(match); hit.forEach(r => Object.assign(r, st.v)); return { data: st.ret ? hit : null, error: null }; }
    };
    const a = { select() { if (st.op === 'update') st.ret = true; else st.op = 'select'; return a; }, insert(v) { st.op = 'insert'; st.v = v; return a; },
      update(v) { st.op = 'update'; st.v = v; return a; }, eq(c, v) { st.f.push([c, v]); return a; }, order(c) { st.order = c; return a; },
      limit(n) { st.limit = n; return a; }, maybeSingle() { st.single = true; return Promise.resolve(run()); }, then(r, j) { return Promise.resolve(run()).then(r, j); } };
    return a;
  };
  return { db, from, storage: { from: () => ({ upload: async (path, buf, o) => { db.uploads.push({ path, size: buf.length, type: o.contentType }); return { error: null }; } }) } };
}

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
