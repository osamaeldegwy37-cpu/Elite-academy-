// يشغّل دالة الربط في Deno مع فيسبوك وSupabase وهميين. التشغيل: deno test -A tests/edge/social-auth.test.ts
import { assertEquals, assert } from 'jsr:@std/assert@1';

Deno.env.set('SUPABASE_URL', 'https://db.test');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service');
Deno.env.set('META_APP_ID', 'app1'); Deno.env.set('META_APP_SECRET', 'sec1'); Deno.env.set('APP_URL', 'https://app.test/');

type Rec = { method: string; url: URL; body: unknown };
const calls: Rec[] = [];
let stateRow: Record<string, unknown> | null = null;
const accounts: Record<string, unknown>[] = [];
const tokens: Record<string, unknown>[] = [];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const req = input instanceof Request ? input : new Request(input, init);
  const url = new URL(req.url);
  const text = req.method === 'GET' || req.method === 'HEAD' ? '' : await req.text();
  const body = text ? JSON.parse(text) : null;
  calls.push({ method: req.method, url, body });
  if (url.host === 'graph.facebook.com') {
    if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: url.searchParams.get('grant_type') ? 'LONG' : 'SHORT' });
    if (url.pathname.endsWith('/me/accounts')) return json({ data: [{ id: 'p1', name: 'Elite', access_token: 'PT', instagram_business_account: { id: 'ig1', username: 'elite' } }] });
  }
  if (url.host === 'db.test') {
    const table = url.pathname.split('/').pop();
    if (table === 'social_connect') return req.method === 'GET' ? json(stateRow ? [stateRow] : []) : new Response(null, { status: 204 });
    if (table === 'social_accounts' && req.method === 'GET' && req.headers.get('Accept')?.includes('pgrst.object')) return json(null, 406);
    if (table === 'social_accounts' && req.method === 'GET') return json([]);
    if (table === 'social_accounts') { const row = { ...(body as object), id: `acc-${accounts.length + 1}` }; accounts.push(row);
      return json(req.headers.get('Accept')?.includes('pgrst.object') ? { id: row.id } : [{ id: row.id }], 201); }
    if (table === 'social_tokens') { tokens.push(body as Record<string, unknown>); return new Response(null, { status: 201 }); }
    if (table === 'activity') return new Response(null, { status: 201 });
  }
  return json({ error: { message: 'unexpected ' + url } }, 500);
}) as typeof fetch;

let handler: (r: Request) => Promise<Response> = async () => new Response();
(Deno as unknown as { serve: unknown }).serve = (h: typeof handler) => { handler = h; };
await import('../../supabase/functions/social-auth/index.ts');

Deno.test('meta connect stores fb + ig with page token and redirects back', async () => {
  stateRow = { id: 'st1', platform: 'meta', created_at: new Date().toISOString() };
  const res = await handler(new Request('https://db.test/functions/v1/social-auth/meta?code=C1&state=st1'));
  assertEquals(res.status, 302);
  assertEquals(res.headers.get('Location'), 'https://app.test/#pages?connected=1');
  const swap = calls.find(c => c.url.pathname.endsWith('/oauth/access_token') && c.url.searchParams.get('code'))!;
  assertEquals(swap.url.searchParams.get('redirect_uri'), 'https://db.test/functions/v1/social-auth/meta');
  assertEquals(accounts.map(a => [a.platform, a.external_id]), [['facebook', 'p1'], ['instagram', 'ig1']]);
  assertEquals(accounts[1].rules_from, 'acc-1');
  assert((accounts[0].rules as Record<string, unknown>).mode === 'ask');
  assertEquals(tokens.map(t => t.access_token), ['PT', 'PT']);
});

Deno.test('old or missing state goes back with an error and stores nothing', async () => {
  const before = accounts.length;
  stateRow = { id: 'st2', platform: 'meta', created_at: '2020-01-01T00:00:00Z' };
  const res = await handler(new Request('https://db.test/functions/v1/social-auth/meta?code=C&state=st2'));
  assert(res.headers.get('Location')!.includes('error='));
  stateRow = null;
  const res2 = await handler(new Request('https://db.test/functions/v1/social-auth/meta?code=C&state=nope'));
  assert(res2.headers.get('Location')!.includes('error='));
  assertEquals(accounts.length, before);
});

Deno.test('user cancel goes back with an error', async () => {
  const res = await handler(new Request('https://db.test/functions/v1/social-auth/meta?error=access_denied&state=x'));
  assertEquals(res.headers.get('Location'), 'https://app.test/#pages?error=' + encodeURIComponent('الربط اتلغى'));
});
