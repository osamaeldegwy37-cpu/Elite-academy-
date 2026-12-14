import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMeta, MetaError } from './meta.mjs';

// fetch وهمي: بيرد حسب المسار، وبيسجل كل طلب
function fakeFetch(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : {};
    const call = { method: init.method || 'GET', path: u.pathname.replace(/^\/v[\d.]+/, ''), query: Object.fromEntries(u.searchParams), body };
    calls.push(call);
    for (const [k, fn] of routes) if ((typeof k === 'string' ? `${call.method} ${call.path}` === k : k.test(`${call.method} ${call.path}`))) {
      const out = await fn(call);
      return { ok: !out?.error, status: out?.error ? 400 : 200, json: async () => out };
    }
    throw new Error('no route ' + call.method + ' ' + call.path);
  };
  return { fetch, calls };
}
const sleep = async () => {};

test('facebook carousel uploads unpublished photos then one feed post', async () => {
  let n = 0;
  const { fetch, calls } = fakeFetch([
    ['POST /p1/photos', () => ({ id: `ph${++n}` })],
    ['POST /p1/feed', () => ({ id: 'p1_99' })],
    ['GET /p1_99', () => ({ permalink_url: 'https://fb.com/p1_99' })],
  ]);
  const r = await makeMeta({ fetch, sleep }).publishFacebook({ pageId: 'p1', token: 'T', caption: 'hi', imageUrls: ['a', 'b', 'c'] });
  const photos = calls.filter(c => c.path === '/p1/photos');
  assert.equal(photos.length, 3);
  assert.ok(photos.every(c => c.body.published === 'false'));
  const feed = calls.find(c => c.path === '/p1/feed');
  assert.equal(feed.body.message, 'hi');
  assert.deepEqual(JSON.parse(feed.body.attached_media), [{ media_fbid: 'ph1' }, { media_fbid: 'ph2' }, { media_fbid: 'ph3' }]);
  assert.deepEqual(r, { id: 'p1_99', permalink: 'https://fb.com/p1_99' });
});

test('facebook single photo and text-only', async () => {
  const { fetch, calls } = fakeFetch([
    ['POST /p1/photos', () => ({ id: 'ph1', post_id: 'p1_5' })],
    ['POST /p1/feed', () => ({ id: 'p1_6' })],
    [/^GET \/p1_\d$/, c => ({ permalink_url: 'https://fb.com' + c.path })],
  ]);
  const m = makeMeta({ fetch, sleep });
  assert.equal((await m.publishFacebook({ pageId: 'p1', token: 'T', caption: 'x', imageUrls: ['a'] })).id, 'p1_5');
  assert.equal(calls[0].body.url, 'a'); assert.equal(calls[0].body.caption, 'x');
  assert.equal((await m.publishFacebook({ pageId: 'p1', token: 'T', caption: 'y', imageUrls: [] })).id, 'p1_6');
});

test('instagram carousel creates children, parent, waits FINISHED, publishes', async () => {
  let n = 0, polls = 0;
  const { fetch, calls } = fakeFetch([
    ['POST /ig1/media', c => ({ id: c.body.media_type === 'CAROUSEL' ? 'parent' : `ch${++n}` })],
    ['GET /parent', c => (c.query.fields === 'status_code' ? { status_code: ++polls < 3 ? 'IN_PROGRESS' : 'FINISHED' } : {})],
    ['POST /ig1/media_publish', c => ({ id: 'm9', got: c.body.creation_id })],
    ['GET /m9', () => ({ permalink: 'https://instagram.com/p/x' })],
  ]);
  const r = await makeMeta({ fetch, sleep }).publishInstagram({ igId: 'ig1', token: 'T', caption: 'cap', imageUrls: ['a', 'b'] });
  const kids = calls.filter(c => c.path === '/ig1/media' && c.body.is_carousel_item === 'true');
  assert.equal(kids.length, 2);
  const parent = calls.find(c => c.body.media_type === 'CAROUSEL');
  assert.equal(parent.body.children, 'ch1,ch2'); assert.equal(parent.body.caption, 'cap');
  assert.equal(calls.find(c => c.path === '/ig1/media_publish').body.creation_id, 'parent');
  assert.equal(polls, 3);
  assert.deepEqual(r, { id: 'm9', permalink: 'https://instagram.com/p/x' });
});

test('instagram poll gives up after 10 tries with Arabic error', async () => {
  const { fetch } = fakeFetch([
    ['POST /ig1/media', () => ({ id: 'c1' })],
    ['GET /c1', () => ({ status_code: 'IN_PROGRESS' })],
  ]);
  await assert.rejects(makeMeta({ fetch, sleep }).publishInstagram({ igId: 'ig1', token: 'T', caption: 'x', imageUrls: ['a'] }),
    e => e instanceof MetaError && /انستجرام/.test(e.message) && !/هنحاول تاني/.test(e.message));
});

