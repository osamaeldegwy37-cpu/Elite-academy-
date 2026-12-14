import { test } from 'node:test';
import assert from 'node:assert/strict';
import { META_SCOPES, TIKTOK_SCOPES, stateValid, metaAccountsFromPages, tiktokAccount, backUrl } from '../supabase/functions/social-auth/logic.js';

const now = new Date('2026-12-14T10:00:00Z');
test('stateValid accepts under 10 minutes only', () => {
  assert.equal(stateValid({ created_at: '2026-12-14T09:51:00Z' }, now), true);
  assert.equal(stateValid({ created_at: '2026-12-14T09:49:00Z' }, now), false);
  assert.equal(stateValid(null, now), false);
});
test('metaAccountsFromPages makes fb rows and ig rows with page token', () => {
  const rows = metaAccountsFromPages({ data: [
    { id: 'p1', name: 'Elite', access_token: 'T1', picture: { data: { url: 'pic1' } }, instagram_business_account: { id: 'ig1', username: 'elite.academy', profile_picture_url: 'igpic' } },
    { id: 'p2', name: 'Other', access_token: 'T2' }] });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { platform: 'facebook', external_id: 'p1', name: 'Elite', avatar: 'pic1', token: 'T1' });
  assert.deepEqual(rows[1], { platform: 'instagram', external_id: 'ig1', name: '@elite.academy', avatar: 'igpic', token: 'T1', page_id: 'p1' });
  assert.equal(rows[2].external_id, 'p2');
});
test('tiktokAccount sets expiry from expires_in', () => {
  const a = tiktokAccount({ access_token: 'A', refresh_token: 'R', expires_in: 86400, open_id: 'o1' },
    { data: { user: { open_id: 'o1', display_name: 'Me', avatar_url: 'av' } } }, now);
  assert.deepEqual(a, { platform: 'tiktok', external_id: 'o1', name: 'Me', avatar: 'av', token: 'A', refresh_token: 'R', expires_at: '2026-12-15T10:00:00.000Z' });
});
test('backUrl encodes result', () => {
  assert.equal(backUrl('https://x.io/app/', true, ''), 'https://x.io/app/#pages?connected=1');
  assert.equal(backUrl('https://x.io/app/', false, 'الربط فشل'), 'https://x.io/app/#pages?error=' + encodeURIComponent('الربط فشل'));
});
test('scopes', () => {
  assert.match(META_SCOPES, /instagram_content_publish/); assert.match(META_SCOPES, /pages_manage_posts/);
  assert.equal(TIKTOK_SCOPES, 'user.info.basic,video.upload');
});
test('edge function default rules match the worker defaults', async () => {
  const { DEFAULT_RULES } = await import('../supabase/functions/social-auth/logic.js');
  const w = await import('../worker/social/rules.mjs');
  assert.deepEqual(DEFAULT_RULES, { ...w.DEFAULT_RULES });
});

test('platformFromUrl reads the path (and the old ?platform= form)', async () => {
  const { platformFromUrl } = await import('../supabase/functions/social-auth/logic.js');
  assert.equal(platformFromUrl(new URL('https://x.co/functions/v1/social-auth/meta?code=1')), 'meta');
  assert.equal(platformFromUrl(new URL('https://x.co/functions/v1/social-auth/tiktok')), 'tiktok');
  assert.equal(platformFromUrl(new URL('https://x.co/functions/v1/social-auth?platform=meta')), 'meta');
  assert.equal(platformFromUrl(new URL('https://x.co/functions/v1/social-auth/evil')), null);
});
