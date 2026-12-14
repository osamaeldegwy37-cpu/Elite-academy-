-- إضافة الشات والتنفيذ التلقائي لـ "مكتب الشركة"
-- شغّله بعد supabase.sql. ينفع يتشغل أكتر من مرة.

-- رسايل الشات
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  role       text not null check (role in ('user', 'assistant')),
  content    text not null check (char_length(content) between 1 and 20000),
  status     text not null default 'new' check (status in ('new', 'working', 'done', 'error')),
  files      jsonb not null default '[]',
  task_id    text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null
);
create index if not exists messages_pending on public.messages (created_at) where role = 'user' and status = 'new';

-- المهام: الأمر والنتيجة والملفات
alter table public.tasks add column if not exists prompt     text;
alter table public.tasks add column if not exists result     text;
alter table public.tasks add column if not exists files      jsonb not null default '[]';
alter table public.tasks add column if not exists message_id uuid;

-- الحماية: فريق الشركة بس (الحسابات بيعملها صاحب الشركة، والتسجيل العام مقفول)
alter table public.messages enable row level security;
drop policy if exists "team reads messages"   on public.messages;
drop policy if exists "team sends messages"   on public.messages;
drop policy if exists "team updates messages" on public.messages;
drop policy if exists "team deletes messages" on public.messages;
create policy "team reads messages"   on public.messages for select to authenticated using (true);
create policy "team sends messages"   on public.messages for insert to authenticated with check (true);
create policy "team updates messages" on public.messages for update to authenticated using (true) with check (true);
create policy "team deletes messages" on public.messages for delete to authenticated using (true);
revoke all on public.messages from anon;
grant select, insert, update, delete on public.messages to authenticated;

-- التحديث اللحظي للشات
do $$ begin
  begin alter publication supabase_realtime add table public.messages; exception when duplicate_object then null; end;
end $$;

-- مكان الملفات (صور وفيديوهات) — خاص، بيتفتح بروابط مؤقتة للمسجّلين بس
insert into storage.buckets (id, name, public) values ('outputs', 'outputs', false) on conflict (id) do nothing;
drop policy if exists "team reads outputs"   on storage.objects;
drop policy if exists "team uploads outputs" on storage.objects;
drop policy if exists "team updates outputs" on storage.objects;
create policy "team reads outputs"   on storage.objects for select to authenticated using (bucket_id = 'outputs');
create policy "team uploads outputs" on storage.objects for insert to authenticated with check (bucket_id = 'outputs');
create policy "team updates outputs" on storage.objects for update to authenticated using (bucket_id = 'outputs') with check (bucket_id = 'outputs');
