// Base comum dos testes: aplica as migrações num Postgres descartável (PGlite) e cria as contas de teste.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : path.join(here, '..', 'migrations');
const skip17 = process.argv.includes('--sem-0017');
export const db = new PGlite({ extensions: { pgcrypto } });

const prelude = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema extensions; create extension pgcrypto schema extensions;
grant usage on schema public, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select current_setting('request.jwt.claim.role', true) $$;
grant usage on schema auth to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[], owner uuid, created_at timestamptz default now(), updated_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, created_at timestamptz default now(), metadata jsonb);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to anon, authenticated; grant select, insert, update, delete on storage.objects to authenticated; grant select on storage.buckets to anon, authenticated;
create schema net;
create table net.calls (id serial primary key, url text, body jsonb, headers jsonb); -- registra as chamadas em vez de enviar
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ insert into net.calls (url, body, headers) values (url, body, headers) returning id::bigint $$;
create schema vault; -- imitação do Vault do Supabase (sem criptografia; sem acesso para anon/authenticated, como lá)
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text, description text default '');
create view vault.decrypted_secrets as select id, name, secret as decrypted_secret, description from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null) returns uuid language sql as $$ insert into vault.secrets (secret, name, description) values (new_secret, new_name, new_description) returning id $$;
create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null, new_key_id uuid default null) returns void language sql as $$ update vault.secrets set secret = coalesce(new_secret, secret), name = coalesce(new_name, name), description = coalesce(new_description, description) where id = secret_id $$;
create schema cron;
create table cron.job (jobid serial primary key, jobname text, schedule text, command text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) returning jobid::bigint $$;
create function cron.unschedule(job_name text) returns boolean language sql as $$ delete from cron.job where jobname = job_name returning true $$;
`;
await db.exec(prelude);

const files = fs.readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
for (const f of files) {
  if (skip17 && f.startsWith('0017')) continue;
  let sql = fs.readFileSync(path.join(dir, f), 'utf8');
  sql = sql.replace(/create extension if not exists (pg_net|pg_cron);/gi, '-- $&');
  try {
    await db.exec(sql);
    console.log('aplicada', f);
  } catch (e) {
    console.log('FALHOU', f, '->', e.message);
    process.exit(1);
  }
}

// ---------- dados de teste (como superusuário, sem login) ----------
export const C = '11111111-1111-1111-1111-111111111111'; // cliente
export const C2 = '22222222-2222-2222-2222-222222222222'; // outra cliente
export const P = '33333333-3333-3333-3333-333333333333'; // profissional (Ana)
export const A = '55555555-5555-5555-5555-555555555555'; // admin
export const ANA = '876a9045-e4fb-5c9f-adf3-efaf112061c3';
export const CORTE = '1b476aac-045f-5006-a01e-21acdbf9aa1c'; // 60 min, R$ 80
await db.exec(`
insert into auth.users (id, email) values ('${C}', 'c@x.com'), ('${C2}', 'c2@x.com'), ('${P}', 'p@x.com');
insert into auth.users (id, email, raw_user_meta_data) values ('${A}', 'a@x.com', '{"full_name":"Admin Teste"}');
update public.profiles set role = 'admin' where id = '${A}';
update public.professionals set profile_id = '${P}', active = true, status = 'aprovado' where id = '${ANA}';
`);
export const as = async (uid, sql) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  if (uid) await db.exec('set role authenticated;');
  try {
    const r = await db.query(sql);
    return { ok: true, rows: r.rows };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    await db.exec('reset role;');
  }
};
export const results = [];
export const check = (name, cond, detail) => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASSOU' : 'FALHOU'}  ${name}${detail ? '  · ' + detail : ''}`);
};
export const su = `reset role; select set_config('request.jwt.claim.sub', '', false);`;
export const asAnon = async (sql) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;`);
  try {
    return { ok: true, rows: (await db.query(sql)).rows };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    await db.exec('reset role;');
  }
};
export const finish = () => {
  const failed = results.filter((x) => !x.pass).length;
  console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
  process.exit(failed ? 2 : 0);
};
