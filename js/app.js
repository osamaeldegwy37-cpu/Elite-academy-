import { DEPARTMENTS, EMPLOYEES } from './data.js';
import { STATUSES, createTask, moveTask, deleteTask } from './board.js';
import { fillPrompt } from './prompts.js';
import { makeLocal } from './local.js';
import { makeCloud, MAX_FILE, fileAllowed, BAD_TYPE } from './cloud.js';
import * as CFG from './config.js';
import { makePages } from './pages.js';
const { SUPABASE_URL, SUPABASE_KEY } = CFG;

const store = (() => { try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return localStorage; } catch { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: k => { delete m[k]; }, _s: m }; } })();
const $ = s => document.querySelector(s);
const FACES = { designer: '🎨', editor: '🎬', artist3d: '🧊', researcher: '🔎', pm: '🗂️', reviewer: '📝', accountant: '🧮', hands: '🖐️', supervisor: '🛰️', remote: '📱', writer: '✍️' };
const STATUS_NAMES = { todo: 'مطلوب', doing: 'شغّال', done: 'خلص' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const empById = id => EMPLOYEES.find(e => e.id === id);

let tasks = [];
let profile = {};
let messages = [];
let library = [];
let pending = []; // ملفات مختارة في الشات ومستنية الإرسال
let backend = makeLocal(store);

async function pickBackend() {
  if (!SUPABASE_URL || !SUPABASE_KEY) return makeLocal(store);
  try {
    if (!window.supabase) await new Promise((res, rej) => {
      const sc = document.createElement('script'); sc.src = 'vendor/supabase.js'; sc.onload = res; sc.onerror = rej; document.head.append(sc);
    });
    return makeCloud(window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY));
  } catch { return null; }
}

// أي تعديل: نطبقه فوراً على الشاشة، ونبعته للتخزين، ولو فشل نرجّع آخر نسخة محفوظة
async function sync(change) {
  renderBoard(); renderTeam();
  try { await change(); } catch { toast('مقدرناش نحفظ. اتأكد من النت'); await refresh(); }
}
async function refresh() {
  try {
    [tasks, profile, messages] = await Promise.all([backend.listTasks(), backend.getProfile(), backend.listMessages ? backend.listMessages() : []]);
  } catch { toast('مقدرناش نجيب البيانات. اتأكد من النت'); }
  if (backend.social) await refreshSocial();
  renderTeam(); renderBoard(); renderProfile(); renderChat(); renderLibrary(); renderPages();
}
// بيانات الصفحات والمكتبة (لو جداولها لسه مش متعملة، بنعرض فاضي من غير ما نوقف التطبيق)
async function refreshSocial() {
  const [lib] = await Promise.allSettled([backend.listLibrary(), pages.load()]);
  library = lib.status === 'fulfilled' ? lib.value : [];
}
function renderPages() {
  $('[data-tab="pages"]').hidden = !backend.social;
  if (backend.social) pages.render();
}

