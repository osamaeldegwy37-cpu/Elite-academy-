import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from '../test-helpers.mjs';
import { makePublisher } from './publish.mjs';
import { MetaError } from './meta.mjs';
import { TikTokError } from './tiktok.mjs';

const NOW = new Date('2026-12-14T10:00:00Z'); // 12:00 القاهرة
const auto = { mode: 'auto' };

function setup({ targets, post = {}, accounts, settings = { id: 1, team_enabled: true }, extra = {} } = {}) {
  const sb = fakeDb({
    settings: [settings],
    social_accounts: accounts || [
      { id: 'fb', platform: 'facebook', external_id: 'p1', name: 'Elite', status: 'connected', rules: auto },
      { id: 'ig', platform: 'instagram', external_id: 'ig1', name: '@elite', status: 'connected', rules: {}, rules_from: 'fb' },
      { id: 'tt', platform: 'tiktok', external_id: 'o1', name: 'Me', status: 'connected', rules: auto }],
    social_tokens: [{ account_id: 'fb', access_token: 'TFB' }, { account_id: 'ig', access_token: 'TIG' },
      { account_id: 'tt', access_token: 'TTT', refresh_token: 'R', expires_at: '2026-12-15T00:00:00Z' }],
    posts: [{ id: 'P1', origin: 'shift', title: 'عرض الشتا', status: 'approved', explicit: false,
      files: [{ path: 'x/1.png', name: '1.png', type: 'image/png', bucket: 'outputs' }, { path: 'x/2.png', name: '2.png', type: 'image/png' }], ...post }],
    post_targets: targets || [{ id: 'T1', post_id: 'P1', account_id: 'fb', caption: 'cap fb', status: 'pending' },
      { id: 'T2', post_id: 'P1', account_id: 'ig', caption: 'cap ig', status: 'pending' }],
    activity: [], ...extra,
  });
  const calls = [];
  const meta = {
    publishFacebook: async a => { calls.push(['fb', a]); return { id: 'p1_1', permalink: 'https://fb/p1_1' }; },
    publishInstagram: async a => { calls.push(['ig', a]); return { id: 'm1', permalink: 'https://ig/m1' }; },
    findRecent: async a => { calls.push(['find', a]); return null; },
  };
  const tiktok = {
    ensureToken: async r => ({ access_token: r.access_token, refresh_token: r.refresh_token, expires_at: r.expires_at, changed: false }),
    uploadDraft: async a => { calls.push(['tt', a]); return { publish_id: 'pub1' }; },
  };
  const pub = makePublisher({ sb, meta, tiktok, now: () => NOW });
  return { sb, calls, meta, tiktok, pub };
}
const target = (sb, id) => sb.db.post_targets.find(t => t.id === id);

test('approved post publishes to fb and ig and logs activity', async () => {
  const { sb, calls, pub } = setup();
  const [post] = await pub.duePosts();
  const r = await pub.publishPost(post);
  assert.deepEqual(r, { published: 2, failed: 0 });
  assert.deepEqual(calls.map(c => c[0]), ['fb', 'ig']);
  assert.equal(calls[0][1].pageId, 'p1'); assert.equal(calls[0][1].token, 'TFB'); assert.equal(calls[0][1].caption, 'cap fb');
  assert.deepEqual(calls[0][1].imageUrls, ['https://signed/outputs/x/1.png?e=3600', 'https://signed/outputs/x/2.png?e=3600']);
  assert.equal(calls[1][1].igId, 'ig1');
  assert.equal(target(sb, 'T1').status, 'published'); assert.equal(target(sb, 'T1').permalink, 'https://fb/p1_1');
  assert.ok(target(sb, 'T1').published_at);
  assert.equal(sb.db.posts[0].status, 'done');
  assert.equal(sb.db.activity.length, 2); assert.equal(sb.db.activity[0].link, 'https://fb/p1_1'); assert.equal(sb.db.activity[0].kind, 'post');
});

