// الشيفت: كل ساعتين الفريق يرد على الكومنتات ويجهّز بوستات صور/كاروسيل حسب قواعد صاحب الشركة
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { gate, effectiveRules, slotKey, cairoNow, shiftHours } from './rules.mjs';
import { buildPackPrompt, parsePack, buildReviewPrompt, parseReview } from './review.mjs';
import { buildTaskPrompt } from '../lib.mjs';
import { syncLibrary, uploadDir } from '../core.mjs';

const check = ({ error }) => { if (error) throw error; };
const MAX_OPEN = 3;

export function buildCommentsPrompt(comments, rules, pageName) {
  return `إنت مسؤول الكومنتات في صفحة "${pageName}". دي الكومنتات الجديدة:
${comments.map(c => `- [${c.id}] ${c.from}: ${c.text}`).join('\n')}

الأسلوب واللهجة: ${rules.tone || 'ودود وبالعامية المصرية'}
ممنوع خالص: ${rules.forbidden.join('، ') || '-'}
حاجات لازم ترجع فيها لصاحب الشركة ومترّدش: ${rules.escalate.join('، ') || '-'}
تعليمات زيادة: ${rules.extra || '-'}

لكل كومنت اختار: "reply" (واكتب الرد بلغة/لهجة الكومنت) أو "escalate" (لو من الحاجات اللي لازم ترجع فيها) أو "skip" (سبام أو مش محتاج رد).
رد بـ JSON بس: [{"comment_id": "...", "action": "reply", "text": "..."}]`;
}

function parseDecisions(text) {
  const raw = String(text ?? ''); const a = raw.indexOf('['), b = raw.lastIndexOf(']');
  if (a < 0 || b <= a) return [];
  try {
    return JSON.parse(raw.slice(a, b + 1)).filter(d => d && d.comment_id && ['reply', 'escalate', 'skip'].includes(d.action))
      .map(d => ({ comment_id: String(d.comment_id), action: d.action, text: String(d.text || '').slice(0, 1000) }));
  } catch { return []; }
}

