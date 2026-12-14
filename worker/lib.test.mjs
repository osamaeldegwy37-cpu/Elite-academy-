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
  assert.deepEqual(parsePlan('أهلاً! إزيك؟'), { reply: 'أهلاً! إزيك؟', tasks: [], publish: null });
  assert.deepEqual(parsePlan('{broken'), { reply: '{broken', tasks: [], publish: null });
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

test('parsePlan reads a publish time with no offset as Cairo local time', () => {
  const t = (at) => parsePlan(JSON.stringify({ reply: 'x', tasks: [], publish: { accounts: ['fb'], at } }), { accountIds: ['fb'] }).publish.at;
  assert.equal(t('2026-12-15T18:00'), '2026-12-15T16:00:00.000Z');
  assert.equal(t('2026-12-15T18:00:00'), '2026-12-15T16:00:00.000Z');
  assert.equal(t('2026-07-15T18:00'), '2026-07-15T15:00:00.000Z');
  assert.equal(t('2026-12-15T18:00:00+02:00'), '2026-12-15T16:00:00.000Z');
});

test('parsePlan reads publish block and drops unknown accounts', () => {
  const t = JSON.stringify({ reply: 'x', tasks: [], publish: { accounts: ['fb', 'ghost', 'all'], at: '2026-12-15T18:00:00Z', direct: true } });
  assert.deepEqual(parsePlan(t, { accountIds: ['fb', 'ig'] }).publish, { accounts: ['fb', 'all'], at: '2026-12-15T18:00:00.000Z', direct: true });
  assert.equal(parsePlan(JSON.stringify({ reply: 'x', tasks: [] })).publish, null);
  assert.equal(parsePlan(JSON.stringify({ reply: 'x', tasks: [], publish: { accounts: ['ghost'] } }), { accountIds: ['fb'] }).publish, null);
  assert.equal(parsePlan(JSON.stringify({ reply: 'x', tasks: [], publish: { accounts: ['fb'], at: 'bad' } }), { accountIds: ['fb'] }).publish.at, null);
});
test('plan prompt lists attachments, library and accounts', () => {
  const s = buildPlanPrompt('انزل بوست', {}, { files: ['input/m1/a.png'], library: [{ label: 'تمبلت بوست', path: 'brand/library/t.png' }], accounts: [{ id: 'fb', platform: 'facebook', name: 'Elite' }] });
  assert.ok(s.includes('input/m1/a.png') && s.includes('تمبلت بوست') && s.includes('brand/library/t.png') && s.includes('"fb"') && s.includes('publish'));
});
test('buildTaskPrompt lists attachments and template line', () => {
  const s = buildTaskPrompt({ employee_id: 'designer', title: 'بوست', prompt: 'صمم' }, { outDir: 'o', files: ['input/m1/a.png'], library: [{ label: 'لوجو', path: 'brand/library/l.png' }] });
  assert.ok(s.includes('input/m1/a.png') && s.includes('brand/library/l.png') && s.includes('لو في تمبلت من صاحب الشركة، امشي عليه في التصميم.'));
});
