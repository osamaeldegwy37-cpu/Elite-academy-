# Social pages + file uploads: design

Date: 2026-12-14
Status: approved by owner 2026-12-14

## Intent / why

The owner runs a social-media content "company" of AI employees (static PWA on GitHub Pages + Supabase + a Claude Code
worker on GitHub Actions, see `2026-12-14-ai-company-design.md`). Today the team only *produces* files in chat; the
owner has to download them and post by hand.

The owner wants the team to **run his pages the way human page managers would**: he connects his Facebook page,
Instagram account and TikTok account once, writes down **the limits they must work within** (his words: "أنا أحددلهم
الحدود اللي ينزلوا بيها وهما يمشوا عليها"), and the team then posts and handles the pages on its own inside those limits,
without asking him about every post. He also wants to **upload images and files (templates)** so the team works from his
own designs.

Everything must stay free and keep working from the phone with the laptop off. The brain stays his Claude
subscription (`CLAUDE_CODE_OAUTH_TOKEN`). Nothing about the app may depend on the Claude Code session that built it.

## Goals

1. Connect from the app (phone or laptop): Facebook Page, Instagram professional account (linked to that page), TikTok.
2. A per-account **rules page** ("قواعد الصفحة") the team obeys. Hard limits enforced in code, soft rules followed by the
   team and checked by the reviewer before anything goes out.
3. **Autonomous shifts**: on a schedule the team checks comments and, when a posting slot is due and the quota allows,
   creates and publishes a post with no owner action (when the rules say "auto").
4. Owner can still order things from chat ("انزل بوست عن العرض بكرة الساعة 8"). Content rules still apply; his explicit time overrides the posting windows (see "Calls we made").
5. **Approval cards** for anything the rules say needs the owner: preview + انشر / جدول / ارفض / عدّل.
6. **Activity log**: everything the team published or replied to, with links, and a big **"وقّف الفريق"** switch.
7. **Uploads**: 📎 in chat to attach images, PDFs, videos to a request; plus a permanent **brand library** (templates,
   logo, fonts) the team always has.
8. Weekly stats summary in chat (what worked) used to steer next week's content.

## Non-goals

- Direct messages (Messenger / Instagram DMs): extra permissions and App Review. Later, if wanted.
- Ads, boosting, anything paid.
- Replying to TikTok comments (the public TikTok API doesn't offer it). TikTok = posting + basic video stats.
- Multiple owners / roles. One owner account + the worker account, as today.

## Anti-goals (failure even if it "works")

- Anything published outside the owner's rules (wrong hours, over quota, forbidden topic, answering a complaint).
- The kill switch not stopping the next shift.
- Page/TikTok tokens readable from the browser app, printed in public Actions logs, or committed to the public repo.
- Any monthly cost.

## Constraints

- Free tiers only: GitHub Actions (public repo), Supabase free (1 GB storage, 50 MB per file), Meta and TikTok developer
  apps (free).
- **Meta**: the owner creates his own Meta developer app. With the owner holding a role on the app, Standard Access is
  enough for his own pages (no App Review). Live mode needs a privacy-policy URL: we add `privacy.html` to the site.
  *Verify during build* that posts made in Live + Standard Access are publicly visible (Development-mode posts may be
  visible only to app roles).
- **Instagram** must be a Business/Creator account linked to the Facebook page. Publishing takes a public media URL
  (a Supabase signed URL works) and a create-container → publish step; reels need processing time (poll status).
- **TikTok**: an app that hasn't passed TikTok's audit can't publish publicly. We upload to the owner's TikTok inbox as a
  **draft**, and he taps publish in the TikTok app. Direct public posting is a later switch once audited. Access tokens
  last 24 h; refresh tokens last about a year, so refresh before each use.
- Worker runs on GitHub Actions: the existing `*/5` cron for chat + a new shift cron. GitHub can delay cron by minutes.
  Optional instant trigger (`setup/supabase-instant.sql`) also wakes the worker when a post is approved.
- Public repo: logs never contain captions, comments, tokens or request text.
- UI text in Egyptian Arabic, masculine address. RTL, dark theme, existing look.

## Approaches considered

**A. Worker publishes; a small Supabase Edge Function only handles "connect" (picked).**
The app's connect button opens the platform's login page; the platform redirects to a Supabase Edge Function that holds
the app secrets (Supabase function secrets), swaps the code for long-lived tokens and stores them where only the worker
account can read them. All publishing, comment handling and stats run in the existing GitHub worker.
Trade-off: one extra piece (the edge function) the owner deploys once by pasting code in the Supabase dashboard.
Gains: connect from the phone in a few taps, Meta page tokens that don't expire, TikTok refresh handled, secrets never in
the browser.

**B. Owner pastes tokens into GitHub Secrets by hand (no edge function).**
Less to build, but the owner has to generate tokens in Meta's Graph API Explorer, TikTok's 24 h tokens need a stored
refresh token anyway, and adding or reconnecting a page can't be done from the phone. Fragile for a non-developer.

**C. Third-party scheduler (Buffer etc.) on its free plan.**
Fast to connect, but the free plans cap channels and queued posts, have no comment handling, and their APIs are closed
to new developers. Rejected.

The owner handed the how to us. We go with **A**.

## Design

### What the owner sees

New tab **"صفحاتي"** (bottom nav):

```
صفحاتي
┌──────────────────────────────────────┐
│ 📘 فيسبوك  ·  Elite Academy   ✅ متربطة │
│ 📸 انستجرام · @elite.academy  ✅ متربطة │
│ 🎵 تيك توك  ·  [ اربط تيك توك ]        │
├──────────────────────────────────────┤
│ الفريق:  ● شغّال     [ وقّف الفريق ]      │
├──────────────────────────────────────┤
│ قواعد الصفحة  ▸                        │
│ سجل الشغل     ▸  (آخر 50 حاجة اتعملت)   │
│ مستني موافقتك  ▸  (2)                   │
└──────────────────────────────────────┘
```

**Rules ("قواعد الصفحة")**, one set per connected account (Facebook and Instagram can share one set via "نفس قواعد
فيسبوك"):

| Rule | Type | Enforced by |
|---|---|---|
| طريقة الشغل: ينزّلوا لوحدهم / يستأذنوني الأول / متوقف | choice | code |
| أقصى عدد بوستات في اليوم / في الأسبوع | numbers | code |
| أيام ومواعيد النزول (بتوقيت القاهرة) | days + time window | code |
| المواضيع المسموحة (أعمدة المحتوى) | list | team + reviewer |
| ممنوع خالص | list (e.g. أسعار، سياسة، منافسين) | team + reviewer |
| الأسلوب واللهجة | text | team + reviewer |
| الكومنتات: يردوا لوحدهم / يكتبوا رد وأنا أوافق / مايردوش | choice | code |
| حاجات لازم ترجعلي فيها | list (e.g. شكوى، استرجاع فلوس، سؤال عن السعر) | team (escalation) |
| استخدم التمبلت دايماً | toggle + chosen library files | team + reviewer |
| تعليمات زيادة | free text | team + reviewer |

Defaults when an account is first connected: mode "يستأذنوني الأول", 1 post/day, 5/week, 10:00–22:00, comments
"يكتبوا رد وأنا أوافق". The owner switches to auto when he trusts them.

**Chat**: a 📎 button next to the input. Picking files shows chips (name + thumbnail) above the input; send uploads them
first, then sends the message with the files attached. Each chip has "احفظ في مكتبة البراند".

**Brand tab**: new "ملفات البراند" section: grid of uploaded templates/logos/fonts with a short label and delete.

**Approval card** (assistant message in chat and in "مستني موافقتك"):

```
📸 بوست مقترح لانستجرام — الخميس 8:00 م
[ صورة المعاينة ]
الكابشن: ...
[ انشر دلوقتي ] [ جدول ] [ عدّل ] [ ارفض ]
```

"عدّل" opens the caption for editing, or sends a chat message to the team ("خلي الكابشن أقصر").

### How the team works (worker)

- **Chat requests (existing loop, every 5 min or instant)**: unchanged, plus attached files are downloaded into
  `WORK/input/<message-id>/` and listed in the planner and task prompts. If the request is a post for a connected
  account, the plan ends with a "publish" step that goes through the same gate as shifts (below).
- **Shift (new, every 2 hours, 08:00–24:00 Cairo)**: `node worker.mjs --shift`. For each connected account whose mode
  is not "متوقف" and the global switch is on:
  1. *Comments* (Facebook, Instagram): fetch comments since the last check. For each: escalation topic → message to the
     owner in chat, no reply. Otherwise reply (auto), or create a reply card (ask), per the rules.
  2. *Posting*: if now is inside a posting window, no post went out in this slot, and quotas allow: planner picks a
     topic from the allowed pillars (avoiding the last 14 days' topics and using the weekly stats), the team makes the
     post (using the brand library), the reviewer checks it against the rules.
- **The publish gate (one function, used by chat and shifts)**:
  - Code checks: global switch on, account mode, daily/weekly quota, time window. A failure here → nothing published;
    it becomes a card or is dropped with a log line.
  - Reviewer check: Claude returns `{pass, reasons}` against the soft rules. A failure → becomes an approval card with
    the reasons, never published automatically.
  - Mode "auto" + both checks pass → publish now (or at the chosen time); mode "ask" → approval card.
- **Approved cards**: the app sets the post to `approved` (or `scheduled` + time). The worker publishes it on its next
  tick, re-running the code checks except the quota.
- **Weekly (Sunday shift)**: pull stats for the last 7 days' posts, post a short summary in chat, keep it for the
  planner.
- **TikTok**: the post is uploaded to the TikTok inbox as a draft; the log/card says "مستنيك تنشره من تطبيق تيك توك".

### Data (Supabase, all RLS `to authenticated` unless noted)

- `social_accounts`: id, platform (facebook|instagram|tiktok), external_id, name, avatar, status, connected_at,
  rules jsonb, rules_from (account id or null), last_comment_check. Readable/writable by the app (no tokens here).
- Tokens: a table in a `private` schema (or a table with RLS allowing only the worker account), written only by the edge
  function and read only by the worker. The app session must not be able to read it.
- `posts`: id, account_id, caption, files jsonb, status (proposed|approved|scheduled|publishing|published|failed|
  rejected), scheduled_at, published_at, external_id, permalink, error, origin (chat|shift), message_id, review jsonb,
  created_at.
- `comment_replies`: id, account_id, comment_id, comment_text, reply_text, status (proposed|approved|sent|escalated|
  skipped), created_at.
- `activity`: id, account_id, kind, summary, link, created_at (the "سجل الشغل").
- `settings` row: team_enabled (the kill switch).
- Storage: new private bucket `uploads` (chat attachments under `chat/…`, brand library under `library/…`, 50 MB per
  file). Library index in `library_files` (path, label, type, created_at).
- Realtime on the new tables so cards/logs appear live.

### Connect flow

1. Owner taps "اربط فيسبوك وانستجرام" → app opens Facebook Login with the needed scopes (pages_show_list,
   pages_manage_posts, pages_read_engagement, pages_manage_engagement, instagram_basic, instagram_content_publish,
   instagram_manage_comments, business_management as needed), and a `state` tied to the logged-in Supabase user.
2. Facebook redirects to the edge function `social-auth`. It checks `state`, swaps the code for a long-lived user token,
   lists the pages (and linked Instagram accounts), stores page tokens, upserts `social_accounts`, and redirects back to
   the app's "صفحاتي" tab. If there are several pages, the app asks which ones to keep.
3. TikTok is the same with TikTok Login (scopes for video upload and basic stats). The edge function stores the access
   token and refresh token; the worker refreshes before use.
4. "افصل" removes tokens and the account row.

### Setup the owner does once (guide with links, `setup/SOCIAL-AR.md`)

- Meta developer app: create, add Facebook Login, set the redirect URL to the edge function, privacy URL
  `…/privacy.html`, switch to Live.
- TikTok developer app: create, add Login Kit + Content Posting, redirect URL, add his account as a sandbox/target user
  if needed.
- Supabase: run the new SQL file; create the edge function by pasting its code in the dashboard; set its secrets
  (Meta app id/secret, TikTok key/secret).
- GitHub: nothing new (worker already has its secrets).
- Optional but recommended: instant trigger, so approvals publish within a minute.

## Decided by the owner

- Team acts on its own inside limits he sets (not per-post approval by default for him; the default is "ask" until he
  switches it).
- Upload images/files/templates for the team.
- Facebook, Instagram, TikTok.
- Shifts make images and carousels only. Videos (reels, TikTok) only when he orders them in chat. So TikTok is not in
  the shift loop; it is used for chat orders.

## Calls we made (owner can change)

- Approach A (edge function for connect only).
- Default rules start in "ask" mode for safety.
- Shift every 2 hours, 08:00–24:00 Cairo.
- Reviewer failure always becomes a card, never an auto-post.
- New "صفحاتي" tab; library under the brand tab.
- TikTok via drafts until audited.

- **Pending cards in "ask" mode**: an unanswered card holds its slot (no new proposal for that slot) but doesn't count
  toward the quota until published. At most 3 open proposals per account; when that's reached shifts stop proposing
  posts (comments still handled). A card expires when its slot's day ends.
- **One idea, several accounts**: a post is one idea with one card and one approval, with a version per target account
  (Facebook and Instagram captions/sizes adapted). Schema: `posts` (the idea) + `post_targets` (one row per account,
  with its own status/external_id/permalink/error). Quotas count per account. A chat order with no platform named goes
  to every connected account whose mode isn't "متوقف".
- **The owner's own actions beat time/day limits**: when he taps "انشر دلوقتي", picks a time in "جدول", or orders a post
  in chat with a time, the time-window, day and quota checks are skipped. The account mode "متوقف" and the kill switch
  still block anything the team does on its own, but not his explicit approval.
- **Kill switch "وقّف الفريق"** stops everything the team does on its own: shifts, auto replies, auto publishing, and
  proposals. It does not block chat requests or posts/replies the owner already approved or scheduled himself.
- **Meta visibility check runs first in the build** (a one-post spike on his page). If Live + Standard Access posts
  aren't public, we stop and come back to the owner before building further.

## Left to the builder

- Exact Graph API / TikTok API versions and endpoints, polling for reels/video processing.
- Table/column names and the exact RLS mechanism for the token store.
- How "slot already used" is computed.
- UI details within the existing style.
- Test strategy: unit tests for the publish gate and rule checks (pure functions), fake Supabase/fake platform APIs in
  smoke tests, as the project already does.