export function makeShift({ sb, meta, publisher, runClaude, WORK, now = () => new Date(), log = () => {} }) {
  const say = async (content, extra = {}) => check(await sb.from('messages').insert({ role: 'assistant', content, status: 'done', ...extra }));
  const teamOn = async () => { const { data } = await sb.from('settings').select('*').eq('id', 1).maybeSingle(); return data?.team_enabled !== false; };

  async function expire(today) {
    const { data } = await sb.from('posts').select('*').eq('status', 'proposed');
    for (const p of data || []) if (p.slot && p.slot.slice(0, 10) < today) check(await sb.from('posts').update({ status: 'expired' }).eq('id', p.id));
  }

  async function handleComments(acc, rules) {
    let token;
    try { token = await publisher.readToken(acc); } catch (e) { if (e.isAuth) await sb.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', acc.id); return 0; }
    const since = acc.last_comment_check ? new Date(acc.last_comment_check) : new Date(now().getTime() - 86400000);
    const all = await meta.listComments({ platform: acc.platform, objectId: acc.external_id, token, since });
    const { data: known } = await sb.from('comment_replies').select('*').eq('account_id', acc.id);
    const seen = new Set((known || []).map(k => k.comment_id));
    const fresh = all.filter(c => !seen.has(c.id));
    let sent = 0;
    if (fresh.length) {
      const decisions = parseDecisions(await runClaude(buildCommentsPrompt(fresh, rules, acc.name), { json: true }));
      // لو صاحب الشركة وقّف الفريق وإحنا بنفكر، مانكتبش حاجة ونسيب الكومنتات للمرة الجاية
      if (!(await teamOn())) return 0;
      for (const d of decisions) {
        const c = fresh.find(x => x.id === d.comment_id);
        if (!c) continue;
        const row = { account_id: acc.id, comment_id: c.id, comment_text: c.text, reply_text: d.text };
        if (d.action === 'escalate') {
          check(await sb.from('comment_replies').insert({ ...row, status: 'escalated' }));
          await say(`⚠️ كومنت محتاج ردك على ${acc.name} من ${c.from || 'حد'}: "${c.text}"`);
        } else if (d.action === 'skip' || !d.text) {
          check(await sb.from('comment_replies').insert({ ...row, status: 'skipped' }));
        } else if (rules.comments === 'auto' && await teamOn()) {
          try {
            await meta.reply({ platform: acc.platform, commentId: c.id, token, text: d.text });
            check(await sb.from('comment_replies').insert({ ...row, status: 'sent' }));
            await sb.from('activity').insert({ account_id: acc.id, kind: 'reply', summary: `رد على كومنت في ${acc.name}` });
            sent++;
          } catch { check(await sb.from('comment_replies').insert({ ...row, status: 'failed' })); }
        } else check(await sb.from('comment_replies').insert({ ...row, status: 'proposed' }));
      }
    }
    check(await sb.from('social_accounts').update({ last_comment_check: now().toISOString() }).eq('id', acc.id));
    return sent;
  }

  async function makeContent(rules, library) {
    const id = randomUUID().slice(0, 8);
    const outDir = join('output', `shift-${id}`);
    mkdirSync(join(WORK, outDir), { recursive: true });
    const { data: recent } = await sb.from('posts').select('*').gte('created_at', new Date(now().getTime() - 14 * 86400000).toISOString());
    const { data: weekly } = await sb.from('activity').select('*').eq('kind', 'weekly').order('created_at', { ascending: false }).limit(1);
    const lib = rules.useTemplates && rules.templates.length ? library.filter(l => rules.templates.some(t => l.path.includes(t) || l.label === t)) : library;
    const idea = await runClaude(buildTaskPrompt({ employee_id: 'writer', title: 'فكرة بوست النهارده',
      prompt: `اختار فكرة بوست واحدة من المواضيع دي: ${rules.pillars.join('، ') || 'أي موضوع مناسب للبراند'}.
ماتكررش المواضيع اللي نزلت قريب: ${(recent || []).map(p => p.title).filter(Boolean).join('، ') || '-'}.
${weekly?.[0]?.summary ? `ملخص الأسبوع اللي فات (استفيد منه): ${weekly[0].summary}` : ''}
الأسلوب: ${rules.tone || '-'}. ممنوع: ${rules.forbidden.join('، ') || '-'}. ${rules.extra}
اكتب الفكرة والكابشن ونص الصور (لو كاروسيل) بالتفصيل.` }, { outDir, library: lib }), {});
    const done = [{ title: 'فكرة البوست', result: String(idea).slice(0, 1500) }];
    const design = await runClaude(buildTaskPrompt({ employee_id: 'designer', title: 'تصميم البوست',
      prompt: `صمم البوست ده صور PNG بس (صورة واحدة أو كاروسيل لحد ١٠ صور، مقاس 1080x1350). مفيش فيديو.${rules.useTemplates ? ' لازم تمشي على التمبلت.' : ''}` },
    { outDir, previous: done, library: lib }), {});
    done.push({ title: 'التصميم', result: String(design).slice(0, 1500) });
    const files = (await uploadDir(sb, join(WORK, outDir), `shift-${id}`, log)).filter(f => f.type.startsWith('image/')).map(f => ({ ...f, bucket: 'outputs' }));
    return { done, files };
  }

  async function propose(group, rules, byId, library, slot) {
    const { done, files } = await makeContent(rules, library);
    if (!files.length) { log('الشيفت ما طلعش صور'); return null; }
    const pack = parsePack(await runClaude(buildPackPrompt(done, files, group), { json: true }), group.map(a => a.id), files.map(f => f.name));
    if (!pack) return null;
    const chosen = pack.files.map(n => files.find(f => f.name === n)).filter(Boolean);
    const review = parseReview(await runClaude(buildReviewPrompt({ captions: pack.captions, fileNames: pack.files }, rules), { json: true }));
    if (!(await teamOn())) { log('الفريق اتوقف قبل الكارت'); return null; }
    const id = randomUUID();
    const post = { id, origin: 'shift', title: pack.title, files: chosen.length ? chosen : files.slice(0, 10), review, slot, status: 'proposed', explicit: false, created_at: now().toISOString() };
    check(await sb.from('posts').insert(post));
    check(await sb.from('post_targets').insert(group.filter(a => pack.captions[a.id]).map(a => ({ post_id: id, account_id: a.id, caption: pack.captions[a.id], status: 'pending' }))));
    if (rules.mode === 'auto' && review.pass && await teamOn()) {
      check(await sb.from('posts').update({ status: 'approved' }).eq('id', id));
      return { post: { ...post, status: 'approved' }, auto: true };
    }
    const why = review.pass ? '' : `\nالمراجع شايف: ${review.reasons.join('، ')}`;
    await say(`📝 بوست مقترح لـ ${group.map(a => a.name).join(' و ')}: ${pack.title} — مستني موافقتك في صفحاتي${why}`, { post_id: id });
    return { post, auto: false };
  }

  async function weekly(accounts, c) {
    if (c.day !== 0) return;
    const { data: last } = await sb.from('activity').select('*').eq('kind', 'weekly');
    if ((last || []).some(a => cairoNow(new Date(a.created_at)).weekKey === c.weekKey)) return;
    const rows = [];
    for (const acc of accounts) {
      try { rows.push(...(await meta.insights({ platform: acc.platform, objectId: acc.external_id, token: await publisher.readToken(acc), since: new Date(now().getTime() - 7 * 86400000) })).map(r => ({ ...r, page: acc.name }))); }
      catch { log('الإحصائيات فشلت', acc.id); }
    }
    if (!rows.length) return;
    const top = rows.sort((a, b) => b.reach - a.reach).slice(0, 3);
    const summary = top.map((r, i) => `${i + 1}. ${String(r.text).slice(0, 60) || 'بوست'} (${r.page}) — وصل لـ ${r.reach} وعليه ${r.likes} لايك و${r.comments} كومنت`).join('\n');
    check(await sb.from('activity').insert({ kind: 'weekly', summary, created_at: now().toISOString() }));
    await say(`📊 ملخص الأسبوع — أحسن البوستات:\n${summary}`);
  }

  async function run() {
    const out = { replies: 0, proposals: 0, published: 0 };
    const n = now();
    if (!shiftHours(n)) return out;
    const c = cairoNow(n);
    await expire(c.dateKey);
    const { data: list } = await sb.from('social_accounts').select('*');
    const accounts = (list || []).filter(a => a.status === 'connected');
    const byId = Object.fromEntries((list || []).map(a => [a.id, a]));
    const meta_ = accounts.filter(a => a.platform === 'facebook' || a.platform === 'instagram');

    for (const acc of meta_) {
      const rules = effectiveRules(acc, byId);
      if (rules.comments === 'off' || !(await teamOn())) continue;
      try { out.replies += await handleComments(acc, rules); } catch { log('الكومنتات فشلت', acc.id); }
    }

    const groups = {};
    for (const acc of meta_) (groups[acc.rules_from && byId[acc.rules_from] ? acc.rules_from : acc.id] ||= []).push(acc);
    const library = Object.keys(groups).length ? await syncLibrary(sb, WORK, log) : [];
    const { data: allPosts } = await sb.from('posts').select('*');
    const { data: allTargets } = await sb.from('post_targets').select('*');
    for (const group of Object.values(groups)) {
      if (!(await teamOn())) break;
      const rules = effectiveRules(group[0], byId);
      const slot = slotKey(rules, n);
      if (!slot) continue;
      // الصفحات اللي بتشارك نفس القواعد بتاخد فكرة واحدة، فالميعاد وعدد الكروت المفتوحة بيتحسبوا للمجموعة كلها
      const ids = new Set(group.map(a => a.id));
      const postIds = new Set((allTargets || []).filter(t => ids.has(t.account_id)).map(t => t.post_id));
      const groupPosts = (allPosts || []).filter(p => postIds.has(p.id));
      if (groupPosts.some(p => p.slot === slot && p.status !== 'rejected')) continue;
      if (groupPosts.filter(p => p.status === 'proposed').length >= MAX_OPEN) continue;
      const eligible = [];
      for (const acc of group) if (gate({ rules, teamEnabled: true, counts: await publisher.counts(acc.id), date: n }).ok) eligible.push(acc);
      if (!eligible.length) continue;
      try {
        const res = await propose(eligible, rules, byId, library, slot);
        if (!res) continue;
        out.proposals++;
        if (res.auto && await teamOn()) out.published += (await publisher.publishPost(res.post)).published;
      } catch (e) { log('الشيفت فشل في بوست', String(e.message).slice(0, 100)); }
    }

    await weekly(meta_, c);
    out.replies += await publisher.sendApprovedReplies();
    return out;
  }

  return { run };
}