test('token error 190 → isAuth true; other errors isAuth false', async () => {
  const { fetch } = fakeFetch([['POST /p1/feed', () => ({ error: { code: 190, message: 'expired' } })]]);
  await assert.rejects(makeMeta({ fetch, sleep }).publishFacebook({ pageId: 'p1', token: 'T', caption: 'x', imageUrls: [] }), e => e.isAuth === true && e.code === 190);
  const f2 = fakeFetch([['POST /p1/feed', () => ({ error: { code: 1, message: 'boom' } })]]);
  await assert.rejects(makeMeta({ fetch: f2.fetch, sleep }).publishFacebook({ pageId: 'p1', token: 'T', caption: 'x', imageUrls: [] }), e => e.isAuth === false);
});

test('access token goes in the body/query, never in a log', async () => {
  const { fetch, calls } = fakeFetch([['POST /p1/feed', () => ({ id: 'p1_1' })], ['GET /p1_1', () => ({})]]);
  await makeMeta({ fetch, sleep }).publishFacebook({ pageId: 'p1', token: 'SECRET', caption: 'x', imageUrls: [] });
  assert.equal(calls[0].body.access_token, 'SECRET');
});

test('listComments drops own and old comments (facebook)', async () => {
  const { fetch } = fakeFetch([
    ['GET /p1/published_posts', () => ({ data: [{ id: 'p1_1', comments: { data: [
      { id: 'c1', message: 'سعره كام؟', from: { id: 'u1', name: 'Ali' }, created_time: '2026-12-14T09:00:00+0000' },
      { id: 'c2', message: 'own', from: { id: 'p1', name: 'Page' }, created_time: '2026-12-14T09:00:00+0000' },
      { id: 'c3', message: 'old', from: { id: 'u2' }, created_time: '2026-12-10T09:00:00+0000' }] } }] })],
  ]);
  const out = await makeMeta({ fetch, sleep }).listComments({ platform: 'facebook', objectId: 'p1', token: 'T', since: new Date('2026-12-13T00:00:00Z') });
  assert.deepEqual(out.map(c => c.id), ['c1']);
  assert.equal(out[0].text, 'سعره كام؟');
});

test('listComments instagram uses media comments', async () => {
  const { fetch } = fakeFetch([
    ['GET /ig1/media', () => ({ data: [{ id: 'm1', comments: { data: [
      { id: 'k1', text: 'حلو', username: 'sara', timestamp: '2026-12-14T09:00:00+0000' },
      { id: 'k2', text: 'mine', username: 'elite.academy', timestamp: '2026-12-14T09:00:00+0000' }] } }] })],
    ['GET /ig1', () => ({ username: 'elite.academy' })],
  ]);
  const out = await makeMeta({ fetch, sleep }).listComments({ platform: 'instagram', objectId: 'ig1', token: 'T', since: new Date('2026-12-13T00:00:00Z') });
  assert.deepEqual(out.map(c => c.id), ['k1']);
});

test('reply uses the right edge per platform', async () => {
  const { fetch, calls } = fakeFetch([['POST /c1/comments', () => ({ id: 'r1' })], ['POST /k1/replies', () => ({ id: 'r2' })]]);
  const m = makeMeta({ fetch, sleep });
  assert.equal((await m.reply({ platform: 'facebook', commentId: 'c1', token: 'T', text: 'أهلاً' })).id, 'r1');
  assert.equal((await m.reply({ platform: 'instagram', commentId: 'k1', token: 'T', text: 'أهلاً' })).id, 'r2');
  assert.equal(calls[0].body.message, 'أهلاً');
});

test('findRecent finds a post with the same caption', async () => {
  const { fetch } = fakeFetch([['GET /p1/published_posts', () => ({ data: [{ id: 'p1_7', message: 'hello', permalink_url: 'L', created_time: '2026-12-14T09:50:00+0000' }] })]]);
  const r = await makeMeta({ fetch, sleep }).findRecent({ platform: 'facebook', objectId: 'p1', token: 'T', caption: 'hello', since: new Date('2026-12-14T09:00:00Z') });
  assert.deepEqual(r, { id: 'p1_7', permalink: 'L' });
});

test('insights returns per-post numbers (facebook)', async () => {
  const { fetch } = fakeFetch([['GET /p1/published_posts', () => ({ data: [{ id: 'p1_1', permalink_url: 'L', message: 'm',
    reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 3 } }, insights: { data: [{ name: 'post_impressions_unique', values: [{ value: 400 }] }] } }] })]]);
  const out = await makeMeta({ fetch, sleep }).insights({ platform: 'facebook', objectId: 'p1', token: 'T', since: new Date('2026-12-07T00:00:00Z') });
  assert.deepEqual(out, [{ id: 'p1_1', permalink: 'L', text: 'm', reach: 400, likes: 12, comments: 3 }]);
});
