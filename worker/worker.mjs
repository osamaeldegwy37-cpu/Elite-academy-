// "الموظف الآلي": شغّال على اللابتوب، بيستلم رسايل الشات من التطبيق، ويوزّعها على الفريق وينفذها بـ Claude Code
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeArgs, resultText } from './lib.mjs';
import { makeWorker, isPending, shiftDue } from './core.mjs';
import { makeMeta } from './social/meta.mjs';
import { makeTikTok } from './social/tiktok.mjs';
import { makePublisher } from './social/publish.mjs';
import { makeShift } from './social/shift.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries((existsSync(join(HERE, '.env')) ? readFileSync(join(HERE, '.env'), 'utf8') : '')
  .split(/\r?\n/).map(l => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)).filter(Boolean).map(m => [m[1], m[2].replace(/^['"]|['"]$/g, '')]));
// الرابط والمفتاح العام بيتقروا من js/config.js لو مش موجودين في .env
const appCfg = (() => { try { const t = readFileSync(join(HERE, '..', 'js', 'config.js'), 'utf8'); const g = k => (t.match(new RegExp(k + "\\s*=\\s*'([^']*)'")) || [])[1] || ''; return { SUPABASE_URL: g('SUPABASE_URL'), SUPABASE_KEY: g('SUPABASE_KEY') }; } catch { return {}; } })();
const cfg = k => process.env[k] || env[k] || appCfg[k] || '';
const ONCE = process.argv.includes('--once'), CHECK = process.argv.includes('--check'), SHIFT = process.argv.includes('--shift');

const WORK = cfg('WORK_DIR') || join(HERE, '..', 'work');
const CLAUDE = cfg('CLAUDE_BIN') || (process.platform === 'win32' ? 'claude.exe' : 'claude');
const POLL_MS = 4000;
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

function runClaude(prompt, opts) {
  return new Promise((resolve, reject) => {
    const p = spawn(CLAUDE, claudeArgs(prompt, opts), { cwd: WORK, shell: false, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (err += d));
    p.on('error', reject);
    p.on('close', code => (code === 0 ? resolve(resultText(out)) : reject(new Error(err.trim() || out.trim() || `claude exit ${code}`))));
  });
}

async function main() {
  const url = cfg('SUPABASE_URL'), key = cfg('SUPABASE_KEY'), email = cfg('WORKER_EMAIL'), password = cfg('WORKER_PASSWORD');
  if (!url || !key || !email || !password) { console.error('ناقص بيانات في worker/.env (SUPABASE_URL, SUPABASE_KEY, WORKER_EMAIL, WORKER_PASSWORD)'); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { error: loginErr } = await sb.auth.signInWithPassword({ email, password });
  if (loginErr) { console.error('الدخول فشل:', loginErr.message); process.exit(1); }
  if (!CHECK) log(ONCE ? '✅ بنشوف الطلبات الجديدة…' : '✅ الموظف الآلي شغّال ومستني أوامرك من التطبيق… (سيب الشباك ده مفتوح)');

  if (CHECK) { console.log(`pending=${(await isPending(sb)) ? 'true' : 'false'}`); return; }
  const worker = makeWorker({ sb, runClaude, WORK, log });
  const publisher = makePublisher({ sb, meta: makeMeta(), tiktok: makeTikTok({ clientKey: cfg('TIKTOK_CLIENT_KEY'), clientSecret: cfg('TIKTOK_CLIENT_SECRET') }), log });
  // النشر: البوستات اللي اتوافق عليها أو جه ميعادها، والردود اللي اتوافق عليها
  const publishPass = async () => {
    let n = 0;
    try { for (const p of await publisher.duePosts()) { await publisher.publishPost(p); n++; } n += await publisher.sendApprovedReplies(); }
    catch (e) { log('النشر وقف:', String(e.message).slice(0, 120)); }
    return n > 0;
  };
  // الشيفت بيتحدد من قاعدة البيانات (آخر شيفت امتى) عشان مايضيعش لو التشغيلات اتأخرت في الطابور
  if (SHIFT || (ONCE && await shiftDue(sb))) {
    log('🕑 بداية الشيفت');
    await sb.from('activity').insert({ kind: 'shift', summary: '🕑 شيفت الفريق بدأ' });
    const r = await makeShift({ sb, meta: makeMeta(), publisher, runClaude, WORK, log }).run();
    log(`الشيفت خلص: ${r.replies} رد، ${r.proposals} بوست، ${r.published} اتنشر`);
  }
  for (;;) {
    let busy = false;
    try { busy = await worker.tick(); } catch (e) { log('مشكلة اتصال، هحاول تاني…', e.message); }
    if (await publishPass()) busy = true;
    if (!busy && (ONCE || SHIFT)) { log('مفيش طلبات تانية.'); return; }
    if (!busy) await new Promise(r => setTimeout(r, POLL_MS));
  }
}
main().catch(e => { console.error(e.message); process.exit(1); });
