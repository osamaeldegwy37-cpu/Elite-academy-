-- (اختياري) تشغيل الفريق في نفس اللحظة اللي تبعت فيها رسالة أو توافق على بوست أو رد، بدل ما يستنى لحد ٥ دقايق.
-- شغّله بعد supabase-social.sql لو عندك صفحات متربطة.
-- قبل ما تشغّله: حط مفتاح GitHub بتاعك مكان PASTE_GITHUB_TOKEN_HERE في السطر اللي تحت.

select vault.create_secret('PASTE_GITHUB_TOKEN_HERE', 'github_dispatch_token')
where not exists (select 1 from vault.secrets where name = 'github_dispatch_token');

create extension if not exists pg_net with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon;

create or replace function private.notify_worker() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tok text;
begin
  if tg_table_name = 'messages' then
    if to_jsonb(new) ->> 'role' <> 'user' then return new; end if;
  elsif (to_jsonb(new) ->> 'status') not in ('approved', 'scheduled') or (to_jsonb(new) ->> 'status') is not distinct from (to_jsonb(old) ->> 'status') then
    return new;
  end if;
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_dispatch_token' limit 1;
  if tok is null or tok = 'PASTE_GITHUB_TOKEN_HERE' then return new; end if;
  perform net.http_post(
    url     := 'https://api.github.com/repos/osamaeldegwy37-cpu/Elite-academy-/dispatches',
    body    := jsonb_build_object('event_type', 'chat'),
    headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'elite-company-app', 'Content-Type', 'application/json'));
  return new;
end $$;
revoke all on function private.notify_worker() from public, anon, authenticated;

drop trigger if exists notify_worker on public.messages;
create trigger notify_worker after insert on public.messages for each row execute function private.notify_worker();

-- الموافقة على بوست أو رد بتشغّل الفريق على طول (لو جداول الصفحات موجودة)
do $$ begin
  if to_regclass('public.posts') is not null then
    drop trigger if exists notify_worker on public.posts;
    create trigger notify_worker after update of status on public.posts for each row execute function private.notify_worker();
  end if;
  if to_regclass('public.comment_replies') is not null then
    drop trigger if exists notify_worker on public.comment_replies;
    create trigger notify_worker after update of status on public.comment_replies for each row execute function private.notify_worker();
  end if;
end $$;
