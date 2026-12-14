import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTikTok, TikTokError } from './tiktok.mjs';

function fakeFetch(handler) {
  const calls = [];
  const fetch = async (url, init = {}) => { const c = { url, method: init.method || 'GET', headers: init.headers || {}, body: init.body }; calls.push(c); const o = await handler(c); return { ok: o.status ? o.status < 300 : true, status: o.status || 200, json: async () => o.json || {} }; };
  return { fetch, calls };
}
const now = new Date('2026-12-14T10:00:00Z');
const row = left => ({ access_token: 'A', refresh_token: 'R', expires_at: new Date(now.getTime() + left).toISOString() });

test('refresh when 5 min left', async () => {
  const { fetch, calls } = fakeFetch(() => ({ json: { access_token: 'A2', refresh_token: 'R2', expires_in: 86400 } }));
  const t = await makeTikTok({ fetch, clientKey: 'k', clientSecret: 's' }).ensureToken(row(5 * 60000), now);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /oauth\/token/);
  const b = new URLSearchParams(calls[0].body);
  assert.equal(b.get('grant_type'), 'refresh_token'); assert.equal(b.get('refresh_token'), 'R'); assert.equal(b.get('client_key'), 'k');
  assert.deepEqual(t, { access_token: 'A2', refresh_token: 'R2', expires_at: '2026-12-15T10:00:00.000Z', changed: true });
});

test('no refresh when 2 h left', async () => {
  const { fetch, calls } = fakeFetch(() => ({}));
  const t = await makeTikTok({ fetch, clientKey: 'k', clientSecret: 's' }).ensureToken(row(7200000), now);
  assert.equal(calls.length, 0); assert.equal(t.changed, false); assert.equal(t.access_token, 'A');
});

test('upload sends init then single PUT with correct Content-Range', async () => {
  const { fetch, calls } = fakeFetch(c => (c.method === 'POST' ? { json: { data: { publish_id: 'pub1', upload_url: 'https://up/x' }, error: { code: 'ok' } } } : { status: 201 }));
  const r = await makeTikTok({ fetch, clientKey: 'k', clientSecret: 's' }).uploadDraft({ token: 'A', videoBuffer: Buffer.alloc(1000) });
  assert.deepEqual(r, { publish_id: 'pub1' });
  assert.match(calls[0].url, /post\/publish\/inbox\/video\/init/);
  assert.equal(calls[0].headers.Authorization, 'Bearer A');
  assert.deepEqual(JSON.parse(calls[0].body).source_info, { source: 'FILE_UPLOAD', video_size: 1000, chunk_size: 1000, total_chunk_count: 1 });
  assert.equal(calls[1].method, 'PUT'); assert.equal(calls[1].url, 'https://up/x');
  assert.equal(calls[1].headers['Content-Range'], 'bytes 0-999/1000'); assert.equal(calls[1].headers['Content-Type'], 'video/mp4');
});

test('invalid token → isAuth', async () => {
  const { fetch } = fakeFetch(() => ({ status: 401, json: { error: { code: 'access_token_invalid', message: 'bad' } } }));
  await assert.rejects(makeTikTok({ fetch, clientKey: 'k', clientSecret: 's' }).uploadDraft({ token: 'A', videoBuffer: Buffer.alloc(10) }),
    e => e instanceof TikTokError && e.isAuth && e.code === 'access_token_invalid');
});

test('a tiktok server outage during refresh is not treated as a broken connection', async () => {
  const { fetch } = fakeFetch(() => ({ status: 503, json: {} }));
  await assert.rejects(makeTikTok({ fetch, clientKey: 'k', clientSecret: 's' }).ensureToken(row(60000), now), e => e instanceof TikTokError && !e.isAuth);
  const bad = fakeFetch(() => ({ status: 400, json: { error: 'invalid_grant' } }));
  await assert.rejects(makeTikTok({ fetch: bad.fetch, clientKey: 'k', clientSecret: 's' }).ensureToken(row(60000), now), e => e.isAuth);
});
