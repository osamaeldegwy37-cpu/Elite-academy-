import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlan, buildPlanPrompt, buildTaskPrompt, claudeArgs, resultText, contentType, safeName } from './lib.mjs';

test('parsePlan reads JSON even with fences and text around it', () => {
  const p = parsePlan('تمام\n```json\n{"reply":"هعمل كده","tasks":[{"employee_id":"researcher","title":"بحث","prompt":"ابحث"},{"employee_id":"designer","title":"بوست","prompt":"صمم"}]}\n```');
  assert.equal(p.reply, 'هعمل كده'); assert.deepEqual(p.tasks.map(t => t.employee_id), ['researcher', 'designer']);
});
test('parsePlan drops unknown employees, empty fields, caps at 6', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ employee_id: 'writer', title: 't' + i, prompt: 'p' }));
  const p = parsePlan(JSON.stringify({ reply: 'x', tasks: [{ employee_id: 'ghost', title: 'a', prompt: 'b' }, { employee_id: 'editor', title: ' ', prompt: 'b' }, ...many] }));
  assert.equal(p.tasks.length, 6); assert.ok(p.tasks.every(t => t.employee_id === 'writer'));
});
test('parsePlan falls back to plain reply on non-JSON', () => {
  assert.deepEqual(parsePlan('أهلاً! إزيك؟'), { reply: 'أهلاً! إزيك؟', tasks: [] });
  assert.deepEqual(parsePlan('{broken'), { reply: '{broken', tasks: [] });
  assert.equal(parsePlan('').reply, 'تمام.');
});
test('plan prompt includes request, team ids and brand', () => {
  const s = buildPlanPrompt('حملة رمضان', { brand: 'Elite' });
  assert.ok(s.includes('حملة رمضان') && s.includes('designer') && s.includes('Elite'));
});
test('task prompt points to tool, out dir and previous results', () => {
  const s = buildTaskPrompt({ employee_id: 'designer', title: 'بوست', prompt: 'صمم بوست' }, { outDir: 'output/t1', previous: [{ title: 'بحث', result: '١٠ أفكار' }] });
  assert.ok(s.includes('../tools/awesome-design-md') && s.includes('output/t1') && s.includes('١٠ أفكار'));
});
test('claudeArgs is headless, no skip-permissions', () => {
  const a = claudeArgs('x', { json: true });
  assert.deepEqual(a.slice(0, 2), ['-p', 'x']); assert.ok(a.includes('acceptEdits')); assert.ok(a.includes('json'));
  assert.ok(!a.includes('--dangerously-skip-permissions'));
});
test('resultText handles json and plain', () => {
  assert.equal(resultText('{"type":"result","result":"خلاص"}'), 'خلاص'); assert.equal(resultText(' نص \n'), 'نص');
});
test('contentType and safeName', () => {
  assert.equal(contentType('a.PNG'), 'image/png'); assert.equal(contentType('x.bin'), 'application/octet-stream');
  assert.equal(safeName('بوست 1.png'), '_1.png'); assert.ok(!safeName('../../etc').includes('/'));
});
