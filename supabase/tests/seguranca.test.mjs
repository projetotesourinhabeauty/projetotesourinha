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

// 13. Comissão (0019): regras só do admin, gravada na reserva, campanhas e auditoria
const A = '55555555-5555-5555-5555-555555555555'; // admin
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);
  insert into auth.users (id, email, raw_user_meta_data) values ('${A}', 'a@x.com', '{"full_name":"Admin Teste"}');
  update public.profiles set role = 'admin' where id = '${A}';`);
const slot = (h) => `date_trunc('hour', now() + interval '10 days') + interval '${h} hours'`;
const book = (uid, h, extra = '') => as(uid, `insert into public.bookings (user_id, professional_id, service_id, starts_at${extra ? ', commission_percent, commission_rule_name' : ''})
  values ('${uid}', '${ANA}', '${CORTE}', ${slot(h)}${extra}) returning id, commission_percent, commission_amount, commission_rule_name`);

r = await as(C, `select count(*)::int n from public.commission_rules`);
check('cliente não vê as regras de comissão', r.ok && r.rows[0].n === 0, r.ok ? `${r.rows[0].n} regra(s)` : r.error);
r = await as(P, `insert into public.commission_rules (name, scope, professional_id, percent) values ('Minha taxa', 'parceiro', '${ANA}', 0)`);
check('profissional não cria regra de comissão', !r.ok, r.error);
r = await as(A, `update public.commission_rules set percent = 10 where scope = 'global' returning percent`);
check('admin muda o percentual padrão', r.ok && Number(r.rows[0]?.percent) === 10, r.error);

r = await book(C, 0, `, 0, 'forjada'`);
const bc = r.rows?.[0];
check('reserva grava a comissão do servidor, não a do app', r.ok && Number(bc.commission_percent) === 10 && Number(bc.commission_amount) === 8,
  r.ok ? `${bc.commission_percent}% = R$ ${bc.commission_amount} (${bc.commission_rule_name})` : r.error);

r = await as(P, `update public.bookings set commission_percent = 0 where id = '${bc?.id}'`);
check('profissional não altera a comissão gravada', !r.ok, r.error);
r = await as(A, `update public.bookings set commission_percent = 0 where id = '${bc?.id}'`);
check('nem o admin altera a comissão gravada', !r.ok, r.error);

r = await as(A, `insert into public.commission_rules (name, kind, scope, professional_id, percent) values ('Acordo Ana', 'regra', 'parceiro', '${ANA}', 5) returning id`);
check('admin cria acordo com parceiro', r.ok, r.error);
r = await as(A, `insert into public.commission_rules (name, kind, scope, category_id, percent, starts_at, ends_at)
  values ('Semana sem taxa', 'campanha', 'categoria', 'cabelo', 0, now() - interval '1 hour', now() + interval '7 days') returning id`);
const camp = r.rows?.[0]?.id;
check('admin agenda campanha de 0%', r.ok, r.error);
r = await book(C, 2);
check('campanha em vigor vence o acordo com o parceiro', r.ok && Number(r.rows[0].commission_percent) === 0 && r.rows[0].commission_rule_name === 'Semana sem taxa',
  r.ok ? `${r.rows[0].commission_percent}% (${r.rows[0].commission_rule_name})` : r.error);

r = await as(A, `update public.commission_rules set ends_at = now() - interval '1 minute', starts_at = now() - interval '2 hours' where id = '${camp}'`);
r = await book(C, 4);
check('sem campanha, vale a regra mais específica (parceiro)', r.ok && Number(r.rows[0].commission_percent) === 5,
  r.ok ? `${r.rows[0].commission_percent}% (${r.rows[0].commission_rule_name})` : r.error);

const kept = (await db.query(`select commission_percent from public.bookings where id = '${bc?.id}'`)).rows[0];
check('mudar as regras não altera reservas já feitas', Number(kept?.commission_percent) === 10, `${kept?.commission_percent}%`);

r = await as(A, `update public.commission_rules set max_amount = 2 where name = 'Acordo Ana'`);
r = await book(C, 6);
check('teto em reais limita a comissão', r.ok && Number(r.rows[0].commission_amount) === 2, r.ok ? `R$ ${r.rows[0].commission_amount}` : r.error);

r = await as(P, `insert into public.bookings (professional_id, service_id, starts_at, source, client_name, duration_min, price)
  values ('${ANA}', '${CORTE}', ${slot(30)}, 'encaixe', 'Balcão', 30, 50) returning commission_percent`);
check('encaixe (pago por fora) não tem comissão', r.ok && r.rows[0].commission_percent === null, r.error);

const audit = (await db.query(`select action, actor_name from public.audit_log where table_name = 'commission_rules' and actor = '${A}'`)).rows;
check('toda mudança de regra fica na auditoria com o nome do admin', audit.length >= 5 && audit.every((x) => x.actor_name === 'Admin Teste'), `${audit.length} registro(s)`);
r = await as(C, `select count(*)::int n from public.audit_log`);
check('cliente não lê a auditoria', r.ok && r.rows[0].n === 0, r.error);
r = await as(A, `insert into public.audit_log (table_name, action) values ('x', 'criou')`);
check('ninguém grava auditoria pela API, nem o admin', !r.ok, r.error);
r = await as(A, `delete from public.audit_log`);
const left = (await db.query(`select count(*)::int n from public.audit_log`)).rows[0].n;
check('ninguém apaga a auditoria pela API', !r.ok || left >= 5, r.ok ? `${left} registro(s) restantes` : r.error);

r = await as(C, `select * from public.commission_preview('${ANA}', '${CORTE}')`);
check('simulador de comissão só para admin', !r.ok, r.error);
r = await as(A, `select * from public.commission_preview('${ANA}', '${CORTE}')`);
check('admin usa o simulador', r.ok && Number(r.rows[0]?.percent) === 5, r.ok ? `${r.rows[0]?.percent}%` : r.error);
r = await as(C, `select * from public.commission_rule_for('${ANA}', '${CORTE}')`);
check('função interna de comissão fechada para a API', !r.ok, r.error);

// 14. Pagamento dos serviços (0020): credenciais no cofre, conta do profissional e situação do pagamento
const asService = async (sql) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role;`);
  try {
    return { ok: true, rows: (await db.query(sql)).rows };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    await db.exec('reset role;');
  }
};
const TOKEN = 'APP_USR-1234567890123456-122812-abcdef0123456789abcdef0123456789-99887766';
const PRO_TOKEN = 'APP_USR-9999999999999999-122812-procontaprocontaprocontaprocont-11223344';

