// Aplica as migrações do Tesourinha num Postgres descartável (PGlite) e testa as correções da 0017.
// Uso: cd supabase/tests && npm install && npm test        (ou: node seguranca.test.mjs --sem-0017 para ver as falhas antigas)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : path.join(here, '..', 'migrations');
const skip17 = process.argv.includes('--sem-0017');
const db = new PGlite({ extensions: { pgcrypto } });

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
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ select 1::bigint $$;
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
const C = '11111111-1111-1111-1111-111111111111'; // cliente
const C2 = '22222222-2222-2222-2222-222222222222'; // outra cliente
const P = '33333333-3333-3333-3333-333333333333'; // profissional (Ana)
const ANA = '876a9045-e4fb-5c9f-adf3-efaf112061c3';
const CORTE = '1b476aac-045f-5006-a01e-21acdbf9aa1c'; // 60 min, R$ 80
await db.exec(`
insert into auth.users (id, email) values ('${C}', 'c@x.com'), ('${C2}', 'c2@x.com'), ('${P}', 'p@x.com');
update public.professionals set profile_id = '${P}', active = true, status = 'aprovado' where id = '${ANA}';
`);
const course = (await db.query(`select id, seats from public.courses order by created_at limit 1`)).rows[0];
await db.exec(`update public.courses set published = true, seats = 1 where id = '${course.id}';`);

const as = async (uid, sql) => {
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
const results = [];
const check = (name, cond, detail) => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASSOU' : 'FALHOU'}  ${name}${detail ? '  · ' + detail : ''}`);
};
const future = `now() + interval '3 days'`;

// 1. Cliente cria agendamento tentando preço R$ 1 e status concluído
let r = await as(C, `insert into public.bookings (user_id, professional_id, service_id, starts_at, price, status, notes)
  values ('${C}', '${ANA}', '${CORTE}', date_trunc('hour', ${future}), 1, 'concluido', 'teste') returning id, price, status, duration_min, source`);
const b1 = r.rows?.[0];
check('agendamento do cliente: preço e status vêm do servidor', r.ok && Number(b1.price) === 80 && b1.status === 'confirmado' && b1.duration_min === 60,
  r.ok ? `preço ${b1.price}, status ${b1.status}, ${b1.duration_min} min` : r.error);

// 2. Outra cliente tenta horário sobreposto (30 min depois)
r = await as(C2, `insert into public.bookings (user_id, professional_id, service_id, starts_at)
  values ('${C2}', '${ANA}', '${CORTE}', date_trunc('hour', ${future}) + interval '30 minutes')`);
check('horário sobreposto é recusado', !r.ok && /reservado/.test(r.error), r.error);

// 2b. Horário logo depois (60 min) é aceito
r = await as(C2, `insert into public.bookings (user_id, professional_id, service_id, starts_at)
  values ('${C2}', '${ANA}', '${CORTE}', date_trunc('hour', ${future}) + interval '60 minutes') returning id`);
check('horário seguinte livre é aceito', r.ok, r.error);

// 3. Cliente tenta mudar o preço e marcar concluído
r = await as(C, `update public.bookings set price = 1 where id = '${b1?.id}'`);
check('cliente não altera o preço', !r.ok, r.error);
r = await as(C, `update public.bookings set status = 'concluido' where id = '${b1?.id}'`);
check('cliente não marca concluído', !r.ok, r.error);

// 4. Cliente cancela (fluxo do app)
r = await as(C, `update public.bookings set status = 'cancelado' where id = '${b1?.id}' returning status`);
check('cliente consegue cancelar', r.ok && r.rows[0]?.status === 'cancelado', r.error);