/* ---------- الشات ---------- */
const SUGGESTIONS = ['هات ١٠ أفكار محتوى للأسبوع ده', 'اعمل خطة محتوى للشهر', 'صمم بوست كاروسيل عن خدماتنا', 'اكتب ٥ كابشنز لإنستجرام'];
const fileCache = new Map();
function fileHtml(f) {
  const key = `${f.bucket || 'outputs'}/${f.path}`;
  const id = 'f' + btoa(unescape(encodeURIComponent(key))).replace(/[^a-z0-9]/gi, '') + Math.random().toString(36).slice(2, 6);
  const type = String(f.type || '');
  queueMicrotask(async () => {
    try {
      if (!fileCache.has(key)) fileCache.set(key, await backend.fileUrl(f.path, f.bucket || 'outputs'));
      const el = document.getElementById(id); if (!el) return;
      const url = fileCache.get(key);
      el.innerHTML = type.startsWith('image/') ? `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${esc(f.name)}" loading="lazy"></a>`
        : type.startsWith('video/') ? `<video src="${url}" controls playsinline preload="metadata"></video>`
        : `<a href="${url}" target="_blank" rel="noopener">📎 ${esc(f.name)}</a>`;
    } catch {}
  });
  return `<div id="${id}">⏳ ${esc(f.name)}</div>`;
}
function renderChat() {
  const cloud = backend.mode === 'cloud';
  $('#chatOff').hidden = cloud; $('#chatOn').hidden = !cloud;
  if (!cloud) return;
  const list = $('#chatList');
  const atBottom = innerHeight + scrollY >= document.body.scrollHeight - 80;
  const working = messages.some(m => m.role === 'user' && (m.status === 'new' || m.status === 'working'));
  list.innerHTML = messages.length ? messages.map(m => `<div class="msg ${m.role}">${esc(m.content)}${
      m.files.length ? `<div class="files">${m.files.map(fileHtml).join('')}</div>` : ''}${
      m.postId ? `<button type="button" class="btn small" data-opencard="${esc(m.postId)}">افتح الكارت</button>` : ''}${
      m.role === 'user' ? `<span class="meta">${{ new: 'مستني الفريق…', working: 'الفريق شغّال…', done: '✓', error: '⚠️' }[m.status] || ''}</span>` : ''}</div>`).join('')
      + (working ? '<div class="typing">الفريق بيشتغل على طلبك… هتلاقي الردود هنا أول بأول</div>' : '')
    : `<div class="chat-empty">اكتب طلبك والفريق هيقسّمه ويشتغل عليه، حتى لو إنت برة.<div class="chips">${
        SUGGESTIONS.map(t => `<button type="button" class="chip" data-suggest="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
  if (atBottom || renderChat.first !== false) { renderChat.first = false; scrollTo(0, document.body.scrollHeight); }
}
async function sendChat(text) {
  const t = String(text).trim(); if (!t && !pending.length) return;
  const send = $('#chatSend');
  send.disabled = true;
  let files = [];
  if (pending.length) {
    send.textContent = 'جاري الرفع…';
    try {
      // نرفع كل الملفات الأول، وبعدها بس نضيف اللي عليهم ⭐ للمكتبة
      for (const p of pending) files.push(await backend.uploadFile(p.file, 'chat'));
      for (const [i, p] of pending.entries()) if (p.star) await backend.addLibrary({ path: files[i].path, label: p.file.name, type: files[i].type });
    } catch (e) { toast(e.message || 'الرفع فشل، اتأكد من النت'); send.disabled = false; send.textContent = 'إرسال'; return; }
    send.textContent = 'إرسال';
    pending.forEach(p => p.url && URL.revokeObjectURL(p.url)); pending = []; renderChips();
  }
  $('#chatInput').value = '';
  messages = [...messages, { id: 'tmp', role: 'user', content: t || '📎 ملفات مرفقة', status: 'new', files }]; renderChat();
  scrollTo(0, document.body.scrollHeight);
  try { await backend.sendMessage(t, files); await refresh(); }
  catch { toast('الرسالة ما اتبعتتش. اتأكد من النت'); $('#chatInput').value = t; messages = messages.filter(m => m.id !== 'tmp'); renderChat(); }
  finally { send.disabled = false; }
}
function renderChips() {
  $('#chatChips').innerHTML = pending.map((p, i) => `<div class="file-chip">${p.url ? `<img src="${p.url}" alt="">` : '📄'}<span>${esc(p.file.name)}</span>
    <button type="button" data-star="${i}" class="${p.star ? 'on' : ''}" title="احفظه في مكتبة البراند كمان">${p.star ? '⭐' : '☆'} مكتبة</button>
    <button type="button" data-unchip="${i}" aria-label="شيل">✕</button></div>`).join('');
}
$('#chatAttach').addEventListener('click', () => $('#chatFiles').click());
$('#chatFiles').addEventListener('change', ev => {
  for (const file of ev.target.files) {
    if (file.size > MAX_FILE) { toast('الملف أكبر من 50 ميجا'); continue; }
    if (!fileAllowed(file)) { toast(BAD_TYPE); continue; }
    pending.push({ file, star: false, url: file.type.startsWith('image/') ? URL.createObjectURL(file) : '' });
  }
  ev.target.value = ''; renderChips();
});
$('#chatChips').addEventListener('click', ev => {
  const st = ev.target.closest('[data-star]'); if (st) { const p = pending[st.dataset.star]; p.star = !p.star; return renderChips(); }
  const un = ev.target.closest('[data-unchip]'); if (un) { const [p] = pending.splice(un.dataset.unchip, 1); if (p.url) URL.revokeObjectURL(p.url); renderChips(); }
});

