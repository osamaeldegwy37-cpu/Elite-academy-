-- قاعدة بيانات "مكتب الشركة" على Supabase
-- انسخ الملف ده كله والزقه في SQL Editor ودوس Run. ينفع يتشغل أكتر من مرة.

-- المهام
create table if not exists public.tasks (
  id          text primary key,
  title       text not null check (char_length(title) between 1 and 500),
  employee_id text not null,
  status      text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  created_at  bigint not null,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null
);

-- بيانات البراند (صف واحد للشركة كلها)
create table if not exists public.profile (
  id         int primary key default 1 check (id = 1),
  brand      text default '',
  niche      text default '',
  audience   text default '',
  platform   text default '',
  updated_at timestamptz default now()
);

-- الحماية: محدش يشوف أو يعدّل حاجة غير اللي مسجّل دخول.
-- كل حسابات المشروع ده هي فريق الشركة (الحسابات بيعملها صاحب الشركة بس، والتسجيل العام مقفول).
alter table public.tasks   enable row level security;
alter table public.profile enable row level security;

drop policy if exists "team reads tasks"    on public.tasks;
drop policy if exists "team adds tasks"     on public.tasks;
drop policy if exists "team edits tasks"    on public.tasks;
drop policy if exists "team deletes tasks"  on public.tasks;
drop policy if exists "team reads profile"  on public.profile;
drop policy if exists "team adds profile"   on public.profile;
drop policy if exists "team edits profile"  on public.profile;

create policy "team reads tasks"   on public.tasks   for select to authenticated using (true);
create policy "team adds tasks"    on public.tasks   for insert to authenticated with check (true);
create policy "team edits tasks"   on public.tasks   for update to authenticated using (true) with check (true);
create policy "team deletes tasks" on public.tasks   for delete to authenticated using (true);
create policy "team reads profile" on public.profile for select to authenticated using (true);
create policy "team adds profile"  on public.profile for insert to authenticated with check (true);
create policy "team edits profile" on public.profile for update to authenticated using (true) with check (true);

-- السماح للتطبيق يوصل للجداول (للمسجّلين بس، مش للزوار)
revoke all on public.tasks, public.profile from anon;
grant select, insert, update, delete on public.tasks   to authenticated;
grant select, insert, update         on public.profile to authenticated;

-- التحديث اللحظي بين الأجهزة
do $$ begin
  begin alter publication supabase_realtime add table public.tasks;   exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.profile; exception when duplicate_object then null; end;
end $$;
