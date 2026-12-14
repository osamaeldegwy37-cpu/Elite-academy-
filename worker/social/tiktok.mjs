// تيك توك: تجديد التوكن ورفع الفيديو كمسودة في صندوق صاحب الشركة (هو اللي بيدوس نشر من التطبيق)
const API = 'https://open.tiktokapis.com/v2';

export class TikTokError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.isAuth = ['access_token_invalid', 'scope_not_authorized', 'invalid_grant', 'token_expired'].includes(code);
  }
}

export function makeTikTok({ fetch = globalThis.fetch, clientKey, clientSecret }) {
  async function ensureToken(row, now = new Date()) {
    const left = new Date(row.expires_at || 0).getTime() - now.getTime();
    if (left > 10 * 60000) return { access_token: row.access_token, refresh_token: row.refresh_token, expires_at: row.expires_at, changed: false };
    const res = await fetch(`${API}/oauth/token/`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_key: clientKey, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: row.refresh_token || '' }).toString(),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.access_token) throw new TikTokError(j.error === 'invalid_grant' ? 'invalid_grant' : j.error || 'token_expired', j.error_description || 'تجديد توكن تيك توك فشل');
    return { access_token: j.access_token, refresh_token: j.refresh_token || row.refresh_token,
      expires_at: new Date(now.getTime() + Number(j.expires_in || 0) * 1000).toISOString(), changed: true };
  }

  async function uploadDraft({ token, videoBuffer }) {
    const size = videoBuffer.length;
    const res = await fetch(`${API}/post/publish/inbox/video/init/`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: size, total_chunk_count: 1 } }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || (j.error?.code && j.error.code !== 'ok')) throw new TikTokError(j.error?.code || `http_${res.status}`, j.error?.message || 'تيك توك رفض الرفع');
    const up = await fetch(j.data.upload_url, { method: 'PUT', headers: { 'Content-Range': `bytes 0-${size - 1}/${size}`, 'Content-Type': 'video/mp4' }, body: videoBuffer });
    if (!up.ok) throw new TikTokError(`upload_${up.status}`, 'رفع الفيديو على تيك توك فشل');
    return { publish_id: j.data.publish_id };
  }

  return { ensureToken, uploadDraft };
}