/* ---------- مكتبة البراند ---------- */
function renderLibrary() {
  $('#library').hidden = !backend.social;
  if (!backend.social) return;
  $('#libGrid').innerHTML = library.length ? library.map(l => `<div class="lib-item">${String(l.type).startsWith('image/') ? fileHtml({ ...l, name: l.label, bucket: 'uploads' }) : '<div class="lib-doc">📄</div>'}
      <div class="lib-label">${esc(l.label || l.path.split('/').pop())}</div>
      <button type="button" class="btn small ghost" data-libdel="${esc(l.path)}" aria-label="امسح">🗑</button></div>`).join('')
    : '<div class="empty">لسه مفيش ملفات. ضيف التمبلت بتاعك هنا.</div>';
}
$('#libFile').addEventListener('change', async ev => {
  const file = ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  if (file.size > MAX_FILE) return toast('الملف أكبر من 50 ميجا');
  if (!fileAllowed(file)) return toast(BAD_TYPE);
  const label = prompt('اسم قصير للملف ده (مثلاً: تمبلت بوست، لوجو)', file.name.replace(/\.[^.]+$/, ''));
  if (label === null) return;
  try {
    const up = await backend.uploadFile(file, 'library');
    await backend.addLibrary({ path: up.path, label: label.trim() || file.name, type: up.type });
    toast('اتضاف للمكتبة ✓'); await refresh();
  } catch (e) { toast(e.message || 'الرفع فشل، اتأكد من النت'); }
});
$('#libGrid').addEventListener('click', async ev => {
  const d = ev.target.closest('[data-libdel]'); if (!d) return;
  try { await backend.removeLibrary(d.dataset.libdel); library = library.filter(l => l.path !== d.dataset.libdel); renderLibrary(); }
  catch { toast('مقدرناش نمسح. اتأكد من النت'); }
});
$('#chatForm').addEventListener('submit', ev => { ev.preventDefault(); sendChat($('#chatInput').value); });
$('#chatInput').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && matchMedia('(min-width: 700px)').matches) { ev.preventDefault(); sendChat(ev.target.value); } });
$('#chatInput').addEventListener('input', ev => { ev.target.style.height = 'auto'; ev.target.style.height = Math.min(ev.target.scrollHeight, 140) + 'px'; });

function toast(msg, ms = 1600) {
  const t = toast.el ||= $('#toast'); t.textContent = msg; t.hidden = false;
  // لو في شيت مفتوح، التوست يظهر فوقه مش وراه (ويرجع للصفحة لما الشيت يتقفل)
  const host = document.querySelector('dialog[open]') || document.body;
  if (t.parentElement !== host) host.append(t);
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; document.body.append(t); }, ms);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  toast('اتنسخ ✓ الزقه في Claude');
}

/* ---------- الفريق ---------- */
function renderTeam() {
  const counts = id => tasks.filter(t => t.employeeId === id && t.status !== 'done').length;
  $('#tab-team').innerHTML = DEPARTMENTS.map(d => {
    const emps = EMPLOYEES.filter(e => e.dept === d.id);
    return `<div class="dept">
      <div class="dept-head"><h2>${d.icon} ${d.name}</h2><span class="count">${emps.length}</span><span class="muted">${d.desc}</span></div>
      <div class="grid">${emps.map(e => {
        const n = counts(e.id);
        return `<button class="card emp" data-emp="${e.id}">
          <span class="num">${e.num}</span>
          <div class="face">${FACES[e.id]}</div>
          <div class="name">${e.name}</div>
          <div class="tool">${e.tool}</div>
          <div class="badge">${n ? `${n} مهمة مفتوحة` : 'متاح'}</div>
        </button>`;
      }).join('')}</div></div>`;
  }).join('');
}

function openEmployee(id) {
  const e = empById(id); if (!e) return;
  const sheet = $('#sheet');
  sheet.innerHTML = `
    <div class="sheet-head"><div class="face">${FACES[e.id]}</div>
      <div><b>${e.name}</b><div class="muted" style="margin:0;direction:ltr;text-align:right">${e.tool}</div></div>
      <button class="x" aria-label="إغلاق">×</button></div>
    <div class="sheet-body">
      <p>${esc(e.desc)}</p>
      <a class="link" href="${e.repo}" target="_blank" rel="noopener">صفحة الأداة على GitHub ↗</a>
      <h3>أوامر جاهزة</h3>
      ${e.prompts.map((p, i) => `<div class="prompt"><h4>${esc(p.title)}</h4><p>${esc(fillPrompt(p.text, profile))}</p>
        <div class="row"><button class="btn small" data-copy="${i}">انسخ الأمر</button>
        <button class="btn small ghost" data-task="${i}">أضفه كمهمة</button></div></div>`).join('')}
    </div>`;
  sheet.querySelector('.x').onclick = () => sheet.close();
  sheet.querySelectorAll('[data-copy]').forEach(b => (b.onclick = () => copy(fillPrompt(e.prompts[b.dataset.copy].text, profile))));
  sheet.querySelectorAll('[data-task]').forEach(b => (b.onclick = () => {
    addTask(e.prompts[b.dataset.task].title, e.id); toast('اتضافت للمهام ✓');
  }));
  sheet.showModal();
}

