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
