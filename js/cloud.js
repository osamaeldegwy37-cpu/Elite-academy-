// تخزين أونلاين على Supabase: الحساب والمهام وبيانات البراند متزامنين على كل الأجهزة
const toRow = t => ({ id: t.id, title: t.title, employee_id: t.employeeId, status: t.status, created_at: t.createdAt });
const fromRow = r => ({ id: r.id, title: r.title, employeeId: r.employee_id, status: r.status, createdAt: Number(r.created_at),
  result: r.result || '', files: Array.isArray(r.files) ? r.files : [] });
const msgRow = r => ({ id: r.id, role: r.role, content: r.content, status: r.status, files: Array.isArray(r.files) ? r.files : [], createdAt: r.created_at });
const ok = ({ error }) => { if (error) throw error; };

export const displayName = email => String(email || '').split('@')[0];

export function makeCloud(client) {
  return {
    mode: 'cloud',
    async restore() { const { data } = await client.auth.getSession(); return !!data?.session; },
    async login(email, pass) {
      const e = String(email ?? '').trim().toLowerCase();
      if (!e || !pass) return false;
      const { error } = await client.auth.signInWithPassword({ email: e, password: pass });
      return !error;
    },
    async logout() { await client.auth.signOut(); },
    async whoami() { const { data } = await client.auth.getUser(); return displayName(data?.user?.email); },
    async listTasks() {
      const { data, error } = await client.from('tasks').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []).map(fromRow);
    },
    async addTask(t) { ok(await client.from('tasks').insert(toRow(t))); },
    async setStatus(id, status) { ok(await client.from('tasks').update({ status }).eq('id', id)); },
    async removeTask(id) { ok(await client.from('tasks').delete().eq('id', id)); },
    async getProfile() {
      const { data, error } = await client.from('profile').select('brand,niche,audience,platform').eq('id', 1).maybeSingle();
      if (error) throw error;
      return data || {};
    },
    async saveProfile(p) { ok(await client.from('profile').upsert({ id: 1, ...p, updated_at: new Date().toISOString() })); },
    async listMessages() {
      const { data, error } = await client.from('messages').select('*').order('created_at', { ascending: false }).limit(150);
      if (error) throw error;
      return (data || []).reverse().map(msgRow);
    },
    async sendMessage(text) {
      const content = String(text ?? '').trim();
      if (!content) return false;
      ok(await client.from('messages').insert({ role: 'user', content }));
      return true;
    },
    async clearChat() { ok(await client.from('messages').delete().neq('status', 'working')); },
    async fileUrl(path) {
      const { data, error } = await client.storage.from('outputs').createSignedUrl(path, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
    subscribe(onChange) {
      return client.channel('company')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profile' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, onChange)
        .subscribe();
    },
  };
}
