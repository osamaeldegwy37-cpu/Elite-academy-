import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RULES, normalizeRules, effectiveRules, cairoNow, slotKey, gate, shiftHours } from './rules.mjs';

const R = (o = {}) => normalizeRules(o);
const at = iso => new Date(iso);

test('normalizeRules fills defaults and clamps', () => {
  const r = normalizeRules({ perDay: 99, mode: 'x', from: '25:00', perWeek: -3 });
  assert.equal(r.perDay, 10); assert.equal(r.mode, 'ask'); assert.equal(r.from, '10:00'); assert.equal(r.perWeek, 0);
  assert.deepEqual(normalizeRules({}), DEFAULT_RULES);
  assert.equal(normalizeRules(null).comments, 'draft');
});

test('effectiveRules follows rules_from', () => {
  const fb = { id: 'fb', rules: { perDay: 3 } }, ig = { id: 'ig', rules: { perDay: 1 }, rules_from: 'fb' };
  assert.equal(effectiveRules(ig, { fb, ig }).perDay, 3);
  assert.equal(effectiveRules(fb, { fb, ig }).perDay, 3);
});

const base = { teamEnabled: true, counts: { day: 0, week: 0 }, explicit: false };
const noon = at('2026-12-14T10:00:00Z'); // 12:00 القاهرة

test('gate blocks when team disabled', () => {
  assert.deepEqual(gate({ ...base, rules: R({ mode: 'auto' }), teamEnabled: false, date: noon }), { ok: false, reason: 'الفريق متوقف' });
});
test('gate blocks mode off', () => {
  assert.equal(gate({ ...base, rules: R({ mode: 'off' }), date: noon }).reason, 'الصفحة متوقفة');
});
test('gate blocks outside window', () => {
  assert.equal(gate({ ...base, rules: R(), date: at('2026-12-14T07:00:00Z') }).reason, 'برة مواعيد النزول');
  assert.equal(gate({ ...base, rules: R({ days: [2] }), date: noon }).reason, 'برة مواعيد النزول'); // 14 ديسمبر 2026 = الاتنين(1) ومش في الأيام
});
test('gate blocks daily and weekly quota', () => {
  assert.equal(gate({ ...base, rules: R(), counts: { day: 1, week: 1 }, date: noon }).reason, 'وصلنا الحد اليومي');
  assert.equal(gate({ ...base, rules: R({ perDay: 3 }), counts: { day: 1, week: 5 }, date: noon }).reason, 'وصلنا الحد الأسبوعي');
  assert.deepEqual(gate({ ...base, rules: R(), date: noon }), { ok: true, reason: '' });
});
test('gate allows explicit owner action at 23:00 over quota', () => {
  const r = gate({ ...base, rules: R({ mode: 'off' }), teamEnabled: false, counts: { day: 9, week: 9 }, explicit: true, date: at('2026-12-14T21:00:00Z') });
  assert.deepEqual(r, { ok: true, reason: '' });
});
test('gate respects Cairo summer time', () => {
  assert.equal(gate({ ...base, rules: R(), date: at('2026-07-01T19:30:00Z') }).reason, 'برة مواعيد النزول');
  assert.equal(gate({ ...base, rules: R(), date: at('2026-12-01T19:30:00Z') }).ok, true);
});
test('cairoNow gives day, minutes, keys', () => {
  const c = cairoNow(at('2026-12-14T21:59:00Z')); // 23:59 الاتنين
  assert.equal(c.day, 1); assert.equal(c.minutes, 23 * 60 + 59); assert.equal(c.dateKey, '2026-12-14'); assert.equal(c.weekKey, '2026-12-13');
});
test('slotKey splits window into perDay slots', () => {
  const r = R({ perDay: 2 });
  assert.equal(slotKey(r, at('2026-12-14T13:59:00Z')), '2026-12-14#0');
  assert.equal(slotKey(r, at('2026-12-14T14:00:00Z')), '2026-12-14#1');
  assert.equal(slotKey(r, at('2026-12-14T07:00:00Z')), null);
});
test('shiftHours', () => {
  assert.equal(shiftHours(at('2026-12-13T23:00:00Z')), false);
  assert.equal(shiftHours(at('2026-12-14T06:00:00Z')), true);
});
