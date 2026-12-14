// قواعد الصفحة وبوابة النشر: الحدود اللي صاحب الشركة بيحطها والفريق مايقدرش يتخطاها
export const DEFAULT_RULES = Object.freeze({
  mode: 'ask', perDay: 1, perWeek: 5, days: [0, 1, 2, 3, 4, 5, 6], from: '10:00', to: '22:00',
  pillars: [], forbidden: [], tone: '', comments: 'draft',
  escalate: ['شكوى', 'استرجاع فلوس', 'سؤال عن السعر'], useTemplates: false, templates: [], extra: '',
});

const clamp = (n, lo, hi, d) => (Number.isFinite(Number(n)) && n !== '' && n !== null ? Math.min(hi, Math.max(lo, Math.round(Number(n)))) : d);
const hhmm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) || v === '24:00' ? String(v) : d);
const list = (v, d) => (Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean).slice(0, 30) : [...d]);
const pick = (v, ok, d) => (ok.includes(v) ? v : d);

export function normalizeRules(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const D = DEFAULT_RULES;
  const days = Array.isArray(r.days) ? [...new Set(r.days.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort() : [...D.days];
  return {
    mode: pick(r.mode, ['auto', 'ask', 'off'], D.mode),
    perDay: clamp(r.perDay, 0, 10, D.perDay),
    perWeek: clamp(r.perWeek, 0, 50, D.perWeek),
    days,
    from: hhmm(r.from, D.from),
    to: hhmm(r.to, D.to),
    pillars: list(r.pillars, D.pillars),
    forbidden: list(r.forbidden, D.forbidden),
    tone: String(r.tone ?? D.tone).slice(0, 1000),
    comments: pick(r.comments, ['auto', 'draft', 'off'], D.comments),
    escalate: list(r.escalate, D.escalate),
    useTemplates: r.useTemplates === true,
    templates: list(r.templates, D.templates),
    extra: String(r.extra ?? D.extra).slice(0, 3000),
  };
}

export function effectiveRules(account, accountsById = {}) {
  const src = account?.rules_from && accountsById[account.rules_from] ? accountsById[account.rules_from] : account;
  return normalizeRules(src?.rules);
}

const FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function cairoNow(date = new Date()) {
  const p = Object.fromEntries(FMT.formatToParts(date).map(x => [x.type, x.value]));
  const dateKey = `${p.year}-${p.month}-${p.day}`;
  const day = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  const weekStart = new Date(Date.parse(`${dateKey}T00:00:00Z`) - day * 86400000).toISOString().slice(0, 10);
  return { day, minutes: Number(p.hour) * 60 + Number(p.minute), dateKey, weekKey: weekStart };
}

// "2026-12-15T18:00" من غير منطقة زمنية = توقيت القاهرة؛ لو فيه Z أو +02:00 يتقري زي ما هو
export function cairoLocalToIso(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(String(text || '').trim());
  if (!m) { const t = Date.parse(text); return Number.isNaN(t) ? null : new Date(t).toISOString(); }
  const want = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  let t = want;
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(FMT.formatToParts(new Date(t)).map(x => [x.type, x.value]));
    t += want - Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +(m[6] || 0));
  }
  return new Date(t).toISOString();
}

const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
function inWindow(rules, c) {
  return rules.days.includes(c.day) && c.minutes >= mins(rules.from) && c.minutes < mins(rules.to);
}

export function slotKey(rules, date = new Date()) {
  const c = cairoNow(date);
  if (!rules.perDay || !inWindow(rules, c)) return null;
  const from = mins(rules.from), len = (mins(rules.to) - from) / rules.perDay;
  return `${c.dateKey}#${Math.min(rules.perDay - 1, Math.floor((c.minutes - from) / len))}`;
}

// explicit = أمر صريح من صاحب الشركة: مفيش حاجة توقفه
export function gate({ rules, teamEnabled, counts = { day: 0, week: 0 }, date = new Date(), explicit = false }) {
  if (explicit) return { ok: true, reason: '' };
  if (!teamEnabled) return { ok: false, reason: 'الفريق متوقف' };
  if (rules.mode === 'off') return { ok: false, reason: 'الصفحة متوقفة' };
  if (!inWindow(rules, cairoNow(date))) return { ok: false, reason: 'برة مواعيد النزول' };
  if (counts.day >= rules.perDay) return { ok: false, reason: 'وصلنا الحد اليومي' };
  if (counts.week >= rules.perWeek) return { ok: false, reason: 'وصلنا الحد الأسبوعي' };
  return { ok: true, reason: '' };
}

export const shiftHours = (date = new Date()) => cairoNow(date).minutes >= 8 * 60;
