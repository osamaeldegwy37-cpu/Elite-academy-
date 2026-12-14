// تبويب "صفحاتي": الصفحات المتربطة، القواعد، الكروت اللي مستنية موافقتك، وسجل الشغل
import { metaLoginUrl, tiktokLoginUrl, redirectFor, rulesToForm, formToRules, rulesProblem, safeHref, statusLabel, cairoLocalToIso, isoToCairoLocal } from './social.js';

const ICON = { facebook: '📘', instagram: '📸', tiktok: '🎵' };
const PLATFORM = { facebook: 'فيسبوك', instagram: 'انستجرام', tiktok: 'تيك توك' };
const DAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const GUIDE = 'https://github.com/osamaeldegwy37-cpu/Elite-academy-/blob/main/setup/SOCIAL-AR.md';

export function makePages({ $, getBackend, esc, toast, fileHtml, cfg, sheet }) {
  let accounts = [], posts = [], replies = [], activity = [], settings = { team_enabled: true };
  const accById = id => accounts.find(a => a.id === id);
  const fbOf = () => accounts.find(a => a.platform === 'facebook');
  const when = iso => (iso ? isoToCairoLocal(iso).replace('T', ' ') : '');

  async function load() {
    const b = getBackend();
    const r = await Promise.allSettled([b.listAccounts(), b.listPosts(), b.listReplies(), b.listActivity(), b.getSettings()]);
    const v = (i, d) => (r[i].status === 'fulfilled' ? r[i].value : d);
    accounts = v(0, []); posts = v(1, []); replies = v(2, []); activity = v(3, []); settings = v(4, { team_enabled: true });
  }

  const metaReady = () => !!(cfg.META_APP_ID && cfg.SOCIAL_AUTH_URL);
  const tiktokReady = () => !!(cfg.TIKTOK_CLIENT_KEY && cfg.SOCIAL_AUTH_URL);

  function accHtml(a) {
    const broken = a.status === 'needs_reconnect';
    return `<div class="acc"><span class="acc-icon">${ICON[a.platform] || '🔗'}</span>
      <div class="acc-name"><b>${esc(a.name || PLATFORM[a.platform])}</b><span class="muted">${PLATFORM[a.platform]}${a.rules_from ? ' · نفس قواعد فيسبوك' : ''}</span></div>
      <span class="badge ${broken ? 'bad' : ''}">${broken ? 'الربط اتقطع' : 'متربطة ✓'}</span>
      <div class="row">${broken ? `<button class="btn small" data-reconnect="${a.platform === 'tiktok' ? 'tiktok' : 'meta'}">اربط تاني</button>` : ''}
        <button class="btn small ghost" data-rules="${esc(a.id)}">القواعد</button>
        <button class="btn small ghost" data-disconnect="${esc(a.id)}">افصل</button></div></div>`;
  }

  function cardHtml(p) {
    const targets = p.post_targets || [];
    const imgs = (p.files || []).filter(f => String(f.type).startsWith('image/') || String(f.type).startsWith('video/')).slice(0, 4);
    return `<div class="card post-card" id="card-${esc(p.id)}" data-card="${esc(p.id)}">
      <div class="pc-head"><b>${esc(p.title || 'بوست')}</b><span class="muted">${p.origin === 'shift' ? 'اقتراح من الشيفت' : 'من الشات'}</span></div>
      ${imgs.length ? `<div class="files pc-files">${imgs.map(fileHtml).join('')}</div>` : ''}
      ${p.review && p.review.pass === false ? `<p class="warn">المراجع شايف: ${esc((p.review.reasons || []).join('، '))}</p>` : ''}
      ${targets.map(t => { const a = accById(t.account_id) || {}; return `<div class="pc-target"><div class="muted">${ICON[a.platform] || ''} ${esc(a.name || '')}</div>
        <p>${esc(t.caption)}</p><button class="linkbtn" data-edit="${esc(t.id)}">عدّل الكابشن</button></div>`; }).join('')}
      <div class="row"><button class="btn small" data-approve="${esc(p.id)}">انشر دلوقتي</button>
        <button class="btn small ghost" data-schedule="${esc(p.id)}">جدول</button>
        <button class="btn small ghost" data-reject="${esc(p.id)}">ارفض</button></div>
      <div class="sched" id="schedbox-${esc(p.id)}" hidden><input type="datetime-local" id="sched-${esc(p.id)}">
        <button class="btn small" data-schedok="${esc(p.id)}">تأكيد الميعاد</button><span class="muted">بتوقيت القاهرة</span></div></div>`;
  }

  function replyHtml(r) {
    const a = accById(r.account_id) || {};
    const esc8 = r.status === 'escalated';
    return `<div class="card reply-card ${esc8 ? 'escalated' : ''}"><div class="muted">${ICON[a.platform] || ''} ${esc(a.name || '')} — ${esc8 ? '⚠️ كومنت محتاج ردك بنفسك' : 'رد جاهز على كومنت'}</div>
      <p class="comment">"${esc(r.comment_text || '')}"</p>
      <textarea data-replytext="${esc(r.id)}" rows="2" placeholder="اكتب الرد">${esc(r.reply_text || '')}</textarea>
      <div class="row"><button class="btn small" data-sendreply="${esc(r.id)}">ابعت الرد</button>
        <button class="btn small ghost" data-skipreply="${esc(r.id)}">${esc8 ? 'تمام، شفته' : 'تجاهل'}</button></div></div>`;
  }

  function render() {
    const on = settings.team_enabled !== false;
    const waiting = posts.filter(p => p.status === 'proposed');
    const recent = posts.filter(p => p.status !== 'proposed').slice(0, 15);
    $('#tab-pages').innerHTML = `
      <div class="card form"><h2>صفحاتي</h2>
        ${accounts.length ? accounts.map(accHtml).join('') : '<p class="muted">لسه مفيش صفحات متربطة. اربط صفحاتك والفريق يمسكها بالقواعد اللي انت تحددها.</p>'}
        <div class="row connect">
          <button class="btn" id="connectMeta" ${metaReady() ? '' : 'disabled'}>📘📸 اربط فيسبوك وانستجرام</button>
          <button class="btn ghost" id="connectTikTok" ${tiktokReady() ? '' : 'disabled'}>🎵 اربط تيك توك</button></div>
        ${metaReady() && tiktokReady() ? '' : `<p class="muted">${metaReady() ? 'تيك توك' : 'الربط'} محتاج إعداد — <a href="${GUIDE}" target="_blank" rel="noopener">شوف الدليل</a></p>`}
      </div>
      <div class="card form team-switch"><b>${on ? '● الفريق شغّال' : '⏸ الفريق متوقف'}</b>
        <p class="muted">${on ? 'الفريق بيشتغل على الصفحات لوحده في حدود القواعد.' : 'الفريق مش هيعمل أي حاجة لوحده لحد ما تشغّله. اللي انت بتوافق عليه بنفسك بينزل عادي.'}</p>
        <button class="btn ${on ? 'ghost' : ''}" id="teamToggle">${on ? '⏸ وقّف الفريق' : '▶️ شغّل الفريق'}</button></div>
      <h2 class="sec">مستني موافقتك <small>${waiting.length + replies.length}</small></h2>
      ${waiting.map(cardHtml).join('')}${replies.map(replyHtml).join('')}
      ${waiting.length + replies.length ? '' : '<div class="empty">مفيش حاجة مستنياك دلوقتي 👌</div>'}
      <h2 class="sec">آخر البوستات</h2>
      ${recent.length ? recent.map(p => `<div class="card post-mini"><b>${esc(p.title || 'بوست')}</b>${p.scheduled_at && p.status === 'scheduled' ? `<span class="muted"> — ${when(p.scheduled_at)}</span>` : ''}
        ${(p.post_targets || []).map(t => { const a = accById(t.account_id) || {}; return `<div class="muted">${ICON[a.platform] || ''} ${esc(statusLabel(t, p))}${safeHref(t.permalink) ? ` · <a href="${esc(safeHref(t.permalink))}" target="_blank" rel="noopener">افتح</a>` : ''}</div>`; }).join('')}</div>`).join('')
        : '<div class="empty">لسه مفيش بوستات</div>'}
      <h2 class="sec">سجل الشغل</h2>
      <div class="card">${activity.length ? activity.map(x => `<div class="log"><span class="muted">${when(x.created_at)}</span> ${esc(x.summary || x.kind)}${safeHref(x.link) ? ` · <a href="${esc(safeHref(x.link))}" target="_blank" rel="noopener">افتح</a>` : ''}</div>`).join('') : '<div class="empty">لسه مفيش شغل</div>'}</div>`;
  }

  async function act(fn, ok) {
    try { await fn(); if (ok) toast(ok); await load(); render(); }
    catch (e) { toast(e?.message && /[؀-ۿ]/.test(e.message) ? e.message : 'مقدرناش نحفظ. اتأكد من النت'); }
  }

  async function connect(platform) {
    try {
      const state = await getBackend().startConnect(platform);
      const redirect = redirectFor(cfg.SOCIAL_AUTH_URL, platform);
      location.href = platform === 'meta' ? metaLoginUrl({ appId: cfg.META_APP_ID, redirect, state, configId: cfg.META_CONFIG_ID }) : tiktokLoginUrl({ clientKey: cfg.TIKTOK_CLIENT_KEY, redirect, state });
    } catch { toast('مقدرناش نبدأ الربط. اتأكد إنك شغّلت ملف supabase-social.sql'); }
  }

  function openRules(id) {
    const a = accById(id); if (!a) return;
    const fb = a.platform === 'instagram' ? fbOf() : null;
    const f = rulesToForm(a.rules || {});
    const opt = (name, val, label) => `<option value="${val}" ${f[name] === val ? 'selected' : ''}>${label}</option>`;
    sheet.innerHTML = `<div class="sheet-head"><div class="face">${ICON[a.platform]}</div><div><b>قواعد ${esc(a.name || '')}</b><div class="muted" style="margin:0">الحدود اللي الفريق ماشي عليها</div></div>
      <button class="x" aria-label="إغلاق">×</button></div>
      <form id="rulesForm" class="sheet-body form">
        ${fb ? `<label class="check"><input type="checkbox" name="same" ${a.rules_from ? 'checked' : ''}> نفس قواعد فيسبوك (${esc(fb.name || '')})</label>` : ''}
        <fieldset ${fb && a.rules_from ? 'disabled' : ''}>
        <label>طريقة الشغل <select name="mode">${opt('mode', 'ask', 'يستأذنوني الأول')}${opt('mode', 'auto', 'ينزّلوا لوحدهم')}${opt('mode', 'off', 'متوقف')}</select></label>
        <div class="two"><label>أقصى بوستات في اليوم <input name="perDay" type="number" min="0" max="10" value="${esc(f.perDay)}"></label>
          <label>في الأسبوع <input name="perWeek" type="number" min="0" max="50" value="${esc(f.perWeek)}"></label></div>
        <div class="days">${DAYS.map((d, i) => `<label class="check"><input type="checkbox" name="days" value="${i}" ${f.days.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div>
        <div class="two"><label>من الساعة <input name="from" type="time" value="${esc(f.from)}"></label><label>لحد الساعة <input name="to" type="time" value="${esc(f.to)}"></label></div>
        <label>المواضيع المسموحة (كل موضوع في سطر) <textarea name="pillars" rows="3">${esc(f.pillars)}</textarea></label>
        <label>ممنوع خالص (كل حاجة في سطر) <textarea name="forbidden" rows="3" placeholder="أسعار&#10;سياسة&#10;منافسين">${esc(f.forbidden)}</textarea></label>
        <label>الأسلوب واللهجة <input name="tone" value="${esc(f.tone)}" placeholder="مثلاً: ودود وبالعامية المصرية"></label>
        <label>الكومنتات <select name="comments">${opt('comments', 'draft', 'يكتبوا رد وأنا أوافق')}${opt('comments', 'auto', 'يردوا لوحدهم')}${opt('comments', 'off', 'مايردوش')}</select></label>
        <label>حاجات لازم ترجعلي فيها (كل حاجة في سطر) <textarea name="escalate" rows="3">${esc(f.escalate)}</textarea></label>
        <label class="check"><input type="checkbox" name="useTemplates" ${f.useTemplates ? 'checked' : ''}> استخدم التمبلت دايماً</label>
        <label>أسماء التمبلت من مكتبة البراند (اختياري، كل اسم في سطر) <textarea name="templates" rows="2">${esc(f.templates)}</textarea></label>
        <label>تعليمات زيادة <textarea name="extra" rows="3">${esc(f.extra)}</textarea></label>
        </fieldset>
        <button class="btn" type="submit">احفظ القواعد</button>
      </form>`;
    sheet.querySelector('.x').onclick = () => sheet.close();
    const form = sheet.querySelector('#rulesForm');
    form.elements.same?.addEventListener('change', ev => { form.querySelector('fieldset').disabled = ev.target.checked; });
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const fd = new FormData(form);
      const same = !!(fb && form.elements.same.checked);
      const data = Object.fromEntries([...fd.entries()].filter(([k]) => k !== 'days'));
      const rules = same ? (a.rules || {}) : formToRules({ ...data, days: fd.getAll('days'), useTemplates: form.elements.useTemplates.checked });
      const bad = same ? null : rulesProblem(rules);
      if (bad) return toast(bad);
      sheet.close();
      act(() => getBackend().saveRules(a.id, rules, same ? fb.id : null), 'اتحفظت القواعد ✓');
    });
    sheet.showModal();
  }

  function editCaption(targetId) {
    const t = posts.flatMap(p => p.post_targets || []).find(x => x.id === targetId); if (!t) return;
    sheet.innerHTML = `<div class="sheet-head"><div><b>عدّل الكابشن</b></div><button class="x" aria-label="إغلاق">×</button></div>
      <form id="capForm" class="sheet-body form"><textarea name="cap" rows="8">${esc(t.caption)}</textarea><button class="btn" type="submit">احفظ</button></form>`;
    sheet.querySelector('.x').onclick = () => sheet.close();
    sheet.querySelector('#capForm').addEventListener('submit', ev => {
      ev.preventDefault(); const v = ev.target.elements.cap.value.trim(); if (!v) return;
      sheet.close(); act(() => getBackend().editCaption(targetId, v), 'اتحفظ ✓');
    });
    sheet.showModal();
  }

  $('#tab-pages').addEventListener('click', ev => {
    const el = ev.target.closest('button'); if (!el) return;
    const b = getBackend(), d = el.dataset;
    if (el.id === 'connectMeta') return connect('meta');
    if (el.id === 'connectTikTok') return connect('tiktok');
    if (d.reconnect) return connect(d.reconnect);
    if (el.id === 'teamToggle') {
      const on = settings.team_enabled !== false;
      if (on && !confirm('توقف الفريق؟ مش هيعمل أي حاجة لوحده (لا بوستات ولا ردود) لحد ما تشغّله تاني.')) return;
      return act(() => b.setTeamEnabled(!on), on ? 'الفريق اتوقف' : 'الفريق رجع يشتغل ✓');
    }
    if (d.rules) return openRules(d.rules);
    if (d.disconnect) { const a = accById(d.disconnect); if (confirm(`تفصل ${a?.name || 'الصفحة'}؟ الفريق مش هيقدر يشتغل عليها لحد ما تربطها تاني.`)) act(() => b.disconnect(d.disconnect), 'اتفصلت'); return; }
    if (d.approve) return act(() => b.approvePost(d.approve), 'تمام، هينزل في دقايق ✓');
    if (d.reject) return act(() => b.rejectPost(d.reject), 'اترفض');
    if (d.schedule) { const box = $(`#schedbox-${CSS.escape(d.schedule)}`); box.hidden = !box.hidden; return; }
    if (d.schedok) {
      const iso = cairoLocalToIso($(`#sched-${CSS.escape(d.schedok)}`).value);
      if (!iso) return toast('اختار اليوم والساعة');
      if (Date.parse(iso) < Date.now() - 60000) return toast('الميعاد ده عدّى، اختار ميعاد جاي');
      return act(() => b.approvePost(d.schedok, iso), 'اتجدول ✓');
    }
    if (d.edit) return editCaption(d.edit);
    if (d.sendreply) {
      const text = $(`[data-replytext="${CSS.escape(d.sendreply)}"]`).value.trim();
      if (!text) return toast('اكتب الرد الأول');
      return act(() => b.approveReply(d.sendreply, text), 'الرد هيتبعت في دقايق ✓');
    }
    if (d.skipreply) return act(() => b.skipReply(d.skipreply));
  });

  return { load, render };
}
