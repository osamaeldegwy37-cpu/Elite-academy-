-- صفحات السوشيال + رفع الملفات + مكتبة البراند لـ "مكتب الشركة"
-- شغّله بعد supabase.sql وsupabase-chat.sql. ينفع يتشغل أكتر من مرة.
-- مهم: لو إيميل الموظف الآلي مش team@elite.app غيّره في السطر اللي فيه 'team@elite.app' تحت قبل ما تشغّل.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- الإعدادات: زرار "وقّف الفريق"
create table if not exists public.settings (
  id           int primary key default 1 check (id = 1),
  team_enabled boolean not null default true
);
alter table public.settings drop column if exists worker_email;
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- إيميل الموظف الآلي: في مكان التطبيق مايقدرش يوصله ولا يغيّره
create table if not exists private.config (
  id           int primary key default 1 check (id = 1),
  worker_email text not null
);
revoke all on private.config from public, anon, authenticated;
insert into private.config (id, worker_email) values (1, 'team@elite.app')
  on conflict (id) do update set worker_email = excluded.worker_email;

-- هل اللي داخل دلوقتي هو الموظف الآلي؟
create or replace function private.is_worker() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'email', '') = (select c.worker_email from private.config c where c.id = 1)
$$;
grant usage on schema private to authenticated;
revoke all on function private.is_worker() from public, anon;
grant execute on function private.is_worker() to authenticated;

-- الصفحات المتربطة (من غير التوكنات)
create table if not exists public.social_accounts (
  id                 uuid primary key default gen_random_uuid(),
  platform           text not null check (platform in ('facebook', 'instagram', 'tiktok')),
  external_id        text not null,
  name               text,
  avatar             text,
  status             text not null default 'connected' check (status in ('connected', 'needs_reconnect')),
  rules              jsonb not null default '{}',
  rules_from         uuid references public.social_accounts (id) on delete set null,
  last_comment_check timestamptz,
  connected_at       timestamptz not null default now(),
  unique (platform, external_id)
);

-- التوكنات: الموظف الآلي بس يقدر يقراها (بتتكتب من دالة الربط بصلاحية السيرفر)
create table if not exists public.social_tokens (
  account_id    uuid primary key references public.social_accounts (id) on delete cascade,
  access_token  text not null,
  refresh_token text,
  expires_at    timestamptz,
  updated_at    timestamptz not null default now()
);

-- طلبات الربط (state بتاع تسجيل الدخول)
create table if not exists public.social_connect (
  id         uuid primary key default gen_random_uuid(),
  platform   text not null check (platform in ('meta', 'tiktok')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- البوستات: الفكرة الواحدة + نسخة لكل صفحة
create table if not exists public.posts (
  id           uuid primary key default gen_random_uuid(),
  origin       text not null check (origin in ('chat', 'shift')),
  message_id   uuid,
  title        text,
  files        jsonb not null default '[]',
  review       jsonb,
  slot         text,
  status       text not null default 'proposed' check (status in ('proposed', 'approved', 'scheduled', 'done', 'rejected', 'expired')),
  scheduled_at timestamptz,
  explicit     boolean not null default false,
  created_at   timestamptz not null default now()
);
create table if not exists public.post_targets (
  id           uuid primary key default gen_random_uuid(),
  post_id      uuid not null references public.posts (id) on delete cascade,
  account_id   uuid not null references public.social_accounts (id) on delete cascade,
  caption      text not null,
  status       text not null default 'pending' check (status in ('pending', 'publishing', 'published', 'failed', 'draft_sent')),
  external_id  text,
  permalink    text,
  error        text,
  published_at timestamptz
);
create index if not exists post_targets_post on public.post_targets (post_id);

-- الردود على الكومنتات
create table if not exists public.comment_replies (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references public.social_accounts (id) on delete cascade,
  comment_id   text not null,
  comment_text text,
  reply_text   text,
  status       text not null check (status in ('proposed', 'approved', 'sent', 'escalated', 'skipped', 'failed')),
  created_at   timestamptz not null default now(),
  unique (account_id, comment_id)
);

-- سجل الشغل
create table if not exists public.activity (
  id         bigserial primary key,
  account_id uuid,
  kind       text not null,
  summary    text,
  link       text,
  created_at timestamptz not null default now()
);

-- مكتبة البراند (تمبلت، لوجو، خطوط)
create table if not exists public.library_files (
  path       text primary key,
  label      text,
  type       text,
  created_at timestamptz not null default now()
);

-- رسايل الشات ممكن تشاور على بوست
alter table public.messages add column if not exists post_id uuid;

-- الحماية
do $$
declare t text;
begin
  foreach t in array array['settings', 'social_accounts', 'social_connect', 'posts', 'post_targets', 'comment_replies', 'activity', 'library_files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "team all" on public.%I', t);
    execute format('create policy "team all" on public.%I for all to authenticated using (true) with check (true)', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;
revoke insert, update, delete on public.settings from authenticated;
grant update (team_enabled) on public.settings to authenticated;
grant usage on sequence public.activity_id_seq to authenticated;

alter table public.social_tokens enable row level security;
drop policy if exists "worker reads tokens"   on public.social_tokens;
drop policy if exists "worker updates tokens" on public.social_tokens;
create policy "worker reads tokens"   on public.social_tokens for select to authenticated using (private.is_worker());
create policy "worker updates tokens" on public.social_tokens for update to authenticated using (private.is_worker()) with check (private.is_worker());
revoke all on public.social_tokens from anon, authenticated;
grant select, update on public.social_tokens to authenticated;

-- مكان الملفات اللي بترفعها (خاص، أقصى حجم 50 ميجا)
insert into storage.buckets (id, name, public, file_size_limit) values ('uploads', 'uploads', false, 52428800)
  on conflict (id) do update set file_size_limit = excluded.file_size_limit;
drop policy if exists "team reads uploads"   on storage.objects;
drop policy if exists "team adds uploads"    on storage.objects;
drop policy if exists "team deletes uploads" on storage.objects;
create policy "team reads uploads"   on storage.objects for select to authenticated using (bucket_id = 'uploads');
create policy "team adds uploads"    on storage.objects for insert to authenticated with check (bucket_id = 'uploads');
create policy "team deletes uploads" on storage.objects for delete to authenticated using (bucket_id = 'uploads');