r = await as(C, `select public.admin_save_payment_settings(p_access_token => '${TOKEN}')`);
check('cliente não grava o token do Mercado Pago', !r.ok, r.error);
r = await as(P, `select public.admin_save_payment_settings(p_access_token => '${TOKEN}')`);
check('profissional não grava o token do Mercado Pago', !r.ok, r.error);
r = await as(A, `select public.admin_save_payment_settings(p_access_token => 'abc123')`);
check('token em formato errado é recusado', !r.ok && /Access Token inválido/.test(r.error), r.error);
r = await as(A, `select public.admin_save_payment_settings(p_access_token => '${TOKEN}', p_client_id => '1234567890123456', p_client_secret => 'SeGrEdO0123456789abcdefXYZ')`);
check('admin grava o token, o Client ID e o Client Secret', r.ok, r.error);
r = await as(A, `select * from public.payment_settings`);
const ps = r.rows?.[0];
check('painel mostra só o começo e o fim do token', r.ok && ps.mp_token_hint === 'APP_USR-…7766' && ps.mp_token_live === true && !JSON.stringify(ps).includes(TOKEN),
  r.ok ? `${ps.mp_token_hint}, produção: ${ps.mp_token_live}` : r.error);
r = await as(A, `select decrypted_secret from vault.decrypted_secrets`);
check('nem o admin lê o cofre', !r.ok, r.error);
r = await as(A, `select * from public.mp_platform_credentials()`);
check('nem o admin lê o token pela API', !r.ok, r.error);
r = await asService(`select * from public.mp_platform_credentials()`);
check('Edge Function (service role) lê as credenciais', r.ok && r.rows[0].access_token === TOKEN && r.rows[0].client_id === '1234567890123456',
  r.ok ? 'ok' : r.error);
