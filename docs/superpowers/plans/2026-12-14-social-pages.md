# Social Pages + Uploads Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The AI team connects to the owner's Facebook page, Instagram and TikTok and runs them inside rules he sets, and the owner can attach images/files/templates in chat and keep a brand library.

**Architecture:** Supabase holds new tables (accounts, rules, posts, targets, replies, activity, settings, library) and a private `uploads` bucket. A Supabase Edge Function (`social-auth`) does the OAuth code→token swap and writes tokens to a table only the worker account can read. The existing GitHub Actions worker gains: attachment download, brand-library sync, a publish gate, Meta/TikTok clients, a 2-hourly shift (comments + image/carousel proposals), and publishing of approved posts. The PWA gains a 📎 chat button, a brand-library grid, and a new "صفحاتي" tab.

**Tech Stack:** Vanilla ES modules PWA (no build), supabase-js 2.119.2 (vendored for the app, npm for the worker), Node 22 `node:test`, Deno (Supabase Edge Functions), Meta Graph API, TikTok Content Posting API v2, GitHub Actions, Playwright smoke tests.

**Spec:** `docs/superpowers/specs/2026-12-14-social-pages-design.md`

## Global Constraints

- Free tiers only. No new paid service.
- No secret in the browser app or the repo: app holds only public values (`SUPABASE_KEY` publishable, `META_APP_ID`, `TIKTOK_CLIENT_KEY`, `SOCIAL_AUTH_URL`). App secrets live in Supabase Edge Function secrets; page/TikTok tokens in `social_tokens`, readable only by the worker account.
- Worker logs never print captions, comments, request text or tokens (repo and Actions logs are public). Log ids and counts only.
- UI copy: Egyptian Arabic, masculine address, RTL, existing dark theme (#c8ff2e lime).
- Max file size 50 MB (Supabase free).
- Shifts: images and carousels only; videos/TikTok only from chat orders.
- Shift hours 08:00–24:00 Africa/Cairo, every 2 hours.
- Default rules on connect: mode `ask`, 1 post/day, 5/week, window 10:00–22:00, all days, comments `draft`.
- Max 3 open proposals per account; a proposal expires when its slot's Cairo day ends.
- Owner's explicit action (انشر دلوقتي / جدول / chat order with a time) skips window, day and quota checks; the kill switch and mode `off` block only what the team does on its own.
- Reviewer failure never auto-publishes; it becomes a card with reasons.
- Social features exist only in cloud mode; local mode hides them.
- Tests: `npm test` (root) and `cd worker && npm test` must stay green; smoke tests (`node tests/smoke-*.cjs`) green with no console errors.

## Review Focus

1. Cairo time and DST: the window/day check must use `Africa/Cairo`, not the runner's UTC. Pinned in Task 2 (`gate respects Cairo summer time`).
2. Expired Meta/TikTok token or revoked permission mid-publish: the target must end `failed` with a readable Arabic error, the account `status` = `needs_reconnect`, and other targets still publish. Pinned in Task 6 (`one failing target does not stop others`, `auth error marks account needs_reconnect`).
3. Worker restarts mid-publish (a target left `publishing`): next run must not double-post. Pinned in Task 6 (`stale publishing target is checked, not re-posted`).
4. Owner uploads a file over 50 MB or of an unknown type: refused in the app with a clear toast, nothing half-sent. Pinned in Task 10 (`uploadFile rejects > 50 MB`) and Task 11 smoke.
5. Kill switch flipped while a shift is running: no publish after the flip. Pinned in Task 8 (`kill switch read right before each publish`).

---

### Task 1: Database schema for social, uploads and library

**Files:**
- Create: `setup/supabase-social.sql`
- Create: `tests/sql/check-social.sh` (spins `postgres:16` in docker with minimal `auth`/`storage` stubs, applies `setup/supabase.sql`, `setup/supabase-chat.sql`, `setup/supabase-social.sql` twice, then runs assertions as `authenticated` with two JWT emails)

**Interfaces:**
- Produces tables (public, RLS on, `grant ... to authenticated`, `revoke all ... from anon`, added to `supabase_realtime`):
  - `settings(id int pk default 1 check (id=1), team_enabled bool not null default true, worker_email text not null default 'team@elite.app')`. One row inserted. Owner edits `worker_email` in the SQL before running if his worker email differs.
  - `social_accounts(id uuid pk default gen_random_uuid(), platform text check in ('facebook','instagram','tiktok'), external_id text not null, name text, avatar text, status text default 'connected' check in ('connected','needs_reconnect'), rules jsonb not null default '{}', rules_from uuid null references social_accounts on delete set null, last_comment_check timestamptz, connected_at timestamptz default now(), unique(platform, external_id))`
  - `social_tokens(account_id uuid pk references social_accounts on delete cascade, access_token text not null, refresh_token text, expires_at timestamptz, updated_at timestamptz default now())`. RLS: select/update only when `private.is_worker()`; no insert/delete policy for `authenticated` (edge function uses service role).
  - `social_connect(id uuid pk default gen_random_uuid(), platform text, created_by uuid default auth.uid(), created_at timestamptz default now())`, the OAuth `state`.
  - `posts(id uuid pk default gen_random_uuid(), origin text check in ('chat','shift'), message_id uuid null, title text, files jsonb default '[]', review jsonb, slot text, status text default 'proposed' check in ('proposed','approved','scheduled','done','rejected','expired'), scheduled_at timestamptz, explicit bool default false, created_at timestamptz default now())`
  - `post_targets(id uuid pk default gen_random_uuid(), post_id uuid references posts on delete cascade, account_id uuid references social_accounts on delete cascade, caption text not null, status text default 'pending' check in ('pending','publishing','published','failed','draft_sent'), external_id text, permalink text, error text, published_at timestamptz)`
  - `comment_replies(id uuid pk default gen_random_uuid(), account_id uuid references social_accounts on delete cascade, comment_id text not null, comment_text text, reply_text text, status text check in ('proposed','approved','sent','escalated','skipped','failed'), created_at timestamptz default now(), unique(account_id, comment_id))`
  - `activity(id bigserial pk, account_id uuid null, kind text, summary text, link text, created_at timestamptz default now())`
  - `library_files(path text pk, label text, type text, created_at timestamptz default now())`
  - `private.is_worker() returns bool security definer stable`: `select coalesce(auth.jwt()->>'email','') = (select worker_email from public.settings where id=1)`. `private` schema: no usage for anon/authenticated except execute on this function.
  - Storage: private bucket `uploads` (file_size_limit 52428800), policies on `storage.objects` for `authenticated`, `bucket_id = 'uploads'`: select, insert, delete.

- [ ] **Step 1: Write `tests/sql/check-social.sh` assertions** (psql `\set ON_ERROR_STOP` blocks; each expected failure wrapped in `DO $$ BEGIN ... EXCEPTION WHEN insufficient_privilege THEN ... END $$`):
  - as owner email: `select count(*) from social_tokens` → 0 rows visible even after a token row is inserted by superuser
  - as worker email (`team@elite.app`): same select → 1
  - as anon: `select * from posts` → permission denied
  - insert `post_targets` with status `'bogus'` → check violation
  - re-running all three SQL files → no error (idempotent)
- [ ] **Step 2: Run** `bash tests/sql/check-social.sh`. Expected: fails (file `setup/supabase-social.sql` missing).
- [ ] **Step 3: Write `setup/supabase-social.sql`** with the objects above, idempotent (`create ... if not exists`, `drop policy if exists`, `on conflict do nothing`), Arabic comments at the top telling the owner to change `team@elite.app` if needed.
- [ ] **Step 4: Run** `bash tests/sql/check-social.sh`. Expected: `ALL SQL CHECKS PASSED`.
- [ ] **Step 5: Commit** `git add setup/supabase-social.sql tests/sql/check-social.sh && git commit -m "Social: database schema"`

### Task 2: Rules and the publish gate (pure)

**Files:**
- Create: `worker/social/rules.mjs`
- Test: `worker/social/rules.test.mjs`
- Modify: `worker/package.json` (test script: `node --test *.test.mjs social/*.test.mjs`)

**Interfaces:**
- Produces:
  - `DEFAULT_RULES`: `{ mode:'ask', perDay:1, perWeek:5, days:[0,1,2,3,4,5,6], from:'10:00', to:'22:00', pillars:[], forbidden:[], tone:'', comments:'draft', escalate:['شكوى','استرجاع فلوس','سؤال عن السعر'], useTemplates:false, templates:[], extra:'' }` (days: 0 = Sunday)
  - `normalizeRules(raw: object) -> Rules` (fills defaults, clamps perDay 0–10, perWeek 0–50, validates `HH:MM`, mode ∈ `auto|ask|off`, comments ∈ `auto|draft|off`)
  - `effectiveRules(account, accountsById) -> Rules` (follows `rules_from` one level)
  - `cairoNow(date: Date) -> { day:number, minutes:number, dateKey:'YYYY-MM-DD', weekKey:'YYYY-MM-DD' (Sunday start) }` via `Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',...})`
  - `slotKey(rules, date) -> string|null`: `${dateKey}#${n}` where the window is split into `perDay` equal slots and `n` is the current slot; null outside window/day
  - `gate({ rules, teamEnabled, counts:{day:number, week:number}, date, explicit }) -> { ok:boolean, reason:string }`. Reasons (Arabic, exact): `'الفريق متوقف'`, `'الصفحة متوقفة'`, `'برة مواعيد النزول'`, `'وصلنا الحد اليومي'`, `'وصلنا الحد الأسبوعي'`. With `explicit:true` only nothing blocks (owner action), returning `{ok:true, reason:''}`.
  - `shiftHours(date) -> boolean` (08:00 ≤ Cairo time < 24:00)

- [ ] **Step 1: Write failing tests** in `worker/social/rules.test.mjs`:
  - `normalizeRules fills defaults and clamps`: `normalizeRules({perDay:99, mode:'x', from:'25:00'})` → `perDay 10`, `mode 'ask'`, `from '10:00'`
  - `effectiveRules follows rules_from`: IG account with `rules_from: fb.id` gets fb's rules
  - `gate blocks when team disabled`: `{teamEnabled:false}` → `{ok:false, reason:'الفريق متوقف'}`
  - `gate blocks mode off`, `gate blocks outside window` (2026-12-14T07:00Z = 09:00 Cairo, window 10–22), `gate blocks daily and weekly quota`
  - `gate allows explicit owner action at 23:00 over quota` → ok
  - `gate respects Cairo summer time`: `2026-07-01T19:30:00Z` → Cairo 22:30 (UTC+3) → blocked for window to 22:00; `2026-12-01T19:30:00Z` → 21:30 → allowed
  - `slotKey splits window into perDay slots`: perDay 2, window 10–22, 15:59 Cairo → `#0`, 16:00 → `#1`
  - `shiftHours` false at 01:00 Cairo, true at 08:00
- [ ] **Step 2: Run** `cd worker && node --test social/rules.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `worker/social/rules.mjs` with the signatures above.
- [ ] **Step 4: Run** `cd worker && npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `git add worker/social/rules.* worker/package.json && git commit -m "Social: rules and publish gate"`

### Task 3: Connect edge function (`social-auth`)

**Files:**
- Create: `supabase/functions/social-auth/logic.js` (pure, plain JS so Node can test it)
- Create: `supabase/functions/social-auth/index.ts` (Deno handler; imports `./logic.js`, `npm:@supabase/supabase-js@2.119.2`)
- Test: `tests/social-auth.test.mjs`

**Interfaces:**
- Edge secrets (names, exact): `META_APP_ID`, `META_APP_SECRET`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `APP_URL` (e.g. `https://osamaeldegwy37-cpu.github.io/Elite-academy-/`). `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase.
- Route: `GET /functions/v1/social-auth?platform=meta|tiktok&code=…&state=…` (the redirect URI registered on both platforms is `${SUPABASE_URL}/functions/v1/social-auth?platform=meta` / `…=tiktok`). Function deployed with "Verify JWT" **off** (platforms call it without a Supabase JWT).
- `logic.js` produces:
  - `META_SCOPES` = `'pages_show_list,pages_read_engagement,pages_manage_posts,pages_manage_engagement,pages_read_user_content,read_insights,instagram_basic,instagram_content_publish,instagram_manage_comments,instagram_manage_insights,business_management'`
  - `TIKTOK_SCOPES` = `'user.info.basic,video.upload'`
  - `stateValid(row, now: Date) -> boolean` (row exists and is under 10 minutes old)
  - `metaAccountsFromPages(pagesJson) -> Array<{platform, external_id, name, avatar, token}>` (one facebook row per page using the page `access_token`; one instagram row per `instagram_business_account` using the same page token)
  - `tiktokAccount(tokenJson, userJson, now) -> {platform:'tiktok', external_id: open_id, name: display_name, avatar: avatar_url, token, refresh_token, expires_at}`
  - `backUrl(appUrl, ok: boolean, msg: string) -> string` → `${appUrl}#pages?connected=1` or `#pages?error=<encoded msg>`
- Handler flow: check `state` row in `social_connect` (delete it after); meta: `oauth/access_token` code swap → `fb_exchange_token` long-lived → `me/accounts?fields=id,name,access_token,picture,instagram_business_account{id,username,profile_picture_url}` → upsert `social_accounts` (rules = `DEFAULT_RULES` copy, IG `rules_from` = its page) and `social_tokens`; tiktok: `https://open.tiktokapis.com/v2/oauth/token/` → `v2/user/info/?fields=open_id,display_name,avatar_url` → upsert. Insert an `activity` row `kind:'connect'`. Always 302 to `backUrl`.

- [ ] **Step 1: Write failing tests** (`tests/social-auth.test.mjs`): `stateValid` true at 9 min, false at 11 min and for null; `metaAccountsFromPages` on a sample with 2 pages (one with IG) → 3 rows, IG row carries the page token; `tiktokAccount` sets `expires_at = now + expires_in s`; `backUrl` encodes Arabic error.
- [ ] **Step 2: Run** `node --test tests/social-auth.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `logic.js` then `index.ts` (Graph API version constant `v21.0` in one place).
- [ ] **Step 4: Run** `npm test`. Expected: pass. (`index.ts` is verified live in Task 13's owner checklist; this container can't reach Meta/TikTok.)
- [ ] **Step 5: Commit** `git add supabase tests/social-auth.test.mjs && git commit -m "Social: connect edge function"`

### Task 4: Meta client (Facebook + Instagram)

**Files:**
- Create: `worker/social/meta.mjs`
- Test: `worker/social/meta.test.mjs`

**Interfaces:**
- Produces `makeMeta({ fetch, version = 'v21.0', sleep })` returning:
  - `publishFacebook({ pageId, token, caption, imageUrls: string[] }) -> { id, permalink }`: 0 images → `POST /{pageId}/feed`; 1 → `POST /{pageId}/photos` (url, caption); 2–10 → each `photos` with `published=false`, then `/feed` with `attached_media`.
  - `publishInstagram({ igId, token, caption, imageUrls }) -> { id, permalink }`: 1 image → `/{igId}/media` (image_url, caption) then `/media_publish`; 2–10 → child containers `is_carousel_item=true`, then `media_type=CAROUSEL` container, then publish; poll container `status_code` until `FINISHED` (max 10 tries, `sleep(3000)`); video (`videoUrl`) → `media_type=REELS`, same polling (max 40).
  - `listComments({ platform, objectId, token, since: Date }) -> Array<{ id, text, from, created }>` (FB: page `published_posts` of last 14 days → `comments`; IG: `/{igId}/media?fields=comments{id,text,username,timestamp}`), filtered `created > since`, excluding the page's own comments.
  - `reply({ platform, commentId, token, text }) -> { id }` (FB `/{commentId}/comments`, IG `/{commentId}/replies`)
  - `insights({ platform, objectId, token, since }) -> Array<{ id, permalink, reach, likes, comments }>`
  - Errors: throws `MetaError { code, message, isAuth }` where `isAuth` = Graph error code 190 or 10 or 200-range permission errors.

- [ ] **Step 1: Write failing tests** with a fake `fetch` recording calls: `facebook carousel uploads unpublished photos then one feed post` (3 urls → 3 photo calls with `published=false` + 1 feed call with 3 `attached_media`); `instagram carousel creates children, parent, waits FINISHED, publishes`; `instagram poll gives up after 10 tries with Arabic error`; `token error 190 → isAuth true`; `listComments drops own and old comments`.
- [ ] **Step 2: Run** `cd worker && node --test social/meta.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `meta.mjs` (form-encoded POST bodies, `access_token` in body, never logged).
- [ ] **Step 4: Run** `cd worker && npm test`. Expected: pass.
- [ ] **Step 5: Commit** `git add worker/social/meta.* && git commit -m "Social: Meta client"`

### Task 5: TikTok client

**Files:**
- Create: `worker/social/tiktok.mjs`
- Test: `worker/social/tiktok.test.mjs`

**Interfaces:**
- Produces `makeTikTok({ fetch, clientKey, clientSecret })` returning:
  - `ensureToken(tokenRow, now) -> { access_token, refresh_token, expires_at, changed:boolean }`: refreshes via `v2/oauth/token/` (`grant_type=refresh_token`) when under 10 minutes left.
  - `uploadDraft({ token, videoBuffer: Buffer }) -> { publish_id }`: `POST v2/post/publish/inbox/video/init/` with `source_info: { source:'FILE_UPLOAD', video_size, chunk_size: video_size, total_chunk_count: 1 }` then `PUT upload_url` with `Content-Range: bytes 0-{n-1}/{n}`, `Content-Type: video/mp4`.
  - Errors: `TikTokError { code, message, isAuth }` (`isAuth` for `access_token_invalid`, `scope_not_authorized`).
- Worker env: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` as new GitHub secrets (needed for refresh).

- [ ] **Step 1: Write failing tests**: `refresh when 5 min left`, `no refresh when 2 h left`, `upload sends init then single PUT with correct Content-Range`, `invalid token → isAuth`.
- [ ] **Step 2: Run** `cd worker && node --test social/tiktok.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `tiktok.mjs`.
- [ ] **Step 4: Run** `cd worker && npm test`. Expected: pass.
- [ ] **Step 5: Commit** `git add worker/social/tiktok.* && git commit -m "Social: TikTok client"`

### Task 6: Publisher (approved posts → platforms)

**Files:**
- Create: `worker/social/publish.mjs`
- Test: `worker/social/publish.test.mjs` (extends the in-memory fake DB pattern from `worker/core.test.mjs`; move `fakeDb` to `worker/test-helpers.mjs` and add `in`, `lte`, `gte`, `neq`, `delete`, `upsert`, `storage.createSignedUrl`, `storage.download`)

**Interfaces:**
- Consumes: `gate`, `effectiveRules`, `cairoNow` (Task 2); `makeMeta` (Task 4); `makeTikTok` (Task 5).
- Produces `makePublisher({ sb, meta, tiktok, now = () => new Date(), log })` returning:
  - `duePosts() -> post[]`: posts with status `approved`, or `scheduled` with `scheduled_at <= now`.
  - `publishPost(post) -> { published:number, failed:number }`: for each target with status `pending` (and `publishing` older than 15 min → **check** via the platform for a post with the same caption from the last hour; if found mark `published`, else retry once): re-check `gate` with `explicit: post.explicit || post.origin==='chat'` plus counts from `post_targets` published today/this week for that account (skip quota when explicit); signed URLs (1 h) for `post.files` images from their `bucket` (default `outputs`); call the platform; on success set target `published` (`draft_sent` for TikTok) + `permalink` + `activity` row (`kind:'post'`, summary = post title, link = permalink); on `isAuth` set target `failed`, error `'الربط اتقطع — اربط الصفحة تاني من صفحاتي'`, account `status:'needs_reconnect'`; other errors → `failed` with the error message (Arabic prefix `'النشر فشل: '`). When no target is left `pending`/`publishing`, post status → `done`.
  - `readToken(accountId)`: from `social_tokens` (TikTok: through `ensureToken`, write back when `changed`).
  - Instagram rule: if a post has more than 10 images, use the first 10. TikTok target on a post with no video → `failed`, `'تيك توك محتاج فيديو'`.

- [ ] **Step 1: Write failing tests**: `approved post publishes to fb and ig and logs activity`; `one failing target does not stop others`; `auth error marks account needs_reconnect`; `scheduled post in the future is not due`; `stale publishing target is checked, not re-posted` (fake meta returns a recent matching post → no publish call); `team disabled blocks shift post but not owner-approved explicit post`; `tiktok target uploads draft and sets draft_sent`.
- [ ] **Step 2: Run** `cd worker && node --test social/publish.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `publish.mjs` (and `test-helpers.mjs`; update `core.test.mjs` import).
- [ ] **Step 4: Run** `cd worker && npm test`. Expected: pass.
- [ ] **Step 5: Commit** `git add worker && git commit -m "Social: publisher"`

### Task 7: Attachments, brand library, chat-ordered posts

**Files:**
- Modify: `worker/lib.mjs`, `worker/core.mjs`
- Create: `worker/social/review.mjs`
- Test: `worker/lib.test.mjs`, `worker/core.test.mjs`, `worker/social/review.test.mjs`

**Interfaces:**
- Consumes: `effectiveRules` (Task 2).
- Produces:
  - `buildPlanPrompt(request, profile, { files: string[], library: Array<{label,path}>, accounts: Array<{id,platform,name}> })`: adds an attachments section (local paths), the library section (`brand/library/<file>` + label), and the connected accounts. The JSON shape gains an optional `"publish": { "accounts": ["<id>"|"all"], "at": "<ISO>"|null, "direct": boolean }`. `direct` only when the owner explicitly said publish without showing him.
  - `parsePlan(text)` also returns `publish: { accounts: string[], at: string|null, direct: boolean } | null` (unknown ids dropped; `"all"` kept as-is).
  - `buildTaskPrompt(task, { outDir, previous, files, library })` lists attachments and library paths, plus the line `لو في تمبلت من صاحب الشركة، امشي عليه في التصميم.`
  - `buildPackPrompt(results, files, accounts) -> string` and `parsePack(text) -> { title, captions: { [accountId]: string }, files: string[] }`: one Claude call (json) that writes the final caption per account and picks which produced files go in the post.
  - `buildReviewPrompt(post: {captions, fileNames}, rules) -> string` and `parseReview(text) -> { pass:boolean, reasons:string[] }` (unparseable → `{pass:false, reasons:['المراجعة ما رجعتش نتيجة واضحة']}`).
  - core: before planning, download `msg.files` (bucket `uploads`) into `WORK/input/<msg.id>/`; sync every `library_files` path into `WORK/brand/library/` (skip files already present with the same size). After tasks, if `plan.publish`: pack → review → insert `posts` (`origin:'chat'`, `explicit:true`, `scheduled_at: at`, `status: direct && review.pass ? (at ? 'scheduled' : 'approved') : 'proposed'`, files = uploaded outputs chosen by pack, each `{path,name,type,bucket:'outputs'}`) + one `post_targets` per account → assistant message with `content` = `'📝 جهزت البوست — راجعه في صفحاتي أو من الكارت ده'` with `post_id`.
- Modify `setup/supabase-social.sql` (Task 1 file): `alter table messages add column if not exists post_id uuid`.

- [ ] **Step 1: Write failing tests**: `parsePlan reads publish block and drops unknown accounts`; `buildTaskPrompt lists attachments and template line`; `parseReview handles garbage`; core: `attachments are downloaded before planning and listed in the plan prompt`; `chat order with publish creates proposed post with targets per account`; `direct order that passes review becomes approved`; `direct order failing review stays proposed with reasons`.
- [ ] **Step 2: Run** `cd worker && npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the changes.
- [ ] **Step 4: Run** `cd worker && npm test`. Expected: pass.
- [ ] **Step 5: Commit** `git add worker setup/supabase-social.sql && git commit -m "Social: attachments, library, chat-ordered posts"`

### Task 8: Shift (comments + image/carousel proposals + weekly stats)

**Files:**
- Create: `worker/social/shift.mjs`
- Test: `worker/social/shift.test.mjs`

**Interfaces:**
- Consumes: Tasks 2, 4, 6, 7 (`makePublisher`, `buildReviewPrompt`, `parseReview`, `buildPackPrompt`).
- Produces `makeShift({ sb, meta, publisher, runClaude, WORK, now, log })` → `run() -> { replies:number, proposals:number, published:number }`:
  1. Return early (all zero) if `!shiftHours(now())`.
  2. Expire `proposed` posts whose `slot` date is before today (Cairo) → `expired`.
  3. Read `settings.team_enabled` **right before each publish/reply** (Review Focus 5).
  4. Comments, per facebook/instagram account with `effectiveRules.comments !== 'off'` and team enabled: `listComments` since `last_comment_check` (first run: last 24 h); one Claude json call per batch → `[{ comment_id, action:'reply'|'escalate'|'skip', text }]` (prompt includes tone, forbidden, escalate list). `escalate` → `comment_replies.status='escalated'` + assistant message `'⚠️ كومنت محتاج ردك: …'` (comment text only in the DB/message, never in logs); `reply` + rules `auto` → send, `sent`; `reply` + `draft` → `proposed`. Then update `last_comment_check`.
  5. Proposals, per facebook/instagram account (TikTok skipped: videos are chat-only) where `gate({explicit:false})` passes, `slotKey` not already used by a post targeting this account, and open proposals for it < 3: run the team with a fixed plan (writer → designer, images/carousel only, prompt includes pillars, last 14 days' post titles to avoid, latest weekly summary, templates when `useTemplates`), pack, review. Accounts sharing rules (`rules_from`) get one post with a target each. Mode `auto` + review pass → `approved` then `publisher.publishPost`; otherwise `proposed` + assistant card message.
  6. Sunday, first shift after 08:00 Cairo: `insights` for the last 7 days → assistant message `'📊 ملخص الأسبوع'` + store it in `activity` (`kind:'weekly'`) for the planner.
- Approved replies: `publisher` also sends `comment_replies` with status `approved` (add `sendApprovedReplies()` to Task 6's publisher here, tested here).

- [ ] **Step 1: Write failing tests**: `no work outside shift hours`; `kill switch read right before each publish` (switch flipped by fake runClaude mid-run → nothing published); `escalated comment notifies owner and is not answered`; `draft mode proposes reply, auto mode sends`; `ask mode makes a proposal card, auto + pass publishes`; `no new proposal while slot used or 3 open`; `old proposals expire`; `fb+ig sharing rules get one post with two targets`; `tiktok never gets a shift post`; `weekly summary only on Sunday`.
- [ ] **Step 2: Run** `cd worker && node --test social/shift.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `shift.mjs` and `sendApprovedReplies`.
- [ ] **Step 4: Run** `cd worker && npm test`. Expected: pass.
- [ ] **Step 5: Commit** `git add worker && git commit -m "Social: shifts"`

### Task 9: Worker entry and workflow

**Files:**
- Modify: `worker/worker.mjs`, `.github/workflows/team.yml`, `setup/supabase-instant.sql`

**Interfaces:**
- Consumes: `makePublisher`, `makeShift`, `makeMeta`, `makeTikTok`.
- `node worker.mjs --check` prints `pending=true` when there is a new user message **or** a due post **or** an approved reply. `--once` loop per tick: `worker.tick()`, then `publisher.duePosts()` → `publishPost`, then `sendApprovedReplies()`. New `--shift`: runs `shift.run()` then the same publishing pass.
- Workflow: add `schedule: - cron: '7 */2 * * *'` (shift; minute 7 avoids the top-of-hour rush). Steps decide mode with `github.event.schedule == '7 */2 * * *'` → `--shift` and always prepare the team; otherwise current behavior. Add env `TIKTOK_CLIENT_KEY: ${{ secrets.TIKTOK_CLIENT_KEY }}`, `TIKTOK_CLIENT_SECRET: ${{ secrets.TIKTOK_CLIENT_SECRET }}`.
- `supabase-instant.sql`: also fire `notify_worker` on `posts` update to `approved`/`scheduled` and on `comment_replies` update to `approved`.

- [ ] **Step 1: Write failing test** in `worker/core.test.mjs`: `check is pending when a post is approved` (call the exported `isPending(sb, now)`; move the check query from `worker.mjs` into `core.mjs` as `isPending`).
- [ ] **Step 2: Run** `cd worker && npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** `isPending`, flags, workflow, instant SQL.
- [ ] **Step 4: Run** `cd worker && npm test` and `bash tests/sql/check-social.sh`. Expected: pass. Also `node -e "require('yaml')"`-free check: `python3 -c "import yaml,sys;yaml.safe_load(open('.github/workflows/team.yml'))"` → no error.
- [ ] **Step 5: Commit** `git add worker .github setup && git commit -m "Social: worker modes and workflow"`

### Task 10: App backend API (cloud.js)

**Files:**
- Modify: `js/cloud.js`, `js/local.js` (stubs returning empty/false), `js/config.js` (add `META_APP_ID = ''`, `TIKTOK_CLIENT_KEY = ''`, `SOCIAL_AUTH_URL = ''` with Arabic comment), `tests/cloud.test.mjs`

**Interfaces:**
- Produces on the cloud backend (local backend: same names, `social:false`):
  - `social: true`
  - `uploadFile(file: File|Blob&{name,type,size}, folder: 'chat'|'library') -> { path, name, type, bucket:'uploads' }`. Throws `Error('الملف أكبر من 50 ميجا')` when `size > 52428800`. Path: `${folder}/${crypto.randomUUID()}/${safe name}`.
  - `sendMessage(text, files = [])`. Text may be empty when files exist; message content then `'📎 ملفات مرفقة'`.
  - `fileUrl(path, bucket = 'outputs')`.
  - `listLibrary()`, `addLibrary({path,label,type})`, `removeLibrary(path)` (deletes row + storage object).
  - `listAccounts()`, `saveRules(accountId, rules, rulesFrom = null)`, `disconnect(accountId)`.
  - `startConnect(platform: 'meta'|'tiktok') -> stateId` (insert `social_connect`, return id).
  - `listPosts()` (posts with nested `post_targets`, newest first, limit 50), `approvePost(id, scheduledAt = null)` (status `approved`, or `scheduled` + time; sets `explicit:true`), `rejectPost(id)`, `editCaption(targetId, caption)`.
  - `listReplies()` (proposed/escalated, newest first), `approveReply(id, text)`, `skipReply(id)`.
  - `listActivity()` (limit 50), `getSettings()`, `setTeamEnabled(on: boolean)`.
  - `subscribe` adds `posts`, `post_targets`, `comment_replies`, `activity`, `social_accounts`, `settings`, `library_files`.
- Message rows gain `postId` (`r.post_id`).

- [ ] **Step 1: Write failing tests** in `tests/cloud.test.mjs`: `uploadFile rejects > 50 MB` (no storage call made); `uploadFile stores under chat/<uuid>/`; `sendMessage with files only uses placeholder text and files array`; `approvePost with time sets scheduled and explicit`; `startConnect returns inserted id`; `fileUrl uses given bucket`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: pass.
- [ ] **Step 5: Commit** `git add js tests && git commit -m "Social: app backend API"`

### Task 11: Chat attachments and brand library UI

**Files:**
- Modify: `index.html`, `css/style.css`, `js/app.js`, `tests/smoke-cloud.cjs`, `sw.js` (cache `ai-company-v6`)

**Interfaces:**
- Consumes: Task 10 API.
- Chat: a 📎 `<button id="chatAttach">` + hidden `<input type="file" id="chatFiles" multiple accept="image/*,video/*,application/pdf,.zip,.psd,.ai,.fig,.ttf,.otf">`; chips row `#chatChips` above the input (thumbnail for images, name otherwise, ✕ remove, "⭐ مكتبة" toggle = also save to library). Send: upload all, then `sendMessage(text, files)`; while uploading the send button shows `جاري الرفع…`; any upload error → toast with the error, nothing sent, chips kept.
- Messages render user-attached files with `fileUrl(path, f.bucket)`.
- Brand tab: section `<section id="library">` "ملفات البراند": grid of items (thumbnail/name, label, 🗑️), "+ ضيف ملف" (prompts for a short label after picking).

- [ ] **Step 1: Extend `tests/smoke-cloud.cjs`** (fake Supabase in the page): attach a 1 KB PNG → chip visible → send → fake DB has a message with one file in bucket `uploads`; attach a fake 60 MB file (`Object.defineProperty(file,'size',…)`) → toast `الملف أكبر من 50 ميجا` and no message; add a library file with label `تمبلت بوست` → appears in grid.
- [ ] **Step 2: Run** `node tests/smoke-cloud.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node tests/smoke-cloud.cjs && node tests/smoke-login.cjs && npm test`. Expected: pass, no console errors.
- [ ] **Step 5: Commit** `git add index.html css js tests sw.js && git commit -m "Social: chat attachments and brand library"`

### Task 12: "صفحاتي" tab

**Files:**
- Create: `js/social.js` (pure helpers)
- Modify: `index.html`, `css/style.css`, `js/app.js`, `tests/logic.test.mjs`, `tests/smoke-cloud.cjs`

**Interfaces:**
- Consumes: Task 10 API; `DEFAULT_RULES`/`normalizeRules` shape from Task 2 (duplicate the defaults in `js/social.js` as `DEFAULT_RULES`; a test asserts both are deep-equal by importing `../worker/social/rules.mjs`).
- `js/social.js` produces: `metaLoginUrl({ appId, redirect, state })` (`https://www.facebook.com/v21.0/dialog/oauth?client_id=…&redirect_uri=…&state=…&scope=<META_SCOPES>&response_type=code`), `tiktokLoginUrl({ clientKey, redirect, state })` (`https://www.tiktok.com/v2/auth/authorize/?client_key=…&scope=user.info.basic,video.upload&response_type=code&redirect_uri=…&state=…`), `rulesToForm(rules)`, `formToRules(formData) -> Rules`, `postCardHtml(post, accountsById)`, `statusLabel(target)` (Arabic: `منشور ✓`, `مستني موافقتك`, `متجدول`, `فشل: …`, `مسودة على تيك توك — انشره من التطبيق`).
- Tab `pages` (nav label `صفحاتي`, hidden in local mode). Sections: accounts list (name, platform icon, status; `needs_reconnect` shows `اربط تاني`; `افصل`), connect buttons (disabled with hint `محتاج إعداد — شوف الدليل` when `META_APP_ID`/`TIKTOK_CLIENT_KEY`/`SOCIAL_AUTH_URL` empty), team switch `#teamToggle` (`● شغّال` / `⏸ متوقف`, confirm dialog before stopping), `مستني موافقتك` (post cards with انشر دلوقتي / جدول (datetime-local, Cairo) / عدّل / ارفض; reply cards with editable text + ابعت / تجاهل; escalated comments), rules form per account (fields from spec table; IG shows `نفس قواعد فيسبوك` checkbox), `سجل الشغل` (activity with links).
- On load with `#pages?connected=1` → toast `اتربطت ✓`; `#pages?error=…` → toast with message.
- Chat messages with `postId` show a `افتح الكارت` button that switches to the tab and scrolls to the card.

- [ ] **Step 1: Write failing tests**: `tests/logic.test.mjs`: `metaLoginUrl encodes redirect and scopes`, `formToRules(rulesToForm(DEFAULT_RULES)) deep-equals DEFAULT_RULES`, `app and worker defaults match`; smoke: with fake accounts/posts → tab shows 2 accounts, approving a card sets `status:'approved'` in fake DB, scheduling sets `scheduled` + time, stop-team confirm sets `team_enabled:false`, saving rules with `perDay=3` persists, `#pages?connected=1` shows toast.
- [ ] **Step 2: Run** `npm test && node tests/smoke-cloud.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && node tests/smoke-cloud.cjs && node tests/smoke-login.cjs`. Expected: pass, no console errors. Take a 390×844 screenshot of the tab (deviceScaleFactor 1) and look at it.
- [ ] **Step 5: Commit** `git add js index.html css tests && git commit -m "Social: pages tab"`

### Task 13: Privacy page, owner guide, final verification

**Files:**
- Create: `privacy.html` (Arabic + English, plain: what is stored, that it's the owner's own tool, contact = the GitHub repo issues page), `setup/SOCIAL-AR.md`
- Modify: `setup/CHAT-AR.md` (link to the new guide), `sw.js` (precache `privacy.html` not needed; leave)

**Interfaces:**
- `setup/SOCIAL-AR.md`: numbered steps, each with a direct link, masculine Egyptian Arabic:
  1. Run `setup/supabase-social.sql` (raw link on `main`) in `https://supabase.com/dashboard/project/_/sql/new` (edit the worker email line first if needed).
  2. Create the edge function `social-auth` in `https://supabase.com/dashboard/project/_/functions` (paste `logic.js` + `index.ts`, turn off "Verify JWT"), set its secrets.
  3. Convert Instagram to professional and link it to the page (Instagram app → Settings → Account type).
  4. Meta app at `https://developers.facebook.com/apps/creation/`: use case "Manage everything on your Page", add Facebook Login for Business, redirect URI, privacy URL `https://osamaeldegwy37-cpu.github.io/Elite-academy-/privacy.html`, switch to Live.
  5. TikTok app at `https://developers.tiktok.com/apps/`: Login Kit + Content Posting API, redirect URI, sandbox target user = his account.
  6. Put `META_APP_ID`, `TIKTOK_CLIENT_KEY`, `SOCIAL_AUTH_URL` in `js/config.js` (edit link) and add GitHub secrets `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` (`…/settings/secrets/actions/new`).
  7. Open صفحاتي → اربط → approve the first card → **visibility check**: open the post from another account / logged out. If it isn't visible, stop and tell us (spec: come back to the owner).

- [ ] **Step 1: Write** `privacy.html` and `setup/SOCIAL-AR.md`.
- [ ] **Step 2: Run everything:** `npm test && (cd worker && npm test) && bash tests/sql/check-social.sh && node tests/smoke-cloud.cjs && node tests/smoke-login.cjs`. Expected: all pass.
- [ ] **Step 3: Grep for leaks:** `git grep -nE "sk-ant|service_role|APP_SECRET\s*=|CLIENT_SECRET\s*=" -- ':!setup/*.md' ':!docs'` → no hits with values.
- [ ] **Step 4: Commit and push** `git add -A && git commit -m "Social: privacy page and owner guide" && git push origin claude/charming-thompson-peggsc`, then fast-forward `main` (owner approved `main` as the live branch).
