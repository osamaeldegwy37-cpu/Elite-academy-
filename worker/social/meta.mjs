// التعامل مع فيسبوك وانستجرام (Meta Graph API). التوكن بيتبعت في الطلب بس وعمره ما بيتطبع.
export class MetaError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.isAuth = [190, 102, 10].includes(code) || (code >= 200 && code < 300);
  }
}

export function makeMeta({ fetch = globalThis.fetch, version = 'v21.0', sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const G = `https://graph.facebook.com/${version}`;

  async function call(method, path, params, token) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null) p.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    p.set('access_token', token);
    const res = method === 'GET' ? await fetch(`${G}${path}?${p}`) : await fetch(`${G}${path}`, { method, body: p, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.error) throw new MetaError(Number(json?.error?.code) || res.status, json?.error?.message || `HTTP ${res.status}`);
    return json;
  }
  const get = (path, params, token) => call('GET', path, params, token);
  const post = (path, params, token) => call('POST', path, params, token);
  const unix = d => Math.floor(new Date(d).getTime() / 1000);
  const after = (t, since) => new Date(t).getTime() > new Date(since).getTime();

  async function fbPermalink(id, token) {
    const j = await get(`/${id}`, { fields: 'permalink_url' }, token);
    return { id, permalink: j.permalink_url || '' };
  }

  async function publishFacebook({ pageId, token, caption, imageUrls = [] }) {
    if (imageUrls.length === 1) {
      const j = await post(`/${pageId}/photos`, { url: imageUrls[0], caption }, token);
      return fbPermalink(j.post_id || j.id, token);
    }
    const media = [];
    for (const url of imageUrls.slice(0, 10)) media.push({ media_fbid: (await post(`/${pageId}/photos`, { url, published: false }, token)).id });
    const j = await post(`/${pageId}/feed`, media.length ? { message: caption, attached_media: media } : { message: caption }, token);
    return fbPermalink(j.id, token);
  }

  async function waitReady(id, token, tries) {
    for (let i = 0; i < tries; i++) {
      const { status_code } = await get(`/${id}`, { fields: 'status_code' }, token);
      if (status_code === 'FINISHED') return;
      if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new MetaError(0, 'انستجرام رفض الملف (اتأكد من المقاس والنوع)');
      await sleep(3000);
    }
    throw new MetaError(0, 'انستجرام اتأخر في تجهيز البوست — جرّب تنزله تاني من الكارت أو من الشات');
  }

  async function publishInstagram({ igId, token, caption, imageUrls = [], videoUrl }) {
    let container, tries = 10;
    if (videoUrl) { container = (await post(`/${igId}/media`, { media_type: 'REELS', video_url: videoUrl, caption }, token)).id; tries = 40; }
    else if (imageUrls.length === 1) container = (await post(`/${igId}/media`, { image_url: imageUrls[0], caption }, token)).id;
    else if (imageUrls.length > 1) {
      const kids = [];
      for (const url of imageUrls.slice(0, 10)) kids.push((await post(`/${igId}/media`, { image_url: url, is_carousel_item: true }, token)).id);
      container = (await post(`/${igId}/media`, { media_type: 'CAROUSEL', children: kids.join(','), caption }, token)).id;
    } else throw new MetaError(0, 'انستجرام محتاج صورة أو فيديو');
    await waitReady(container, token, tries);
    const { id } = await post(`/${igId}/media_publish`, { creation_id: container }, token);
    const j = await get(`/${id}`, { fields: 'permalink' }, token);
    return { id, permalink: j.permalink || '' };
  }

  async function listComments({ platform, objectId, token, since }) {
    if (platform === 'facebook') {
      const j = await get(`/${objectId}/published_posts`, { fields: 'id,comments.limit(50){id,message,from,created_time}', since: unix(Date.now() - 14 * 86400000), limit: 25 }, token);
      return (j.data || []).flatMap(p => (p.comments?.data || []).map(c => ({ id: c.id, postId: p.id, text: c.message || '', from: c.from?.name || '', fromId: c.from?.id, created: c.created_time })))
        .filter(c => c.fromId !== objectId && after(c.created, since)).map(({ fromId, ...c }) => c);
    }
    const me = await get(`/${objectId}`, { fields: 'username' }, token);
    const j = await get(`/${objectId}/media`, { fields: 'id,comments.limit(50){id,text,username,timestamp}', limit: 25 }, token);
    return (j.data || []).flatMap(m => (m.comments?.data || []).map(c => ({ id: c.id, postId: m.id, text: c.text || '', from: c.username || '', created: c.timestamp })))
      .filter(c => c.from !== me.username && after(c.created, since));
  }

  const reply = ({ platform, commentId, token, text }) =>
    post(platform === 'facebook' ? `/${commentId}/comments` : `/${commentId}/replies`, { message: text }, token).then(j => ({ id: j.id }));

  async function insights({ platform, objectId, token, since }) {
    if (platform === 'facebook') {
      const j = await get(`/${objectId}/published_posts`, { since: unix(since), limit: 50,
        fields: 'id,permalink_url,message,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),insights.metric(post_impressions_unique)' }, token);
      return (j.data || []).map(p => ({ id: p.id, permalink: p.permalink_url || '', text: p.message || '',
        reach: Number(p.insights?.data?.[0]?.values?.[0]?.value || 0), likes: Number(p.reactions?.summary?.total_count || 0), comments: Number(p.comments?.summary?.total_count || 0) }));
    }
    const j = await get(`/${objectId}/media`, { fields: 'id,permalink,caption,like_count,comments_count,timestamp,insights.metric(reach)', limit: 50 }, token);
    return (j.data || []).filter(m => after(m.timestamp, since)).map(m => ({ id: m.id, permalink: m.permalink || '', text: m.caption || '',
      reach: Number(m.insights?.data?.[0]?.values?.[0]?.value || 0), likes: Number(m.like_count || 0), comments: Number(m.comments_count || 0) }));
  }

  // بندوّر على بوست نزل بنفس الكابشن (عشان لو الشغل وقف في النص مانكررش النشر)
  async function findRecent({ platform, objectId, token, caption, since }) {
    if (platform === 'facebook') {
      const j = await get(`/${objectId}/published_posts`, { fields: 'id,message,permalink_url,created_time', since: unix(since), limit: 25 }, token);
      const p = (j.data || []).find(x => (x.message || '').trim() === String(caption).trim());
      return p ? { id: p.id, permalink: p.permalink_url || '' } : null;
    }
    const j = await get(`/${objectId}/media`, { fields: 'id,caption,permalink,timestamp', limit: 25 }, token);
    const m = (j.data || []).find(x => after(x.timestamp, since) && (x.caption || '').trim() === String(caption).trim());
    return m ? { id: m.id, permalink: m.permalink || '' } : null;
  }

  return { publishFacebook, publishInstagram, listComments, reply, insights, findRecent };
}
