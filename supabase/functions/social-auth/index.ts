// دالة الربط: فيسبوك/تيك توك بيرجعوا هنا بعد ما صاحب الشركة يوافق، وهي بتاخد التوكنات وتخزنها في مكان آمن
// تتعمل في Supabase > Edge Functions باسم social-auth، و"Verify JWT" مقفول.
// الأسرار المطلوبة: META_APP_ID, META_APP_SECRET, TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, APP_URL
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { GRAPH, DEFAULT_RULES, stateValid, metaAccountsFromPages, tiktokAccount, backUrl } from './logic.js';

const env = (k: string) => Deno.env.get(k) ?? '';
const SUPABASE_URL = env('SUPABASE_URL');
const sb = createClient(SUPABASE_URL, env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const redirectFor = (platform: string) => `${SUPABASE_URL}/functions/v1/social-auth?platform=${platform}`;

async function getJson(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.message || j.error_description || j.message || `HTTP ${r.status}`);
  return j;
}

type Acc = { platform: string; external_id: string; name: string; avatar: string; token: string; refresh_token?: string; expires_at?: string; page_id?: string };

async function saveAccount(a: Acc, rulesFrom: string | null) {
  const { data: old } = await sb.from('social_accounts').select('id').eq('platform', a.platform).eq('external_id', a.external_id).maybeSingle();
  const row: Record<string, unknown> = { platform: a.platform, external_id: a.external_id, name: a.name, avatar: a.avatar, status: 'connected' };
  if (!old) { row.rules = DEFAULT_RULES; row.rules_from = rulesFrom; }
  const { data, error } = await sb.from('social_accounts').upsert(row, { onConflict: 'platform,external_id' }).select('id').single();
  if (error) throw error;
  const tok = { account_id: data.id, access_token: a.token, refresh_token: a.refresh_token ?? null, expires_at: a.expires_at ?? null, updated_at: new Date().toISOString() };
  const { error: e2 } = await sb.from('social_tokens').upsert(tok);
  if (e2) throw e2;
  await sb.from('activity').insert({ account_id: data.id, kind: 'connect', summary: `اتربطت: ${a.name}` });
  return data.id as string;
}

async function connectMeta(code: string) {
  const id = env('META_APP_ID'), secret = env('META_APP_SECRET'), G = `https://graph.facebook.com/${GRAPH}`;
  const short = await getJson(`${G}/oauth/access_token?` + new URLSearchParams({ client_id: id, client_secret: secret, redirect_uri: redirectFor('meta'), code }));
  const long = await getJson(`${G}/oauth/access_token?` + new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: id, client_secret: secret, fb_exchange_token: short.access_token }));
  const pages = await getJson(`${G}/me/accounts?` + new URLSearchParams({ limit: '100', access_token: long.access_token,
    fields: 'id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}' }));
  const accounts = metaAccountsFromPages(pages) as Acc[];
  if (!accounts.length) throw new Error('مفيش صفحات فيسبوك على الحساب ده، أو ما اخترتش صفحة وانت بتوافق');
  const fbIds: Record<string, string> = {};
  for (const a of accounts.filter(a => a.platform === 'facebook')) fbIds[a.external_id] = await saveAccount(a, null);
  for (const a of accounts.filter(a => a.platform === 'instagram')) await saveAccount(a, fbIds[a.page_id!] ?? null);
}

async function connectTikTok(code: string) {
  const tok = await getJson('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: env('TIKTOK_CLIENT_KEY'), client_secret: env('TIKTOK_CLIENT_SECRET'), code, grant_type: 'authorization_code', redirect_uri: redirectFor('tiktok') }),
  });
  const user = await getJson('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url', { headers: { Authorization: `Bearer ${tok.access_token}` } });
  await saveAccount(tiktokAccount(tok, user) as Acc, null);
}

Deno.serve(async req => {
  const u = new URL(req.url);
  const app = env('APP_URL');
  const go = (ok: boolean, msg = '') => new Response(null, { status: 302, headers: { Location: backUrl(app, ok, msg) } });
  try {
    const platform = u.searchParams.get('platform'), code = u.searchParams.get('code'), state = u.searchParams.get('state');
    if (u.searchParams.get('error') || u.searchParams.get('error_code')) return go(false, 'الربط اتلغى');
    if (!code || !state || (platform !== 'meta' && platform !== 'tiktok')) return go(false, 'رابط الربط ناقص');
    const { data: row } = await sb.from('social_connect').select('*').eq('id', state).maybeSingle();
    await sb.from('social_connect').delete().eq('id', state);
    if (!stateValid(row) || row.platform !== platform) return go(false, 'طلب الربط قديم، دوس اربط تاني');
    if (platform === 'meta') await connectMeta(code); else await connectTikTok(code);
    return go(true);
  } catch (e) {
    return go(false, `الربط فشل: ${String((e as Error).message).slice(0, 200)}`);
  }
});
