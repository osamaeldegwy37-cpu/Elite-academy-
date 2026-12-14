// المراجع وتجهيز البوست: كابشن لكل صفحة + اختيار الملفات + مراجعة على قواعد صاحب الشركة
const jsonIn = text => {
  const raw = String(text ?? ''); const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
};
const bullets = xs => (xs.length ? xs.map(x => `- ${x}`).join('\n') : '- (مفيش)');

export function buildReviewPrompt(post, rules) {
  const caps = Object.entries(post.captions || {}).map(([id, c]) => `[${id}]\n${c}`).join('\n\n');
  return `إنت "المراجع" في فريق شركة المحتوى. راجع البوست ده على قواعد صاحب الشركة بالظبط قبل ما ينزل.
المواضيع المسموحة:
${bullets(rules.pillars)}
ممنوع خالص:
${bullets(rules.forbidden)}
الأسلوب واللهجة: ${rules.tone || '-'}
تعليمات زيادة: ${rules.extra || '-'}
${rules.useTemplates ? `لازم يكون التصميم ماشي على التمبلت: ${rules.templates.join('، ') || 'تمبلت مكتبة البراند'}` : ''}

الكابشنز:
${caps}
الملفات: ${(post.fileNames || []).join('، ') || '(مفيش)'}

لو في أي حاجة ممنوعة أو برة المواضيع أو الأسلوب، يبقى pass = false واكتب الأسباب بالعامية المصرية.
رد بـ JSON بس: {"pass": true, "reasons": []}`;
}

export function parseReview(text) {
  const o = jsonIn(text);
  if (!o || typeof o.pass !== 'boolean') return { pass: false, reasons: ['المراجعة ما رجعتش نتيجة واضحة'] };
  return { pass: o.pass, reasons: (Array.isArray(o.reasons) ? o.reasons : []).map(String).slice(0, 10) };
}

export function buildPackPrompt(results, files, accounts) {
  return `إنت "كاتب المحتوى". جهّز البوست النهائي من شغل الفريق ده:
${results.map(r => `- ${r.title}: ${String(r.result).slice(0, 1500)}`).join('\n')}

الملفات المتاحة: ${files.map(f => f.name).join('، ') || '(مفيش)'}
الصفحات: ${accounts.map(a => `"${a.id}" (${a.platform})`).join('، ')}

اكتب كابشن نهائي لكل صفحة مناسب للمنصة بتاعتها (هاشتاجات انستجرام، وفيسبوك أطول شوية)، واختار الملفات اللي تنزل مع البوست بالترتيب (أقصى ١٠ صور، أو فيديو واحد).
رد بـ JSON بس: {"title": "عنوان قصير للبوست", "captions": {"<id الصفحة>": "الكابشن"}, "files": ["اسم الملف"]}`;
}

export function parsePack(text, accountIds, fileNames) {
  const o = jsonIn(text);
  if (!o || !o.captions || typeof o.captions !== 'object') return null;
  const captions = Object.fromEntries(Object.entries(o.captions).filter(([id, c]) => accountIds.includes(id) && String(c).trim()).map(([id, c]) => [id, String(c).trim().slice(0, 2200)]));
  if (!Object.keys(captions).length) return null;
  const files = (Array.isArray(o.files) ? o.files : []).map(String).filter(f => fileNames.includes(f)).slice(0, 10);
  return { title: String(o.title || '').trim().slice(0, 200) || 'بوست', captions, files };
}