test('one failing target does not stop others', async () => {
  const { sb, meta, pub } = setup();
  meta.publishFacebook = async () => { throw new MetaError(1, 'boom'); };
  const r = await pub.publishPost(sb.db.posts[0]);
  assert.deepEqual(r, { published: 1, failed: 1 });
  assert.equal(target(sb, 'T1').status, 'failed'); assert.equal(target(sb, 'T1').error, 'النشر فشل: boom');
  assert.equal(target(sb, 'T2').status, 'published');
  assert.equal(sb.db.posts[0].status, 'done');
});

test('auth error marks account needs_reconnect', async () => {
  const { sb, meta, pub } = setup();
  meta.publishFacebook = async () => { throw new MetaError(190, 'expired'); };
  await pub.publishPost(sb.db.posts[0]);
  assert.equal(target(sb, 'T1').error, 'الربط اتقطع — اربط الصفحة تاني من صفحاتي');
  assert.equal(sb.db.social_accounts.find(a => a.id === 'fb').status, 'needs_reconnect');
});

test('scheduled post in the future is not due; in the past is due', async () => {
  const { pub, sb } = setup({ post: { status: 'scheduled', scheduled_at: '2026-12-14T11:00:00Z' } });
  assert.equal((await pub.duePosts()).length, 0);
  sb.db.posts[0].scheduled_at = '2026-12-14T09:00:00Z';
  assert.equal((await pub.duePosts()).length, 1);
});

test('stale publishing target is checked, not re-posted', async () => {
  const { sb, calls, meta, pub } = setup({ targets: [{ id: 'T1', post_id: 'P1', account_id: 'fb', caption: 'cap fb', status: 'publishing' }] });
  meta.findRecent = async a => { calls.push(['find', a]); return { id: 'p1_7', permalink: 'https://fb/p1_7' }; };
  await pub.publishPost(sb.db.posts[0]);
  assert.deepEqual(calls.map(c => c[0]), ['find']);
  assert.equal(target(sb, 'T1').status, 'published'); assert.equal(target(sb, 'T1').permalink, 'https://fb/p1_7');
});

test('stale publishing target not found online is retried once', async () => {
  const { sb, calls, pub } = setup({ targets: [{ id: 'T1', post_id: 'P1', account_id: 'fb', caption: 'cap fb', status: 'publishing' }] });
  await pub.publishPost(sb.db.posts[0]);
  assert.deepEqual(calls.map(c => c[0]), ['find', 'fb']);
});

test('team disabled blocks shift post but not owner-approved explicit post', async () => {
  const a = setup({ settings: { id: 1, team_enabled: false } });
  await a.pub.publishPost(a.sb.db.posts[0]);
  assert.equal(a.calls.length, 0);
  assert.equal(target(a.sb, 'T1').status, 'failed'); assert.equal(target(a.sb, 'T1').error, 'اتوقف: الفريق متوقف');
  const b = setup({ settings: { id: 1, team_enabled: false }, post: { explicit: true } });
  await b.pub.publishPost(b.sb.db.posts[0]);
  assert.equal(b.calls.length, 2);
});

test('quota counts already published posts today', async () => {
  const { sb, calls, pub } = setup({ targets: [
    { id: 'T0', post_id: 'OLD', account_id: 'fb', caption: 'old', status: 'published', published_at: '2026-12-14T08:00:00Z' },
    { id: 'T1', post_id: 'P1', account_id: 'fb', caption: 'cap fb', status: 'pending' }] });
  await pub.publishPost(sb.db.posts[0]);
  assert.equal(calls.length, 0);
  assert.equal(target(sb, 'T1').error, 'اتوقف: وصلنا الحد اليومي');
});

test('tiktok target uploads draft and sets draft_sent', async () => {
  const { sb, calls, pub } = setup({
    post: { files: [{ path: 'v/1.mp4', name: '1.mp4', type: 'video/mp4', bucket: 'outputs' }], explicit: true },
    targets: [{ id: 'T3', post_id: 'P1', account_id: 'tt', caption: 'cap tt', status: 'pending' }] });
  sb.db.files['outputs/v/1.mp4'] = Buffer.from('VIDEO');
  await pub.publishPost(sb.db.posts[0]);
  assert.equal(calls[0][0], 'tt'); assert.equal(calls[0][1].token, 'TTT'); assert.equal(calls[0][1].videoBuffer.toString(), 'VIDEO');
  assert.equal(target(sb, 'T3').status, 'draft_sent'); assert.equal(target(sb, 'T3').external_id, 'pub1');
});