// 5. Atendimento de hoje concluído pelo profissional gera pontos para os dois
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);
  insert into public.bookings (id, user_id, professional_id, service_id, starts_at, source)
  values ('44444444-4444-4444-4444-444444444444', '${C}', '${ANA}', '${CORTE}', now() - interval '1 hour', 'app');`);
r = await as(P, `update public.bookings set status = 'concluido' where id = '44444444-4444-4444-4444-444444444444' returning status`);
check('profissional conclui atendimento de hoje', r.ok && r.rows[0]?.status === 'concluido', r.error);
let pts = (await db.query(`select user_id, delta, reason from public.points_ledger where ref_id = '44444444-4444-4444-4444-444444444444'`)).rows;
check('pontos para cliente e profissional', pts.some((p) => p.user_id === C) && pts.some((p) => p.user_id === P), JSON.stringify(pts.map((p) => p.reason)));

// 6. Profissional não conclui atendimento de outro dia
r = await as(P, `update public.bookings set status = 'concluido' where professional_id = '${ANA}' and status = 'confirmado' and starts_at > now() + interval '2 days'`);
check('profissional não conclui atendimento futuro', !r.ok, r.error);

// 7. Encaixe concluído não rende pontos ao profissional
r = await as(P, `insert into public.bookings (professional_id, service_id, starts_at, source, client_name, duration_min, price)
  values ('${ANA}', '${CORTE}', now() - interval '3 hours', 'encaixe', 'Cliente balcão', 30, 50) returning id, price`);
const enc = r.rows?.[0];
check('profissional lança encaixe com preço próprio', r.ok && Number(enc.price) === 50, r.error);
r = await as(P, `update public.bookings set status = 'concluido' where id = '${enc?.id}'`);
pts = (await db.query(`select count(*)::int n from public.points_ledger where ref_id = '${enc?.id}'`)).rows[0].n;
check('encaixe concluído não gera pontos', r.ok && pts === 0, r.ok ? `${pts} lançamentos` : r.error);

// 8. Avaliação sem atendimento é recusada; com atendimento concluído, aceita
r = await as(C2, `insert into public.reviews (professional_id, user_id, rating, comment) values ('${ANA}', '${C2}', 1, 'falsa')`);
check('avaliação sem atendimento é recusada', !r.ok, r.error);
r = await as(C, `insert into public.reviews (booking_id, professional_id, user_id, rating, comment)
  values ('44444444-4444-4444-4444-444444444444', '${ANA}', '${C}', 5, 'ótimo') returning id`);
check('avaliação de atendimento concluído é aceita', r.ok, r.error);

// 9. Matrícula forjada como concluída com certificado escolhido
r = await as(C, `insert into public.enrollments (course_id, user_id, status, certificate_code, completed_at)
  values ('${course.id}', '${C}', 'concluído', 'FALSO123', now()) returning status, certificate_code`);
check('matrícula nasce "inscrito" e sem certificado', r.ok && r.rows[0].status === 'inscrito' && r.rows[0].certificate_code === null,
  r.ok ? JSON.stringify(r.rows[0]) : r.error);
r = await as(null, `select public.verify_certificate('FALSO123') as v`);
check('certificado forjado não é validado', r.ok && r.rows[0].v === null, r.error);

// 10. Turma lotada (1 vaga): a próxima matrícula vai para a lista de espera
r = await as(C2, `insert into public.enrollments (course_id, user_id) values ('${course.id}', '${C2}') returning status`);
check('turma lotada vai para a lista de espera', r.ok && r.rows[0].status === 'lista de espera', r.ok ? r.rows[0].status : r.error);

// 11. Indicação não pode ser editada pelo usuário
r = await as(C, `update public.profiles set referred_by = '${C2}' where id = '${C}'`);
check('usuário não muda o "indicado por"', !r.ok, r.error);
r = await as(C, `update public.profiles set full_name = 'Nome Novo' where id = '${C}' returning full_name`);
check('usuário ainda edita o próprio nome', r.ok && r.rows[0]?.full_name === 'Nome Novo', r.error);

// 12. Apostilas: bucket privado; só inscrito lê
await db.exec(`reset role;
  insert into storage.objects (bucket_id, name) values ('materiais', '1700000000-apostila.pdf');
  insert into public.course_materials (course_id, title, url, kind)
  values ('${course.id}', 'Apostila', 'https://x.supabase.co/storage/v1/object/public/materiais/1700000000-apostila.pdf', 'pdf');`);
const pub = (await db.query(`select public from storage.buckets where id = 'materiais'`)).rows[0].public;
check('bucket materiais é privado', pub === false, `public=${pub}`);
r = await as(C, `select name from storage.objects where bucket_id = 'materiais'`);
check('aluna inscrita lê a apostila', r.ok && r.rows.length === 1, r.ok ? `${r.rows.length} arquivo(s)` : r.error);
r = await as(C2, `select name from storage.objects where bucket_id = 'materiais'`);
check('quem está na lista de espera não lê', r.ok && r.rows.length === 0, r.ok ? `${r.rows.length} arquivo(s)` : r.error);

const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
process.exit(failed ? 2 : 0);
