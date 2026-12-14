import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReviewPrompt, parseReview, buildPackPrompt, parsePack } from './review.mjs';
import { normalizeRules } from './rules.mjs';

test('review prompt carries the rules', () => {
  const s = buildReviewPrompt({ captions: { fb: 'خصم ٥٠٪' }, fileNames: ['1.png'] }, normalizeRules({ forbidden: ['أسعار'], tone: 'ودود', pillars: ['نصايح'] }));
  assert.ok(s.includes('أسعار') && s.includes('ودود') && s.includes('نصايح') && s.includes('خصم ٥٠٪') && s.includes('"pass"'));
});
test('parseReview handles garbage', () => {
  assert.deepEqual(parseReview('{"pass":true,"reasons":[]}'), { pass: true, reasons: [] });
  assert.deepEqual(parseReview('بص\n{"pass":false,"reasons":["فيه سعر"]}'), { pass: false, reasons: ['فيه سعر'] });
  assert.deepEqual(parseReview('مش عارف'), { pass: false, reasons: ['المراجعة ما رجعتش نتيجة واضحة'] });
  assert.deepEqual(parseReview('{"pass":"yes"}'), { pass: false, reasons: ['المراجعة ما رجعتش نتيجة واضحة'] });
});
test('pack prompt and parsePack keep only known accounts and files', () => {
  const s = buildPackPrompt([{ title: 'كابشن', result: 'نص' }], [{ name: 'post.png', path: 't/1-post.png' }], [{ id: 'fb', platform: 'facebook', name: 'Elite' }]);
  assert.ok(s.includes('post.png') && s.includes('"fb"') && s.includes('captions'));
  const p = parsePack(JSON.stringify({ title: 'عرض', captions: { fb: 'يلا', ghost: 'x' }, files: ['post.png', 'nope.png'] }), ['fb'], ['post.png']);
  assert.deepEqual(p, { title: 'عرض', captions: { fb: 'يلا' }, files: ['post.png'] });
  assert.equal(parsePack('garbage', ['fb'], []), null);
});
