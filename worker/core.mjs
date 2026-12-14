// قلب الموظف الآلي (منفصل عن الاتصال عشان يتجرّب من غير نت)
import { readFileSync, readdirSync, statSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { effectiveRules, shiftHours } from './social/rules.mjs';
import { buildPackPrompt, parsePack, buildReviewPrompt, parseReview } from './social/review.mjs';
import { buildPlanPrompt, parsePlan, buildTaskPrompt, contentType, safeName, memberById } from './lib.mjs';

export function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = join(dir, d.name);
    return d.isDirectory() ? listFiles(p) : [p];
  }).filter(p => statSync(p).size < 45 * 1024 * 1024);
}

const check = ({ error }) => { if (error) throw error; };

// بينزّل ملف من التخزين لو مش موجود عندنا
export async function downloadTo(sb, bucket, path, dest, log = () => {}) {
  if (existsSync(dest)) return true;
  const { data, error } = await sb.storage.from(bucket).download(path);
  if (error || !data) { log('تحميل ملف فشل'); return false; }
  mkdirSync(join(dest, '..'), { recursive: true });
  writeFileSync(dest, Buffer.from(await data.arrayBuffer()));
  return true;
}

// مكتبة البراند → WORK/brand/library/
export async function syncLibrary(sb, WORK, log = () => {}) {
  const library = [];
  const { data: lib } = await sb.from('library_files').select('*').order('created_at');
  for (const l of lib || []) {
    const rel = join('brand', 'library', safeName(basename(l.path)));
    if (await downloadTo(sb, 'uploads', l.path, join(WORK, rel), log)) library.push({ path: rel, label: l.label || '' });
  }
  return library;
}

// بيرفع كل ملفات فولدر على التخزين ويرجّع قايمتها
export async function uploadDir(sb, dir, prefix, log = () => {}) {
  const uploaded = [];
  for (const [i, f] of listFiles(dir).entries()) {
    const name = f.split(/[\\/]/).pop();
    const path = `${prefix}/${i + 1}-${safeName(name)}`;
    const { error } = await sb.storage.from('outputs').upload(path, readFileSync(f), { contentType: contentType(f), upsert: true });
    if (!error) uploaded.push({ path, name, type: contentType(f) }); else log('رفع ملف فشل:', error.message);
  }
  return uploaded;
}

