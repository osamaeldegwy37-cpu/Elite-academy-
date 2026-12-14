// تخزين على الجهاز بس (لما قاعدة البيانات مش متظبطة)
import { createTask, moveTask, deleteTask, loadTasks, saveTasks } from './board.js';
import { loadProfile, saveProfile } from './prompts.js';
import { hasAccount, createAccount, verifyLogin, isLoggedIn, setLoggedIn, logout, resetAll, accountName } from './auth.js';

export function makeLocal(store) {
  return {
    mode: 'local',
    needsSetup: () => !hasAccount(store),
    async createAccount(u, p) { const ok = await createAccount(store, u, p); if (ok) setLoggedIn(store); return ok; },
    async restore() { return hasAccount(store) && isLoggedIn(store); },
    async login(u, p) { const ok = await verifyLogin(store, u, p); if (ok) setLoggedIn(store); return ok; },
    async logout() { logout(store); },
    async whoami() { return accountName(store); },
    reset() { resetAll(store); },
    async listTasks() { return loadTasks(store); },
    async addTask(t) { saveTasks(store, [t, ...loadTasks(store)]); },
    async setStatus(id, s) { saveTasks(store, moveTask(loadTasks(store), id, s)); },
    async removeTask(id) { saveTasks(store, deleteTask(loadTasks(store), id)); },
    async getProfile() { return loadProfile(store); },
    async saveProfile(p) { saveProfile(store, p); },
    subscribe() {},
    social: false,
  };
}
export { createTask };
