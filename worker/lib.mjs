import { cairoLocalToIso } from './social/rules.mjs';

// منطق "المدير": يحوّل طلب الشات لمهام موزعة على المختصين، ويجهز أمر كل مهمة
export const TEAM = [
  { id: 'researcher', name: 'الباحث', tool: 'last30days-skill', role: 'بحث التريندات وآراء الناس في آخر ٣٠ يوم وأفكار المحتوى' },
  { id: 'pm', name: 'مدير المشروع', tool: 'superpowers', role: 'خطط المحتوى والحملات والجداول' },
  { id: 'designer', name: 'المصمم', tool: 'awesome-design-md', role: 'تصميم البوستات والكاروسيل والستوري والهوية البصرية (صور PNG)' },
  { id: 'editor', name: 'المونتير', tool: 'ffmpeg-skill', role: 'مونتاج الفيديو والريلز والصوت والترجمة' },
  { id: 'artist3d', name: 'فنان الـ 3D', tool: 'blender-skills', role: 'صور ومشاهد 3D للمنتجات' },
  { id: 'reviewer', name: 'المراجع', tool: 'plannotator', role: 'مراجعة الكابشنز والخطط وتحسينها' },
  { id: 'hands', name: 'الإيدين', tool: 'CLI-Anything', role: 'تعديل الصور بالجملة والتقارير ببرامج زي GIMP وLibreOffice' },
  { id: 'writer', name: 'كاتب المحتوى', tool: '', role: 'كتابة الكابشنز والسكريبتات والهاشتاجات' },
];
const IDS = new Set(TEAM.map(t => t.id));
export const memberById = id => TEAM.find(t => t.id === id);

const filesBlock = (files = [], library = []) => [
  files.length ? `ملفات صاحب الشركة باعتها مع الطلب (افتحها وبص عليها):\n${files.map(f => `- ${f}`).join('\n')}` : '',
  library.length ? `مكتبة البراند (تمبلت ولوجو وخطوط):\n${library.map(l => `- ${l.path}${l.label ? ` — ${l.label}` : ''}`).join('\n')}` : '',
].filter(Boolean).join('\n');

export function buildPlanPrompt(request, profile = {}, { files = [], library = [], accounts = [] } = {}) {
  const team = TEAM.map(t => `- ${t.id}: ${t.name} — ${t.role}`).join('\n');
  const brand = ['brand', 'niche', 'audience', 'platform'].map(k => `${k}: ${profile?.[k] || '-'}`).join('، ');
  return `إنت مدير شركة محتوى سوشيال ميديا. بيانات البراند: ${brand}.
الفريق المتاح:
${team}

طلب صاحب الشركة:
"""${request}"""
${filesBlock(files, library)}
${accounts.length ? `صفحات السوشيال المتربطة: ${accounts.map(a => `"${a.id}" (${a.platform}: ${a.name})`).join('، ')}.
لو صاحب الشركة طالب ينزّل بوست على الصفحات، ضيف "publish" في الرد: accounts فيها ids الصفحات (أو "all" لو ما حددش)، و at ميعاد النشر بصيغة YYYY-MM-DDTHH:MM بتوقيت القاهرة من غير Z لو حدد ميعاد وإلا null، و direct تبقى true بس لو قال صراحة ينزل من غير ما يشوفه. لو مش طالب نشر ماتحطش publish.` : ''}

قسّم الطلب لمهام صغيرة واضحة، وكل مهمة لمختص واحد من الفريق (استخدم الـ id بالظبط). رتّبها بالترتيب اللي المفروض تتنفذ بيه (البحث الأول لو محتاجينه).
لو الطلب سؤال بسيط أو دردشة ومحتاجش شغل، رجّع tasks فاضية ورد عليه في reply.
رد بـ JSON بس، من غير أي كلام قبله أو بعده، بالشكل ده:
{"reply": "رسالة قصيرة بالعامية المصرية لصاحب الشركة بتقوله هتعمل إيه", "tasks": [{"employee_id": "...", "title": "عنوان قصير", "prompt": "تعليمات مفصلة للمختص"}], "publish": {"accounts": ["..."], "at": null, "direct": false}}
أقصى عدد مهام: 6.`;
}

function parsePublish(p, accountIds) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.accounts)) return null;
  const accounts = [...new Set(p.accounts.map(String))].filter(a => a === 'all' || accountIds.includes(a));
  if (!accounts.length) return null;
  const at = typeof p.at === 'string' ? cairoLocalToIso(p.at) : null;
  return { accounts, at, direct: p.direct === true };
}

export function parsePlan(text, { accountIds = [] } = {}) {
  const raw = String(text ?? '');
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return { reply: raw.trim() || 'تمام.', tasks: [], publish: null };
  try {
    const obj = JSON.parse(raw.slice(start, end + 1));
    const tasks = (Array.isArray(obj.tasks) ? obj.tasks : [])
      .filter(t => t && IDS.has(t.employee_id) && String(t.title || '').trim() && String(t.prompt || '').trim())
      .slice(0, 6)
      .map(t => ({ employee_id: t.employee_id, title: String(t.title).trim().slice(0, 200), prompt: String(t.prompt).trim() }));
    return { reply: String(obj.reply || '').trim() || 'تمام، بدأت الشغل.', tasks, publish: parsePublish(obj.publish, accountIds) };
  } catch {
    return { reply: raw.trim(), tasks: [], publish: null };
  }
}

export function buildTaskPrompt(task, { outDir, previous = [], files = [], library = [] } = {}) {
  const m = memberById(task.employee_id) || { name: 'مختص', tool: '' };
  const toolLine = m.tool ? `أداتك في فولدر ../tools/${m.tool} — اقرا تعليماتها (README.md أو SKILL.md أو فولدر skills) الأول واتبعها.` : '';
  const prev = previous.length ? `\nنتايج زمايلك اللي قبلك (استخدمها):\n${previous.map(p => `- ${p.title}: ${p.result}`).join('\n').slice(0, 6000)}\n` : '';
  return `إنت "${m.name}" في فريق الشركة. ${toolLine}
مهمتك: ${task.title}
التعليمات: ${task.prompt}
${prev}${filesBlock(files, library)}
${files.length || library.length ? 'لو في تمبلت من صاحب الشركة، امشي عليه في التصميم.' : ''}
احفظ أي ملفات بتعملها (صور، فيديو، مستندات) في الفولدر ده بالظبط: ${outDir}
لو محتاج برنامج مش متسطّب، قول ده بوضوح في ردك وماتحاولش تسطّبه.
في الآخر اكتب ملخص قصير بالعامية المصرية باللي عملته (ولو في نص زي كابشن أو أفكار، اكتبه كامل).`;
}

export function claudeArgs(prompt, { json = false } = {}) {
  const a = ['-p', prompt, '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'WebSearch', 'WebFetch', 'Skill'];
  if (json) a.push('--output-format', 'json');
  return a;
}

export function resultText(stdout) {
  try { const o = JSON.parse(stdout); if (o && typeof o.result === 'string') return o.result; } catch {}
  return String(stdout ?? '').trim();
}

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', html: 'text/html', csv: 'text/csv', json: 'application/json' };
export const contentType = name => TYPES[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream';
export const safeName = name => String(name).replace(/[^\w.\-]+/g, '_').slice(-120);
