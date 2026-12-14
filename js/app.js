import { DEPARTMENTS, EMPLOYEES } from './data.js';
import { STATUSES, createTask, moveTask, deleteTask, loadTasks, saveTasks } from './board.js';
import { fillPrompt, loadProfile, saveProfile } from './prompts.js';

const store = (() => { try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return localStorage; } catch { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; } })();
const $ = s => document.querySelector(s);
const FACES = { designer: '🎨', editor: '🎬', artist3d: '🧊', researcher: '🔎', pm: '🗂️', reviewer: '📝', accountant: '🧮', hands: '🖐️', supervisor: '🛰️', remote: '📱' };
const STATUS_NAMES = { todo: 'مطلوب', doing: 'شغّال', done: 'خلص' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const empById = id => EMPLOYEES.find(e => e.id === id);

let tasks = loadTasks(store);
let profile = loadProfile(store);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 1600);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  toast('اتنسخ ✓ الزقيه في Gemini');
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
  tasks = [t, ...tasks]; persist(); return true;
}
function persist() { saveTasks(store, tasks); renderBoard(); renderTeam(); }

function renderBoard() {
  $('#board').innerHTML = STATUSES.map((s, si) => {
    const list = tasks.filter(t => t.status === s);
    return `<div class="col ${s}"><h3>${STATUS_NAMES[s]} <small>${list.length}</small></h3>
      ${list.length ? list.map(t => {
        const e = empById(t.employeeId);
        return `<div class="task"><div class="t">${esc(t.title)}</div>
          <div class="who">${e ? `${FACES[e.id]} ${e.name}` : 'بدون موظف'}</div>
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
  const emp = ev.target.closest('[data-emp]'); if (emp) return openEmployee(emp.dataset.emp);
  const mv = ev.target.closest('[data-move]'); if (mv) { tasks = moveTask(tasks, mv.dataset.move, mv.dataset.to); return persist(); }
  const del = ev.target.closest('[data-del]'); if (del) { tasks = deleteTask(tasks, del.dataset.del); return persist(); }
  const tab = ev.target.closest('[data-tab]');
  if (tab) {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b === tab));
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === `tab-${tab.dataset.tab}`));
    scrollTo(0, 0);
  }
});
$('#sheet').addEventListener('click', ev => { if (ev.target.id === 'sheet') ev.target.close(); });

$('#taskEmp').innerHTML = EMPLOYEES.map(e => `<option value="${e.id}">${FACES[e.id]} ${e.name}</option>`).join('');
$('#taskForm').addEventListener('submit', ev => {
  ev.preventDefault();
  if (addTask($('#taskTitle').value, $('#taskEmp').value)) $('#taskTitle').value = '';
  else $('#taskTitle').focus();
});
$('#profileForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const f = ev.target; profile = Object.fromEntries(['brand', 'niche', 'audience', 'platform'].map(k => [k, f.elements[k].value.trim()]));
  saveProfile(store, profile); renderProfile();
  const m = $('#savedMsg'); m.hidden = false; setTimeout(() => (m.hidden = true), 1500);
});

renderTeam(); renderBoard(); renderProfile();

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