/* ---------- المهام ---------- */
function addTask(title, empId) {
  const t = createTask(title, empId); if (!t) return false;
  tasks = [t, ...tasks]; sync(() => backend.addTask(t)); return true;
}

function renderBoard() {
  $('#board').innerHTML = STATUSES.map((s, si) => {
    const list = tasks.filter(t => t.status === s);
    return `<div class="col ${s}"><h3>${STATUS_NAMES[s]} <small>${list.length}</small></h3>
      ${list.length ? list.map(t => {
        const e = empById(t.employeeId);
        return `<div class="task"><div class="t">${esc(t.title)}</div>
          <div class="who">${e ? `${FACES[e.id]} ${e.name}` : 'بدون موظف'}</div>
          ${t.result ? `<details><summary>النتيجة${t.files?.length ? ` و${t.files.length} ملف` : ''}</summary><pre>${esc(t.result)}</pre>${
            t.files?.length ? `<div class="msg" style="padding:0;max-width:100%"><div class="files">${t.files.map(fileHtml).join('')}</div></div>` : ''}</details>` : ''}
          <div class="row">
            ${si > 0 ? `<button class="btn small ghost" data-move="${t.id}" data-to="${STATUSES[si - 1]}">→ ${STATUS_NAMES[STATUSES[si - 1]]}</button>` : ''}
            ${si < 2 ? `<button class="btn small" data-move="${t.id}" data-to="${STATUSES[si + 1]}">${STATUS_NAMES[STATUSES[si + 1]]} ←</button>` : ''}
            <button class="btn small ghost" data-del="${t.id}" aria-label="مسح">🗑</button>
          </div></div>`;
      }).join('') : '<div class="empty">مفيش مهام هنا</div>'}</div>`;
  }).join('');
}

/* ---------- البراند ---------- */
function renderProfile() {
  const f = $('#profileForm');
  ['brand', 'niche', 'audience', 'platform'].forEach(k => (f.elements[k].value = profile[k] || ''));
  $('#brandLine').textContent = profile.brand ? `فريق ${profile.brand} للسوشيال ميديا` : 'فريق الذكاء الاصطناعي للسوشيال ميديا';
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', ev => {
  const sug = ev.target.closest('[data-suggest]'); if (sug) return sendChat(sug.dataset.suggest);
  const emp = ev.target.closest('[data-emp]'); if (emp) return openEmployee(emp.dataset.emp);
  const mv = ev.target.closest('[data-move]');
  if (mv) { const { move: id, to } = mv.dataset; tasks = moveTask(tasks, id, to); return sync(() => backend.setStatus(id, to)); }
  const del = ev.target.closest('[data-del]');
  if (del) { const id = del.dataset.del; tasks = deleteTask(tasks, id); return sync(() => backend.removeTask(id)); }
  const card = ev.target.closest('[data-opencard]');
  if (card) { switchTab('pages'); const el = document.getElementById(`card-${card.dataset.opencard}`); if (el) el.scrollIntoView({ block: 'start' }); else toast('الكارت ده اتعامل معاه خلاص'); return; }
  const tab = ev.target.closest('[data-tab]');
  if (tab) switchTab(tab.dataset.tab);
});
function switchTab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === `tab-${name}`));
  scrollTo(0, 0);
}
// راجعين من فيسبوك/تيك توك بعد الربط
function handleHash() {
  if (!location.hash.startsWith('#pages')) return;
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  if (backend.social) switchTab('pages');
  if (q.get('connected')) toast('اتربطت ✓');
  else if (q.get('error')) toast(q.get('error'), 5000);
  history.replaceState(null, '', location.pathname + location.search);
}
$('#sheet').addEventListener('click', ev => { if (ev.target.id === 'sheet') ev.target.close(); });

$('#taskEmp').innerHTML = EMPLOYEES.map(e => `<option value="${e.id}">${FACES[e.id]} ${e.name}</option>`).join('');
$('#taskForm').addEventListener('submit', ev => {
  ev.preventDefault();
  if (addTask($('#taskTitle').value, $('#taskEmp').value)) $('#taskTitle').value = '';
  else $('#taskTitle').focus();
});
$('#profileForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target; profile = Object.fromEntries(['brand', 'niche', 'audience', 'platform'].map(k => [k, f.elements[k].value.trim()]));
  renderProfile();
  try { await backend.saveProfile(profile); const m = $('#savedMsg'); m.hidden = false; setTimeout(() => (m.hidden = true), 1500); }
  catch { toast('مقدرناش نحفظ. اتأكد من النت'); }
});

