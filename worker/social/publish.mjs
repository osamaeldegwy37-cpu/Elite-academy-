// النشر: بياخد البوستات اللي اتوافق عليها (أو اتجدولت وجه ميعادها) وينزّلها على الصفحات
import { gate, effectiveRules, cairoNow } from './rules.mjs';

const AUTH_MSG = 'الربط اتقطع — اربط الصفحة تاني من صفحاتي';
const check = ({ error }) => { if (error) throw error; };

export function makePublisher({ sb, meta, tiktok, now = () => new Date(), log = () => {} }) {
  async function duePosts() {
    const { data, error } = await sb.from('posts').select('*').in('status', ['approved', 'scheduled']).order('created_at');
    if (error) throw error;
    const t = now().getTime();
    return (data || []).filter(p => p.status === 'approved' || (p.scheduled_at && new Date(p.scheduled_at).getTime() <= t));
  }

  async function readToken(acc) {
    const { data, error } = await sb.from('social_tokens').select('*').eq('account_id', acc.id).maybeSingle();
    if (error) throw error;
    if (!data) { const e = new Error(AUTH_MSG); e.isAuth = true; throw e; }
    if (acc.platform !== 'tiktok') return data.access_token;
    const t = await tiktok.ensureToken(data, now());
    if (t.changed) check(await sb.from('social_tokens').update({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at, updated_at: now().toISOString() }).eq('account_id', acc.id));
    return t.access_token;
  }

  async function counts(accountId) {
    const { data } = await sb.from('post_targets').select('*').eq('account_id', accountId).in('status', ['published', 'draft_sent']);
    const c = cairoNow(now());
    const rows = (data || []).filter(r => r.published_at).map(r => cairoNow(new Date(r.published_at)));
    return { day: rows.filter(r => r.dateKey === c.dateKey).length, week: rows.filter(r => r.weekKey === c.weekKey).length };
  }

  const signed = async f => {
    const { data, error } = await sb.storage.from(f.bucket || 'outputs').createSignedUrl(f.path, 3600);
    if (error) throw error;
    return data.signedUrl;
  };

  async function sendTo(acc, post, caption, token) {
    const files = Array.isArray(post.files) ? post.files : [];
    const images = files.filter(f => String(f.type).startsWith('image/')).slice(0, 10);
    const video = files.find(f => String(f.type).startsWith('video/'));
    if (acc.platform === 'facebook') return meta.publishFacebook({ pageId: acc.external_id, token, caption, imageUrls: await Promise.all(images.map(signed)) });
    if (acc.platform === 'instagram') {
      if (video && !images.length) return meta.publishInstagram({ igId: acc.external_id, token, caption, videoUrl: await signed(video) });
      return meta.publishInstagram({ igId: acc.external_id, token, caption, imageUrls: await Promise.all(images.map(signed)) });
    }
    if (!video) throw new Error('تيك توك محتاج فيديو');
    const { data, error } = await sb.storage.from(video.bucket || 'outputs').download(video.path);
    if (error) throw new Error('ملف الفيديو مش موجود');
    const r = await tiktok.uploadDraft({ token, videoBuffer: Buffer.from(await data.arrayBuffer()) });
    return { id: r.publish_id, permalink: '', draft: true };
  }

  async function publishPost(post) {
    const teamOn = async () => { const { data } = await sb.from('settings').select('*').eq('id', 1).maybeSingle(); return data?.team_enabled !== false; };
    const { data: accList } = await sb.from('social_accounts').select('*');
    const accounts = Object.fromEntries((accList || []).map(a => [a.id, a]));
    const { data: targets } = await sb.from('post_targets').select('*').eq('post_id', post.id);
    const explicit = !!post.explicit || post.origin === 'chat';
    let published = 0, failed = 0;

    for (const t of targets || []) {
      if (t.status !== 'pending' && t.status !== 'publishing') continue;
      const acc = accounts[t.account_id];
      const upd = v => sb.from('post_targets').update(v).eq('id', t.id).then(check);
      const fail = async msg => { failed++; await upd({ status: 'failed', error: msg }); };
      if (!acc) { await fail('الصفحة اتفصلت'); continue; }
      try {
        let res = null;
        // تشغيل قبل كده وقع وهو بينشر: نشوف الأول هل نزل فعلاً، قبل أي حاجة تانية
        if (t.status === 'publishing') {
          if (acc.platform === 'tiktok') { await fail('ممكن يكون اترفع قبل ما التشغيل يقع — بص في مسودات تيك توك قبل ما تعيده'); continue; }
          res = await meta.findRecent({ platform: acc.platform, objectId: acc.external_id, token: await readToken(acc), caption: t.caption, since: new Date(now().getTime() - 6 * 3600000) });
        }
        if (!res) {
          const g = gate({ rules: effectiveRules(acc, accounts), teamEnabled: explicit ? true : await teamOn(), counts: await counts(acc.id), date: now(), explicit });
          if (!g.ok) { await fail(`اتوقف: ${g.reason}`); continue; }
          const token = await readToken(acc);
          await upd({ status: 'publishing' }); res = await sendTo(acc, post, t.caption, token);
        }
        await upd({ status: res.draft ? 'draft_sent' : 'published', external_id: res.id, permalink: res.permalink || null, error: null, published_at: now().toISOString() });
        check(await sb.from('activity').insert({ account_id: acc.id, kind: 'post', summary: res.draft ? `${post.title || 'بوست'} — مسودة على تيك توك` : post.title || 'بوست', link: res.permalink || null }));
        published++;
        log(`📤 اتنشر target ${t.id} على ${acc.platform}`);
      } catch (e) {
        if (e.isAuth) {
          await fail(AUTH_MSG);
          await sb.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', acc.id);
        } else await fail(e.message === 'تيك توك محتاج فيديو' || e.message === 'ملف الفيديو مش موجود' ? e.message : `النشر فشل: ${String(e.message).slice(0, 300)}`);
        log(`⚠️ النشر فشل target ${t.id} على ${acc.platform}`);
      }
    }
    const { data: after } = await sb.from('post_targets').select('*').eq('post_id', post.id);
    if (!(after || []).some(t => t.status === 'pending' || t.status === 'publishing')) check(await sb.from('posts').update({ status: 'done' }).eq('id', post.id));
    return { published, failed };
  }

  // الردود اللي صاحب الشركة وافق عليها
  async function sendApprovedReplies() {
    const { data } = await sb.from('comment_replies').select('*').eq('status', 'approved');
    let sent = 0;
    for (const r of data || []) {
      const { data: acc } = await sb.from('social_accounts').select('*').eq('id', r.account_id).maybeSingle();
      if (!acc) continue;
      try {
        await meta.reply({ platform: acc.platform, commentId: r.comment_id, token: await readToken(acc), text: r.reply_text });
        check(await sb.from('comment_replies').update({ status: 'sent' }).eq('id', r.id));
        await sb.from('activity').insert({ account_id: acc.id, kind: 'reply', summary: `رد على كومنت في ${acc.name}` });
        sent++;
      } catch (e) {
        await sb.from('comment_replies').update({ status: 'failed' }).eq('id', r.id);
        if (e.isAuth) await sb.from('social_accounts').update({ status: 'needs_reconnect' }).eq('id', acc.id);
        log('⚠️ إرسال رد فشل', r.id);
      }
    }
    return sent;
  }

  return { duePosts, publishPost, readToken, counts, sendApprovedReplies };
}
