// قلب الموظف الآلي (منفصل عن الاتصال عشان يتجرّب من غير نت)
import { readFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildPlanPrompt, parsePlan, buildTaskPrompt, contentType, safeName, memberById } from './lib.mjs';

export function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = join(dir, d.name);
    return d.isDirectory() ? listFiles(p) : [p];
  }).filter(p => statSync(p).size < 45 * 1024 * 1024);
}

const check = ({ error }) => { if (error) throw error; };

export function makeWorker({ sb, runClaude, WORK, log = () => {} }) {
  const say = async (content, extra = {}) => check(await sb.from('messages').insert({ role: 'assistant', content, status: 'done', ...extra }));

  async function handle(msg) {
    log('📩 طلب جديد', msg.id);
    const { data: profile } = await sb.from('profile').select('brand,niche,audience,platform').eq('id', 1).maybeSingle();
    const plan = parsePlan(await runClaude(buildPlanPrompt(msg.content, profile || {}), { json: true }));
    const list = plan.tasks.map((t, i) => `${i + 1}. ${memberById(t.employee_id).name}: ${t.title}`).join('\n');
    await say(plan.tasks.length ? `${plan.reply}\n\nوزّعت الشغل كده:\n${list}` : plan.reply);
    if (!plan.tasks.length) return;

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
      try { result = await runClaude(buildTaskPrompt(row, { outDir, previous: done }), {}); }
      catch (e) { ok = false; result = `حصلت مشكلة: ${String(e.message).slice(0, 400)}`; }

      const files = [];
      listFiles(join(WORK, outDir)).forEach((f, i) => files.push({ f, i }));
      const uploaded = [];
      for (const { f, i } of files) {
        const name = f.split(/[\\/]/).pop();
        const path = `${row.id}/${i + 1}-${safeName(name)}`;
        const { error } = await sb.storage.from('outputs').upload(path, readFileSync(f), { contentType: contentType(f), upsert: true });
        if (!error) uploaded.push({ path, name, type: contentType(f) }); else log('رفع ملف فشل:', error.message);
      }
      check(await sb.from('tasks').update({ status: ok ? 'done' : 'todo', result, files: uploaded }).eq('id', row.id));
      await say(`${ok ? '✅' : '⚠️'} ${who} — ${row.title}\n\n${result}`, { files: uploaded, task_id: row.id });
      if (ok) done.push({ title: row.title, result: result.slice(0, 1500) });
    }
    await say('🎉 الفريق خلّص المهام. الملفات في الرسايل اللي فوق وفي صفحة المهام.');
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
