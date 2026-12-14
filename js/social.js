// أدوات صفحة "صفحاتي" (من غير شاشة): روابط الربط، فورم القواعد، المواعيد بتوقيت القاهرة
import { GRAPH, META_SCOPES, TIKTOK_SCOPES, DEFAULT_RULES } from '../supabase/functions/social-auth/logic.js';
export { DEFAULT_RULES };

export const redirectFor = (authUrl, platform) => `${authUrl}/${platform}`;

// configId: لو تطبيق Meta متعمل بـ "Facebook Login for Business" بيبقى ليه Configuration ID بدل الصلاحيات
export const metaLoginUrl = ({ appId, redirect, state, configId }) =>
  `https://www.facebook.com/${GRAPH}/dialog/oauth?` + new URLSearchParams({ client_id: appId, redirect_uri: redirect, state, response_type: 'code',
    ...(configId ? { config_id: configId } : { scope: META_SCOPES }) });

export const tiktokLoginUrl = ({ clientKey, redirect, state }) =>
  'https://www.tiktok.com/v2/auth/authorize/?' + new URLSearchParams({ client_key: clientKey, scope: TIKTOK_SCOPES, response_type: 'code', redirect_uri: redirect, state });

const LISTS = ['pillars', 'forbidden', 'escalate', 'templates'];
const lines = v => String(v ?? '').split('\n').map(x => x.trim()).filter(Boolean);

export function rulesToForm(r) {
  const f = { ...DEFAULT_RULES, ...r };
  return { mode: f.mode, perDay: String(f.perDay), perWeek: String(f.perWeek), days: [...f.days], from: f.from, to: f.to,
    pillars: f.pillars.join('\n'), forbidden: f.forbidden.join('\n'), tone: f.tone, comments: f.comments,
    escalate: f.escalate.join('\n'), useTemplates: !!f.useTemplates, templates: f.templates.join('\n'), extra: f.extra };
}

export function formToRules(f) {
  const num = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const out = {
    mode: ['auto', 'ask', 'off'].includes(f.mode) ? f.mode : DEFAULT_RULES.mode,
    perDay: num(f.perDay, 0, 10, DEFAULT_RULES.perDay),
    perWeek: num(f.perWeek, 0, 50, DEFAULT_RULES.perWeek),
    days: [...new Set((f.days || []).map(Number).filter(n => n >= 0 && n <= 6))].sort(),
    from: /^\d{2}:\d{2}$/.test(f.from) ? f.from : DEFAULT_RULES.from,
    to: /^\d{2}:\d{2}$/.test(f.to) ? f.to : DEFAULT_RULES.to,
    pillars: [], forbidden: [], tone: String(f.tone ?? '').trim(),
    comments: ['auto', 'draft', 'off'].includes(f.comments) ? f.comments : DEFAULT_RULES.comments,
    escalate: [], useTemplates: f.useTemplates === true || f.useTemplates === 'on', templates: [], extra: String(f.extra ?? '').trim(),
  };
  for (const k of LISTS) out[k] = lines(f[k]);
  return out;
}

// روابط "افتح": نسمح بروابط الويب بس
export const safeHref = u => (/^https?:\/\//i.test(String(u ?? '').trim()) ? String(u).trim() : '');

// غلطة في القواعد تخلي الصفحة ماتنزلش حاجة أبداً
export function rulesProblem(r) {
  if (r.mode !== 'off' && r.from >= r.to) return 'ساعة البداية لازم تبقى قبل ساعة النهاية';
  return null;
}

export function statusLabel(t, post = {}) {
  if (t.status === 'published') return 'منشور ✓';
  if (t.status === 'draft_sent') return 'مسودة على تيك توك — انشره من التطبيق';
  if (t.status === 'failed') return `فشل: ${t.error || ''}`.trim();
  if (t.status === 'publishing') return 'بينزل دلوقتي…';
  if (post.status === 'scheduled') return 'متجدول';
  if (post.status === 'approved') return 'هينزل في دقايق';
  if (post.status === 'rejected') return 'اترفض';
  if (post.status === 'expired') return 'ميعاده عدّى';
  return 'مستني موافقتك';
}

// "2026-12-15T18:00" بتوقيت القاهرة → ISO بتوقيت جرينتش
const FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const cairoParts = ms => Object.fromEntries(FMT.formatToParts(new Date(ms)).map(p => [p.type, p.value]));
export function isoToCairoLocal(iso) {
  const p = cairoParts(Date.parse(iso));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function cairoLocalToIso(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(local || ''));
  if (!m) return null;
  const want = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  let t = want;
  for (let i = 0; i < 2; i++) {
    const p = cairoParts(t);
    const seen = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute);
    t += want - seen;
  }
  return new Date(t).toISOString();
}
