#!/usr/bin/env bash
# يجرّب ملفات SQL على Postgres في docker (مع بدائل بسيطة لـ auth وstorage بتوع Supabase)
set -euo pipefail
cd "$(dirname "$0")/../.."
NAME=sqlcheck-$$
docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=x postgres:16 >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1' EXIT
until docker exec "$NAME" pg_isready -U postgres -q 2>/dev/null; do sleep 1; done
sleep 1
psql_() { docker exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }

psql_ <<'SQL'
create role anon nologin; create role authenticated nologin;
create schema auth; create schema storage;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create table storage.buckets (id text primary key, name text, public bool, file_size_limit bigint);
create table storage.objects (id bigserial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;
grant all on storage.objects to authenticated; grant usage on all sequences in schema storage to authenticated;
create publication supabase_realtime;
SQL

for run in 1 2; do
  for f in setup/supabase.sql setup/supabase-chat.sql setup/supabase-social.sql; do psql_ < "$f"; done
done

psql_ <<'SQL'
insert into public.social_accounts (id, platform, external_id, name) values ('00000000-0000-0000-0000-000000000001', 'facebook', 'p1', 'Page');
insert into public.social_tokens (account_id, access_token) values ('00000000-0000-0000-0000-000000000001', 'secret');
insert into public.posts (id, origin, title) values ('00000000-0000-0000-0000-0000000000a1', 'shift', 't');
SQL

as_user() { # $1 = email, $2 = sql
  psql_ -tA <<SQL
set role authenticated;
select set_config('request.jwt.claims', '{"email":"$1"}', false);
$2
SQL
}
fail() { echo "FAIL: $1"; exit 1; }

[ "$(as_user owner@x.com 'select count(*) from public.social_tokens;' | tail -1)" = "0" ] || fail "owner can read tokens"
[ "$(as_user team@elite.app 'select count(*) from public.social_tokens;' | tail -1)" = "1" ] || fail "worker cannot read tokens"
[ "$(as_user owner@x.com 'select count(*) from public.posts;' | tail -1)" = "1" ] || fail "owner cannot read posts"
as_user owner@x.com "insert into public.social_tokens (account_id, access_token) values ('00000000-0000-0000-0000-000000000001','x');" >/dev/null 2>&1 && fail "owner inserted a token"
as_user owner@x.com "select private.is_worker();" >/dev/null 2>&1 || fail "is_worker not callable"
as_user owner@x.com "select * from private.whatever;" >/dev/null 2>&1 && fail "private schema readable"
psql_ -c "set role anon; select * from public.posts;" >/dev/null 2>&1 && fail "anon reads posts"
psql_ -c "insert into public.post_targets (post_id, account_id, caption, status) values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000001','c','bogus');" >/dev/null 2>&1 && fail "bogus status accepted"
[ "$(as_user owner@x.com "insert into storage.objects (bucket_id, name) values ('uploads','chat/a/x.png') returning 1;" | tail -1)" = "1" ] || fail "owner cannot upload"
as_user owner@x.com "insert into storage.objects (bucket_id, name) values ('other','x');" >/dev/null 2>&1 && fail "other bucket allowed"
[ "$(psql_ -tA -c "select file_size_limit from storage.buckets where id='uploads';")" = "52428800" ] || fail "bucket limit"
[ "$(psql_ -tA -c "select count(*) from public.settings;")" = "1" ] || fail "settings row"
# حد داخل من التطبيق مايقدرش يخلي نفسه "الفريق الآلي"
as_user owner@x.com "update public.settings set worker_email = 'owner@x.com' where id = 1;" >/dev/null 2>&1 && fail "owner changed worker_email"
as_user owner@x.com "update private.config set worker_email = 'owner@x.com';" >/dev/null 2>&1 && fail "owner changed private.config"
[ "$(as_user owner@x.com 'select count(*) from public.social_tokens;' | tail -1)" = "0" ] || fail "owner reads tokens after trying"
[ "$(as_user owner@x.com "update public.settings set team_enabled = false where id = 1 returning 1;" | tail -1)" = "1" ] || fail "owner cannot flip kill switch"
psql_ -c "update public.settings set team_enabled = true;"
# التشغيل الفوري (supabase-instant.sql) مع بدائل لـ vault وpg_net
psql_ <<'SQL'
create schema if not exists vault; create schema if not exists net;
create table vault.secrets (name text primary key, secret text);
create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(s text, n text) returns void language sql as $$ insert into vault.secrets values (n, s) $$;
create table net.calls (id serial, body jsonb);
create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as $$ insert into net.calls (body) values (body) returning id::bigint $$;
SQL
for run in 1 2; do grep -v 'create extension' setup/supabase-instant.sql | psql_; done
psql_ -c "update vault.secrets set secret='ghp_test' where name='github_dispatch_token';"
calls() { psql_ -tA -c "select count(*) from net.calls;"; }
psql_ -c "insert into public.messages (role, content) values ('assistant', 'x');"
[ "$(calls)" = "0" ] || fail "assistant message dispatched"
psql_ -c "insert into public.messages (role, content) values ('user', 'x');"
[ "$(calls)" = "1" ] || fail "user message not dispatched"
psql_ -c "update public.posts set status='approved' where id='00000000-0000-0000-0000-0000000000a1';"
[ "$(calls)" = "2" ] || fail "approved post not dispatched"
psql_ -c "update public.posts set title='y' where id='00000000-0000-0000-0000-0000000000a1';"
[ "$(calls)" = "2" ] || fail "unrelated post update dispatched"
psql_ -c "insert into public.comment_replies (account_id, comment_id, status) values ('00000000-0000-0000-0000-000000000001', 'c1', 'proposed');"
psql_ -c "update public.comment_replies set status='approved' where comment_id='c1';"
[ "$(calls)" = "3" ] || fail "approved reply not dispatched"
[ "$(as_user team@elite.app 'select count(*) from public.social_tokens;' | tail -1)" = "1" ] || fail "instant sql broke worker token access"
echo "ALL SQL CHECKS PASSED"