/* ---------- الدخول ---------- */
const lockErr = m => { const e = $('#lockErr'); e.textContent = m; e.hidden = false; };
const firstRun = () => backend.mode === 'local' && backend.needsSetup();

function showLock() {
  const first = firstRun(), cloud = backend.mode === 'cloud';
  document.body.classList.add('locked');
  $('#lockTitle').textContent = first ? 'إنشاء حساب للتطبيق' : 'تسجيل الدخول';
  $('#lockHint').textContent = cloud
    ? 'ادخل بالإيميل والباسورد بتوعك. الحساب واحد على كل الأجهزة.'
    : first ? 'أول مرة على الجهاز ده: اختار اسم مستخدم وباسورد (٦ حروف أو أكتر). هتحتاجهم كل ما تفتح التطبيق.'
            : 'ادخل باسم المستخدم والباسورد بتوعك.';
  $('#lockUserLabel').firstChild.textContent = cloud ? 'الإيميل ' : 'اسم المستخدم ';
  $('#lockUser').type = cloud ? 'email' : 'text';
  $('#lockPass2Row').hidden = !first;
  $('#lockPass').autocomplete = first ? 'new-password' : 'current-password';
  $('#lockBtn').textContent = first ? 'إنشاء الحساب' : 'دخول';
  $('#forgotBtn').hidden = first || cloud;
  $('#lockErr').hidden = true;
  $('#lockPass').value = ''; $('#lockPass2').value = '';
}
async function unlock() {
  document.body.classList.remove('locked');
  $('#whoami').textContent = await backend.whoami();
  $('#syncNote').textContent = backend.mode === 'cloud'
    ? 'متزامن أونلاين: المهام وبيانات البراند واحدة على كل الأجهزة ولكل الفريق.'
    : 'محفوظ على الجهاز ده بس.';
  await refresh();
  handleHash();
}

window.__appReady = true;
$('#lockForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const u = $('#lockUser').value, p = $('#lockPass').value;
  $('#lockBtn').disabled = true;
  try {
    if (firstRun()) {
      if (!u.trim()) return lockErr('اكتب اسم مستخدم.');
      if (p.length < 6) return lockErr('الباسورد لازم يكون ٦ حروف أو أكتر.');
      if (p !== $('#lockPass2').value) return lockErr('الباسوردين مش زي بعض.');
      await backend.createAccount(u, p);
    } else if (!(await backend.login(u, p))) {
      return lockErr(backend.mode === 'cloud' ? 'الإيميل أو الباسورد غلط، أو مفيش نت.' : 'اسم المستخدم أو الباسورد غلط.');
    }
    await unlock();
  } catch {
    lockErr('حصلت مشكلة في الدخول. اتأكد من النت وجرّب تاني.');
  } finally { $('#lockBtn').disabled = false; }
});
$('#forgotBtn').addEventListener('click', () => {
  const box = $('#lockErr');
  if (box.dataset.confirm !== '1') {
    box.dataset.confirm = '1';
    return lockErr('مفيش طريقة نرجّع بيها الباسورد. لو دوست "نسيت الباسورد؟" تاني، هيتمسح الحساب وكل المهام وبيانات البراند من الجهاز ده، وتعمل حساب جديد.');
  }
  box.dataset.confirm = ''; backend.reset(); showLock();
});
$('#logoutBtn').addEventListener('click', async () => { await backend.logout(); tasks = []; profile = {}; messages = []; library = []; pending = []; renderChips(); showLock(); });

const pages = makePages({ $, getBackend: () => backend, esc, toast, fileHtml, cfg: CFG, sheet: $('#sheet') });

(async () => {
  renderTeam(); renderBoard(); renderProfile(); renderChat(); renderLibrary(); renderPages();
  const b = await pickBackend();
  if (!b) { showLock(); return lockErr('مقدرناش نوصل لقاعدة البيانات. اتأكد من النت وافتح التطبيق تاني.'); }
  backend = b;
  backend.subscribe(() => { clearTimeout(refresh.h); refresh.h = setTimeout(refresh, 300); });
  if (await backend.restore()) await unlock(); else showLock();
})();

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
