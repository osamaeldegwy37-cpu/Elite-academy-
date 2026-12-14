// منطق لوحة المهام: دوال صافية + حفظ في localStorage
export const STATUSES = ['todo', 'doing', 'done'];
const KEY = 'ai-company:tasks';

export function createTask(title, employeeId, now = Date.now()) {
  const clean = String(title ?? '').trim();
  if (!clean) return null;
  const id = now.toString(36) + Math.random().toString(36).slice(2, 7);
  return { id, title: clean, employeeId, status: 'todo', createdAt: now };
}

export function moveTask(tasks, id, status) {
  if (!STATUSES.includes(status)) return tasks;
  return tasks.map(t => (t.id === id ? { ...t, status } : t));
}

export function deleteTask(tasks, id) {
  return tasks.filter(t => t.id !== id);
}

export function loadTasks(storage) {
  try {
    const data = JSON.parse(storage?.getItem(KEY) ?? '[]');
    return Array.isArray(data) ? data.filter(t => t && t.id && t.title) : [];
  } catch {
    return [];
  }
}

export function saveTasks(storage, tasks) {
  storage.setItem(KEY, JSON.stringify(tasks));
}