const payAudit = (await db.query(`select actor_name, after from public.audit_log where table_name = 'payment_settings'`)).rows;
check('troca de token fica no histórico, sem o token', payAudit.length >= 1 && payAudit.every((x) => x.actor_name === 'Admin Teste') && !JSON.stringify(payAudit).includes(TOKEN),
  `${payAudit.length} registro(s)`);

r = await as(C, `select * from public.booking_payment_options('${ANA}')`);
check('sem conta conectada, o profissional só recebe no local', r.ok && r.rows[0].online === false && r.rows[0].pay_local === true, JSON.stringify(r.rows ?? r.error));
const bookPay = (uid, h, method, extra = '') => as(uid, `insert into public.bookings (user_id, professional_id, service_id, starts_at, payment_method${extra ? ', payment_status, paid_amount' : ''})
  values ('${uid}', '${ANA}', '${CORTE}', ${slot(h)}, '${method}'${extra}) returning id, payment_method, payment_status, paid_amount, commission_amount`);
r = await bookPay(C, 40, 'mercadopago');
check('não dá para pagar pelo app quem não conectou o Mercado Pago', !r.ok && /ainda não recebe/.test(r.error), r.error);

r = await as(P, `select public.mp_oauth_state_new('${ANA}')`);
check('profissional não cria pedido de conexão direto no banco', !r.ok, r.error);
r = await asService(`select public.mp_oauth_state_new('${ANA}') s`);
const st = r.rows?.[0]?.s;
r = await asService(`select public.mp_oauth_state_take('${st}') p`);
const taken = r.rows?.[0]?.p;
r = await asService(`select public.mp_oauth_state_take('${st}') p`);
check('código de conexão vale uma vez só', taken === ANA && r.rows?.[0]?.p === null, `${taken} / ${r.rows?.[0]?.p}`);
r = await as(P, `select public.mp_account_save('${ANA}', '555', 'ANA_MP', true, '${PRO_TOKEN}', 'TG-refresh', 15552000)`);
check('profissional não grava token de conta direto no banco', !r.ok, r.error);
r = await asService(`select public.mp_account_save('${ANA}', '555', 'ANA_MP', true, '${PRO_TOKEN}', 'TG-refresh', 15552000)`);
check('Edge Function grava a conta conectada', r.ok, r.error);
r = await as(P, `select * from public.mp_accounts`);
check('profissional vê a própria conexão (sem token)', r.ok && r.rows.length === 1 && r.rows[0].nickname === 'ANA_MP' && !JSON.stringify(r.rows).includes(PRO_TOKEN), r.error);
r = await as(C, `select count(*)::int n from public.mp_accounts`);
check('cliente não vê contas do Mercado Pago', r.ok && r.rows[0].n === 0, r.error);
r = await as(P, `select * from public.mp_pro_credentials('${ANA}')`);
check('profissional não lê o próprio token pela API', !r.ok, r.error);

r = await bookPay(C, 42, 'mercadopago', `, 'aprovado', 80`);
const bp = r.rows?.[0];
check('reserva paga pelo app começa pendente, mesmo se o app mandar "aprovado"',
  r.ok && bp.payment_method === 'mercadopago' && bp.payment_status === 'pendente' && bp.paid_amount === null && Number(bp.commission_amount) === 2,
  r.ok ? `${bp.payment_method}/${bp.payment_status}, comissão R$ ${bp.commission_amount}` : r.error);
