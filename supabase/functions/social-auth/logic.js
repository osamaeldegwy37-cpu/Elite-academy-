// منطق الربط (من غير اتصال) — بيتجرّب في Node وبيشتغل في Supabase Edge Functions
export const GRAPH = 'v21.0';
export const META_SCOPES = 'pages_show_list,pages_read_engagement,pages_manage_posts,pages_manage_engagement,pages_read_user_content,read_insights,instagram_basic,instagram_content_publish,instagram_manage_comments,instagram_manage_insights,business_management';
export const TIKTOK_SCOPES = 'user.info.basic,video.upload';

export const DEFAULT_RULES = {
  mode: 'ask', perDay: 1, perWeek: 5, days: [0, 1, 2, 3, 4, 5, 6], from: '10:00', to: '22:00',
  pillars: [], forbidden: [], tone: '', comments: 'draft',
  escalate: ['شكوى', 'استرجاع فلوس', 'سؤال عن السعر'], useTemplates: false, templates: [], extra: '',
};

export function stateValid(row, now = new Date()) {
  if (!row || !row.created_at) return false;
  const age = now.getTime() - new Date(row.created_at).getTime();
  return age >= 0 && age < 10 * 60 * 1000;
}

export function metaAccountsFromPages(json) {
  const out = [];
  for (const p of json?.data || []) {
    if (!p?.id || !p.access_token) continue;
    out.push({ platform: 'facebook', external_id: String(p.id), name: p.name || '', avatar: p.picture?.data?.url || '', token: p.access_token });
    const ig = p.instagram_business_account;
    if (ig?.id) out.push({ platform: 'instagram', external_id: String(ig.id), name: ig.username ? `@${ig.username}` : '', avatar: ig.profile_picture_url || '', token: p.access_token, page_id: String(p.id) });
  }
  return out;
}

export function tiktokAccount(tokenJson, userJson, now = new Date()) {
  const u = userJson?.data?.user || {};
  return {
    platform: 'tiktok', external_id: String(u.open_id || tokenJson.open_id), name: u.display_name || '', avatar: u.avatar_url || '',
    token: tokenJson.access_token, refresh_token: tokenJson.refresh_token,
    expires_at: new Date(now.getTime() + Number(tokenJson.expires_in || 0) * 1000).toISOString(),
  };
}

export function backUrl(appUrl, ok, msg = '') {
  return `${appUrl}#pages?${ok ? 'connected=1' : 'error=' + encodeURIComponent(msg)}`;
}

// المنصة من آخر جزء في الرابط (/social-auth/meta أو /social-auth/tiktok)
export function platformFromUrl(u) {
  const last = u.pathname.split('/').filter(Boolean).pop();
  const p = ['meta', 'tiktok'].includes(last) ? last : u.searchParams.get('platform');
  return ['meta', 'tiktok'].includes(p) ? p : null;
}