test('tiktok without video fails clearly; refreshed token is saved', async () => {
  const { sb, tiktok, pub } = setup({ post: { explicit: true }, targets: [{ id: 'T3', post_id: 'P1', account_id: 'tt', caption: 'c', status: 'pending' }] });
  tiktok.ensureToken = async () => ({ access_token: 'NEW', refresh_token: 'R2', expires_at: 'E', changed: true });
  await pub.publishPost(sb.db.posts[0]);
  assert.equal(target(sb, 'T3').error, 'تيك توك محتاج فيديو');
  const t = await makePublisher({ sb, meta: {}, tiktok, now: () => NOW }).readToken(sb.db.social_accounts[2]);
  assert.equal(t, 'NEW'); assert.equal(sb.db.social_tokens[2].access_token, 'NEW');
});

test('tiktok auth error marks reconnect', async () => {
  const { sb, tiktok, pub } = setup({ post: { explicit: true, files: [{ path: 'v.mp4', name: 'v.mp4', type: 'video/mp4' }] }, targets: [{ id: 'T3', post_id: 'P1', account_id: 'tt', caption: 'c', status: 'pending' }] });
  sb.db.files['outputs/v.mp4'] = Buffer.from('V');
  tiktok.uploadDraft = async () => { throw new TikTokError('access_token_invalid', 'bad'); };
  await pub.publishPost(sb.db.posts[0]);
  assert.equal(sb.db.social_accounts[2].status, 'needs_reconnect');
});

test('instagram gets at most 10 images', async () => {
  const files = Array.from({ length: 12 }, (_, i) => ({ path: `x/${i}.png`, name: `${i}.png`, type: 'image/png' }));
  const { sb, calls, pub } = setup({ post: { files }, targets: [{ id: 'T2', post_id: 'P1', account_id: 'ig', caption: 'c', status: 'pending' }] });
  await pub.publishPost(sb.db.posts[0]);
  assert.equal(calls[0][1].imageUrls.length, 10);
});

test('stopping the team mid-post stops the remaining targets of a shift post', async () => {
  const { sb, meta, pub } = setup();
  const orig = meta.publishFacebook;
  meta.publishFacebook = async a => { sb.db.settings[0] = { id: 1, team_enabled: false }; return orig(a); };
  const [post] = await pub.duePosts();
  const r = await pub.publishPost(post);
  assert.deepEqual(r, { published: 1, failed: 1 });
  assert.equal(target(sb, 'T2').status, 'failed');
  assert.equal(target(sb, 'T2').error, 'اتوقف: الفريق متوقف');
});

test('stale tiktok target is not uploaded a second time', async () => {
  const { sb, calls, pub } = setup({ targets: [{ id: 'T3', post_id: 'P1', account_id: 'tt', caption: 'c', status: 'publishing' }],
    post: { explicit: true, files: [{ path: 'v.mp4', name: 'v.mp4', type: 'video/mp4' }] } });
  await pub.publishPost(sb.db.posts[0]);
  assert.ok(!calls.some(c => c[0] === 'tt'));
  assert.equal(target(sb, 'T3').status, 'failed'); assert.match(target(sb, 'T3').error, /مسودات تيك توك/);
});

test('stale meta target that did post is recorded even if the gate now says no, and looks back 6 hours', async () => {
  const { sb, calls, meta, pub } = setup({ settings: { id: 1, team_enabled: false },
    targets: [{ id: 'T1', post_id: 'P1', account_id: 'fb', caption: 'cap fb', status: 'publishing' }] });
  meta.findRecent = async a => { calls.push(['find', a]); return { id: 'p1_7', permalink: 'https://fb/p1_7' }; };
  await pub.publishPost(sb.db.posts[0]);
  assert.equal(target(sb, 'T1').status, 'published');
  assert.equal(calls[0][1].since.toISOString(), new Date(NOW.getTime() - 6 * 3600000).toISOString());
});
