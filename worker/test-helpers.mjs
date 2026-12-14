// قاعدة بيانات وهمية في الذاكرة بنفس شكل استدعاءات supabase-js (للاختبارات بس)
export function fakeDb(seed = {}) {
  const db = { messages: [], tasks: [], profile: [{ id: 1, brand: 'Elite' }], uploads: [], files: {}, ...seed };
  const from = table => {
    db[table] = db[table] || [];
    const st = { op: 'select', f: [] };
    const match = r => st.f.every(fn => fn(r));
    const run = () => {
      const rows = db[table];
      let out;
      if (st.op === 'select') {
        out = rows.filter(match);
        if (st.order) { const [c, asc] = st.order; out = [...out].sort((a, b) => ((a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1))); }
        if (st.limit) out = out.slice(0, st.limit);
      } else if (st.op === 'insert' || st.op === 'upsert') {
        out = (Array.isArray(st.v) ? st.v : [st.v]).map(v => {
          const key = st.onConflict ? st.onConflict.split(',') : ['id'];
          const old = st.op === 'upsert' && rows.find(r => key.every(k => r[k] !== undefined && r[k] === v[k]));
          if (old) return Object.assign(old, v);
          const row = { id: v.id ?? `${table}-${rows.length + 1}`, ...v }; rows.push(row); return row;
        });
      } else if (st.op === 'update') { out = rows.filter(match); out.forEach(r => Object.assign(r, st.v)); }
      else if (st.op === 'delete') { out = rows.filter(match); db[table] = rows.filter(r => !match(r)); }
      if (st.single) return { data: out[0] ?? null, error: null };
      return { data: st.op === 'select' || st.ret ? out : null, error: null };
    };
    const a = {
      select() { if (st.op === 'select') st.op = 'select'; else st.ret = true; return a; },
      insert(v) { st.op = 'insert'; st.v = v; return a; }, upsert(v, o = {}) { st.op = 'upsert'; st.v = v; st.onConflict = o.onConflict; return a; },
      update(v) { st.op = 'update'; st.v = v; return a; }, delete() { st.op = 'delete'; return a; },
      eq(c, v) { st.f.push(r => r[c] === v); return a; }, neq(c, v) { st.f.push(r => r[c] !== v); return a; },
      in(c, vs) { st.f.push(r => vs.includes(r[c])); return a; }, is(c, v) { st.f.push(r => (r[c] ?? null) === v); return a; },
      lte(c, v) { st.f.push(r => r[c] != null && r[c] <= v); return a; }, gte(c, v) { st.f.push(r => r[c] != null && r[c] >= v); return a; },
      lt(c, v) { st.f.push(r => r[c] != null && r[c] < v); return a; },
      order(c, o = {}) { st.order = [c, o.ascending !== false]; return a; }, limit(n) { st.limit = n; return a; },
      maybeSingle() { st.single = true; return Promise.resolve(run()); }, single() { st.single = true; return Promise.resolve(run()); },
      then(r, j) { return Promise.resolve(run()).then(r, j); },
    };
    return a;
  };
  const storage = { from: bucket => ({
    upload: async (path, buf, o = {}) => { db.uploads.push({ bucket, path, size: buf.length, type: o.contentType }); db.files[`${bucket}/${path}`] = Buffer.from(buf); return { error: null }; },
    createSignedUrl: async (path, secs) => ({ data: { signedUrl: `https://signed/${bucket}/${path}?e=${secs}` }, error: null }),
    download: async path => { const b = db.files[`${bucket}/${path}`]; return b ? { data: new Blob([b]), error: null } : { data: null, error: { message: 'not found' } }; },
  }) };
  return { db, from, storage };
}