export function makeWorker({ sb, runClaude, WORK, log = () => {} }) {
  const say = async (content, extra = {}) => check(await sb.from('messages').insert({ role: 'assistant', content, status: 'done', ...extra }));

  // ملفات الرسالة → WORK/input/<id>/ ، ومكتبة البراند → WORK/brand/library/
  async function prepareFiles(msg) {
    const attached = [];
    for (const f of Array.isArray(msg.files) ? msg.files : []) {
      const rel = join('input', String(msg.id), safeName(f.name || basename(f.path)));
      if (await downloadTo(sb, f.bucket || 'uploads', f.path, join(WORK, rel), log)) attached.push({ rel, file: { path: f.path, name: f.name, type: f.type, bucket: f.bucket || 'uploads' } });
    }
    const library = await syncLibrary(sb, WORK, log);
    return { attached, library };
  }

  async function loadAccounts() {
    const { data, error } = await sb.from('social_accounts').select('*');
    return error ? [] : (data || []).filter(a => a.status === 'connected');
  }

  async function makeChatPost(msg, publish, done, candidates, accounts) {
    const byId = Object.fromEntries(accounts.map(a => [a.id, a]));
    const targets = publish.accounts.includes('all')
      ? accounts.filter(a => effectiveRules(a, byId).mode !== 'off')
      : publish.accounts.map(id => byId[id]).filter(Boolean);
    if (!targets.length) return say('مفيش صفحة متربطة شغالة أنزّل عليها. اربط صفحاتك من تبويب صفحاتي.');
    const names = candidates.map(c => c.name);
    const pack = parsePack(await runClaude(buildPackPrompt(done, candidates, targets), { json: true }), targets.map(t => t.id), names);
    if (!pack) return say('⚠️ ما قدرتش أجهز البوست النهائي. اطلبه تاني.');
    const files = pack.files.map(n => candidates.find(c => c.name === n)).filter(Boolean);
    const review = parseReview(await runClaude(buildReviewPrompt({ captions: pack.captions, fileNames: pack.files }, effectiveRules(targets[0], byId)), { json: true }));
    const status = publish.direct && review.pass ? (publish.at ? 'scheduled' : 'approved') : 'proposed';
    const id = randomUUID();
    check(await sb.from('posts').insert({ id, origin: 'chat', message_id: msg.id, title: pack.title, files, review, status, scheduled_at: publish.at, explicit: true }));
    check(await sb.from('post_targets').insert(targets.filter(t => pack.captions[t.id]).map(t => ({ post_id: id, account_id: t.id, caption: pack.captions[t.id], status: 'pending' }))));
    const why = review.pass ? '' : `\n\nالمراجع شايف: ${review.reasons.join('، ')}`;
    const head = status === 'proposed' ? '📝 جهزت البوست — راجعه في صفحاتي أو من الكارت ده' : status === 'scheduled' ? '🗓️ البوست اتجدول وهينزل في ميعاده' : '🚀 البوست اتوافق عليه وهينزل دلوقتي';
    await say(`${head}: ${pack.title}${why}`, { post_id: id });
  }

  async function handle(msg) {
    log('📩 طلب جديد', msg.id);
    const { data: profile } = await sb.from('profile').select('brand,niche,audience,platform').eq('id', 1).maybeSingle();
    const { attached, library } = await prepareFiles(msg);
    const accounts = await loadAccounts();
    const attachedRel = attached.map(a => a.rel);
    const plan = parsePlan(await runClaude(buildPlanPrompt(msg.content, profile || {}, { files: attachedRel, library, accounts }), { json: true }), { accountIds: accounts.map(a => a.id) });
    const list = plan.tasks.map((t, i) => `${i + 1}. ${memberById(t.employee_id).name}: ${t.title}`).join('\n');
    await say(plan.tasks.length ? `${plan.reply}\n\nوزّعت الشغل كده:\n${list}` : plan.reply);
    const candidates = attached.map(a => a.file);
    if (!plan.tasks.length) { if (plan.publish) await makeChatPost(msg, plan.publish, [], candidates, accounts); return; }

    const stamp = Date.now();
    const rows = plan.tasks.map((t, i) => ({ id: `${String(msg.id).slice(0, 8)}-${stamp.toString(36)}-${i + 1}`, title: t.title, employee_id: t.employee_id,
      status: 'todo', created_at: stamp + i, prompt: t.prompt, message_id: msg.id }));
    check(await sb.from('tasks').insert(rows));

    const done = [];
    for (const row of rows) {
      const who = memberById(row.employee_id).name;
      log(`🛠️ ${row.employee_id} شغّال على مهمة ${row.id}`);
      check(await sb.from('tasks').update({ status: 'doing' }).eq('id', row.id));
      const outDir = join('output', row.id);
      mkdirSync(join(WORK, outDir), { recursive: true });
      let result, ok = true;
      try { result = await runClaude(buildTaskPrompt(row, { outDir, previous: done, files: attachedRel, library }), {}); }
      catch (e) { ok = false; result = `حصلت مشكلة: ${String(e.message).slice(0, 400)}`; }

      const uploaded = await uploadDir(sb, join(WORK, outDir), row.id, log);
      candidates.push(...uploaded.map(u => ({ ...u, bucket: 'outputs' })));
      check(await sb.from('tasks').update({ status: ok ? 'done' : 'todo', result, files: uploaded }).eq('id', row.id));
      await say(`${ok ? '✅' : '⚠️'} ${who} — ${row.title}\n\n${result}`, { files: uploaded, task_id: row.id });
      if (ok) done.push({ title: row.title, result: result.slice(0, 1500) });
    }
    await say('🎉 الفريق خلّص المهام. الملفات في الرسايل اللي فوق وفي صفحة المهام.');
    if (plan.publish) await makeChatPost(msg, plan.publish, done, candidates, accounts);
  }

  // يستلم أقدم رسالة جديدة وينفذها. يرجّع true لو اشتغل على حاجة.
  async function tick() {
    const { data, error } = await sb.from('messages').select('*').eq('role', 'user').eq('status', 'new').order('created_at').limit(1);
    if (error) throw error;
    const msg = data?.[0];
    if (!msg) return false;
    const { data: claimed } = await sb.from('messages').update({ status: 'working' }).eq('id', msg.id).eq('status', 'new').select();
    if (!claimed?.length) return true;
    try {
      await handle(msg);
      await sb.from('messages').update({ status: 'done' }).eq('id', msg.id);
    } catch (e) {
      log('❌', e.message);
      await sb.from('messages').update({ status: 'error' }).eq('id', msg.id);
      await say(`⚠️ حصلت مشكلة وأنا بنفذ الطلب: ${String(e.message).slice(0, 300)}`, { status: 'error' });
    }
    return true;
  }
  return { tick, handle };
}

// فيه شغل مستني؟ (رسالة جديدة، بوست اتوافق عليه أو جه ميعاده، رد اتوافق عليه)
const has = async q => { const { data, error } = await q; return !error && (data || []).length > 0; };
export const SHIFT_GAP_MIN = 115;
// الشيفت مستحق: في مواعيد الشغل، وفي صفحة متربطة، ومفيش شيفت اشتغل آخر ساعتين تقريباً
export async function shiftDue(sb, now = new Date()) {
  if (!shiftHours(now)) return false;
  if (!(await has(sb.from('social_accounts').select('id').eq('status', 'connected').limit(1)))) return false;
  const since = new Date(now.getTime() - SHIFT_GAP_MIN * 60000).toISOString();
  return !(await has(sb.from('activity').select('id').eq('kind', 'shift').gte('created_at', since).limit(1)));
}

export async function isPending(sb, now = new Date()) {
  if (await has(sb.from('messages').select('id').eq('role', 'user').eq('status', 'new').limit(1))) return true;
  if (await has(sb.from('posts').select('id').eq('status', 'approved').limit(1))) return true;
  if (await has(sb.from('posts').select('id').eq('status', 'scheduled').lte('scheduled_at', now.toISOString()).limit(1))) return true;
  if (await has(sb.from('comment_replies').select('id').eq('status', 'approved').limit(1))) return true;
  return shiftDue(sb, now);
}