r = await as(C, `update public.bookings set payment_status = 'aprovado' where id = '${bp?.id}'`);
check('cliente não marca o pagamento como aprovado', !r.ok, r.error);
r = await as(P, `update public.bookings set payment_status = 'aprovado' where id = '${bp?.id}'`);
check('profissional não marca o pagamento como aprovado', !r.ok, r.error);
r = await as(A, `update public.bookings set payment_status = 'aprovado' where id = '${bp?.id}'`);
check('nem o admin marca o pagamento como aprovado', !r.ok, r.error);
r = await as(C, `select public.mp_booking_payment_update('${bp?.id}', 'approved', '1', 80)`);
check('cliente não chama a confirmação do Mercado Pago', !r.ok, r.error);
r = await asService(`select public.mp_booking_payment_update('${bp?.id}', 'approved', '123', 1) x`);
const still = (await db.query(`select payment_status from public.bookings where id = '${bp?.id}'`)).rows[0];
check('pagamento com valor menor que o preço não aprova', r.ok && /menor/.test(r.rows[0].x) && still.payment_status === 'pendente', r.ok ? r.rows[0].x : r.error);
r = await asService(`select public.mp_booking_payment_update('${bp?.id}', 'approved', '124', 80) x`);
const paid = (await db.query(`select payment_status, paid_amount, payment_ref from public.bookings where id = '${bp?.id}'`)).rows[0];
check('Mercado Pago aprova e o agendamento fica pago', r.ok && paid.payment_status === 'aprovado' && Number(paid.paid_amount) === 80 && paid.payment_ref === '124',
  r.ok ? `${paid.payment_status}, R$ ${paid.paid_amount}` : r.error);
r = await as(C, `update public.bookings set status = 'cancelado' where id = '${bp?.id}'`);
check('cliente não cancela sozinho um horário já pago', !r.ok && /já foi pago/.test(r.error), r.error);

r = await bookPay(C, 44, 'mercadopago');
const bp2 = r.rows?.[0];
await asService(`select public.mp_booking_payment_update('${bp2?.id}', 'rejected', '200', 80)`);
r = await as(C, `select public.retry_my_booking_payment('${bp2?.id}')`);
const retried = (await db.query(`select payment_status from public.bookings where id = '${bp2?.id}'`)).rows[0];
check('cartão recusado: cliente tenta pagar de novo', r.ok && retried.payment_status === 'pendente', r.ok ? retried.payment_status : r.error);
r = await as(C, `update public.bookings set status = 'cancelado' where id = '${bp2?.id}'`);
check('cliente ainda cancela horário que não foi pago', r.ok, r.error);

r = await as(A, `select public.admin_save_payment_settings(p_allow_pay_local => false)`);
r = await bookPay(C, 46, 'local');
check('admin pode exigir pagamento pelo app de quem já recebe por ele', !r.ok && /recebe pelo app/.test(r.error), r.error);
r = await as(P, `insert into public.bookings (professional_id, service_id, starts_at, source, client_name, duration_min, price, payment_method)
  values ('${ANA}', '${CORTE}', ${slot(48)}, 'encaixe', 'Balcão', 30, 50, 'mercadopago') returning payment_method`);
check('encaixe continua pago no local', r.ok && r.rows[0].payment_method === 'local', r.error);
await as(A, `select public.admin_save_payment_settings(p_allow_pay_local => true)`);

r = await as(P, `select public.mp_disconnect_me()`);
const gone = (await db.query(`select (select count(*)::int from public.mp_accounts) n, (select secret from vault.secrets where name = 'mp_pro_access:${ANA}') s`)).rows[0];
check('profissional desconecta e o token sai do cofre', r.ok && gone.n === 0 && gone.s === '', r.ok ? `${gone.n} conta(s)` : r.error);
r = await as(C, `select public.mp_disconnect_me()`);
check('cliente não usa a desconexão', !r.ok, r.error);

const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
process.exit(failed ? 2 : 0);
