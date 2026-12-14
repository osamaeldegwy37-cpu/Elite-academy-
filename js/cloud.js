// تخزين أونلاين على Supabase: الحساب والمهام وبيانات البراند متزامنين على كل الأجهزة
const toRow = t => ({ id: t.id, title: t.title, employee_id: t.employeeId, status: t.status, created_at: t.createdAt });
const fromRow = r => ({ id: r.id, title: r.title, employeeId: r.employee_id, status: r.status, createdAt: Number(r.created_at),
  result: r.result || '', files: Array.isArray(r.files) ? r.files : [] });
const msgRow = r => ({ id: r.id, role: r.role, content: r.content, status: r.status, files: Array.isArray(r.files) ? r.files : [], postId: r.post_id || null, createdAt: r.created_at });
export const MAX_FILE = 52428800;
// الأنواع المسموحة: صور، فيديو، PDF، ZIP، وملفات التصميم والخطوط
const OK_EXT = /\.(png|jpe?g|gif|webp|heic|svg|mp4|mov|webm|m4v|pdf|zip|psd|ai|fig|ttf|otf|woff2?)$/i;
const OK_TYPE = /^(image\/|video\/)|^application\/(pdf|zip|x-zip-compressed)$/;
export const BAD_TYPE = 'نوع الملف ده مش مدعوم (صور، فيديو، PDF، ZIP، أو ملفات تصميم وخطوط بس)';
export const fileAllowed = f => OK_EXT.test(String(f?.name || '')) || OK_TYPE.test(String(f?.type || ''));
const safeName = n => String(n).replace(/[^\w.\-]+/g, '_').slice(-120);
const rows = async q => { const { data, error } = await q; if (error) throw error; return data || []; };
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
    async logout() { await client.removeAllChannels?.(); await client.auth.signOut(); },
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
    async sendMessage(text, files = []) {
      let content = String(text ?? '').trim();
      if (!content && !files.length) return false;
      if (!content) content = '📎 ملفات مرفقة';
      ok(await client.from('messages').insert(files.length ? { role: 'user', content, files } : { role: 'user', content }));
      return true;
    },
    social: true,
    async uploadFile(file, folder) {
      if (file.size > MAX_FILE) throw new Error('الملف أكبر من 50 ميجا');
      if (!fileAllowed(file)) throw new Error(BAD_TYPE);
      const path = `${folder}/${crypto.randomUUID()}/${safeName(file.name)}`;
      const type = file.type || 'application/octet-stream';
      const { error } = await client.storage.from('uploads').upload(path, file, { contentType: type });
      if (error) throw new Error('الرفع فشل، اتأكد من النت');
      return { path, name: file.name, type, bucket: 'uploads' };
    },
    listLibrary: () => rows(client.from('library_files').select('*').order('created_at', { ascending: false })),
    async addLibrary(f) { ok(await client.from('library_files').insert({ path: f.path, label: f.label || '', type: f.type })); },
    async removeLibrary(path) { ok(await client.from('library_files').delete().eq('path', path)); await client.storage.from('uploads').remove([path]); },
    listAccounts: () => rows(client.from('social_accounts').select('*').order('connected_at')),
    async saveRules(id, rules, rulesFrom = null) { ok(await client.from('social_accounts').update({ rules, rules_from: rulesFrom }).eq('id', id)); },
    async disconnect(id) { ok(await client.from('social_accounts').delete().eq('id', id)); },
    async startConnect(platform) {
      const { data, error } = await client.from('social_connect').insert({ platform }).select('id').single();
      if (error) throw error;
      return data.id;
    },
    listPosts: () => rows(client.from('posts').select('*, post_targets(*)').order('created_at', { ascending: false }).limit(50)),
    async approvePost(id, scheduledAt = null) { ok(await client.from('posts').update({ status: scheduledAt ? 'scheduled' : 'approved', scheduled_at: scheduledAt, explicit: true }).eq('id', id)); },
    async rejectPost(id) { ok(await client.from('posts').update({ status: 'rejected' }).eq('id', id)); },
    async editCaption(targetId, caption) { ok(await client.from('post_targets').update({ caption: String(caption).trim() }).eq('id', targetId)); },
    listReplies: () => rows(client.from('comment_replies').select('*').in('status', ['proposed', 'escalated']).order('created_at', { ascending: false }).limit(50)),
    async approveReply(id, text) { ok(await client.from('comment_replies').update({ status: 'approved', reply_text: String(text).trim() }).eq('id', id)); },
    async skipReply(id) { ok(await client.from('comment_replies').update({ status: 'skipped' }).eq('id', id)); },
    listActivity: () => rows(client.from('activity').select('*').order('created_at', { ascending: false }).limit(50)),
    async getSettings() { const { data, error } = await client.from('settings').select('*').eq('id', 1).maybeSingle(); if (error) throw error; return data || { team_enabled: true }; },
    async setTeamEnabled(on) { ok(await client.from('settings').update({ team_enabled: !!on }).eq('id', 1)); },
    async clearChat() { ok(await client.from('messages').delete().neq('status', 'working')); },
    async fileUrl(path, bucket = 'outputs') {
      const { data, error } = await client.storage.from(bucket).createSignedUrl(path, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
    subscribe(onChange) {
      const ch = client.channel('company')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profile' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, onChange)
        .subscribe();
      ['posts', 'post_targets', 'comment_replies', 'activity', 'social_accounts', 'settings', 'library_files']
        .reduce((ch, table) => ch.on('postgres_changes', { event: '*', schema: 'public', table }, onChange), client.channel('social')).subscribe();
      return ch;
    },
  };
}
