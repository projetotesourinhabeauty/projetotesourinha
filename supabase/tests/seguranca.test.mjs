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
r = await as(C, `update public.bookings set status = 'cancelado' where id = '${bp?.id}' returning refund_amount, refund_status, cancelled_by`);
check('cliente cancela horário pago com antecedência e recebe tudo de volta', r.ok && Number(r.rows[0].refund_amount) === 80 && r.rows[0].refund_status === 'pendente' && r.rows[0].cancelled_by === 'cliente',
  r.ok ? JSON.stringify(r.rows[0]) : r.error);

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

// 15. Sinal, cancelamento e falta (0021): limites do admin, escolha do profissional e devoluções
const calls = async () => (await db.query(`select url, body from net.calls order by id`)).rows;
const lastCall = async () => (await calls()).at(-1);
const bk = async (id) => (await db.query(`select * from public.bookings where id = '${id}'`)).rows[0];
await asService(`select public.mp_account_save('${ANA}', '555', 'ANA_MP', true, '${PRO_TOKEN}', 'TG-refresh', 15552000)`);

r = await as(C, `select * from public.booking_rules()`);
check('apps leem os limites do sinal e o prazo', r.ok && Number(r.rows[0].deposit_min_percent) === 20 && r.rows[0].free_cancel_hours === 24,
  r.ok ? JSON.stringify(r.rows[0]) : r.error);
r = await as(P, `select public.admin_save_booking_rules(0, 100, 0, 10)`);
check('profissional não muda as regras de sinal e cancelamento', !r.ok, r.error);
r = await as(A, `select public.admin_save_booking_rules(60, 50)`);
check('sinal mínimo acima do máximo é recusado', !r.ok && /mínimo/.test(r.error), r.error);
r = await as(A, `select public.admin_save_booking_rules(20, 50, 24, 30)`);
check('admin grava as regras de sinal e cancelamento', r.ok, r.error);
const rulesAudit = (await db.query(`select count(*)::int n from public.audit_log where table_name = 'payment_settings' and after ->> 'deposit_max_percent' is not null`)).rows[0].n;
check('mudança das regras fica no histórico', rulesAudit >= 1, `${rulesAudit} registro(s)`);

r = await as(P, `update public.professionals set deposit_percent = 70 where id = '${ANA}'`);
check('profissional não passa do sinal máximo', !r.ok && /entre 20% e 50%/.test(r.error), r.error);
r = await as(P, `update public.professionals set prepay_mode = 'sinal', deposit_percent = 30 where id = '${ANA}' returning prepay_mode, deposit_percent`);
check('profissional escolhe sinal de 30%', r.ok && r.rows[0].prepay_mode === 'sinal', r.error);
r = await as(C, `select * from public.booking_payment_options('${ANA}')`);
const opt = r.rows?.[0];
check('cliente vê o sinal e não tem a opção de pagar no local', r.ok && opt.online && !opt.pay_local && opt.prepay_mode === 'sinal' && Number(opt.deposit_percent) === 30,
  JSON.stringify(opt ?? r.error));

const bookPlan = (uid, at, method, plan, extra = '') => as(uid, `insert into public.bookings (user_id, professional_id, service_id, starts_at, payment_method, payment_plan${extra ? ', deposit_amount, charge_amount, refund_status' : ''})
  values ('${uid}', '${ANA}', '${CORTE}', ${at}, '${method}', ${plan ? `'${plan}'` : 'null'}${extra}) returning *`);
r = await bookPlan(C, slot(60), 'local', null);
check('com sinal exigido, não dá para reservar pagando só no local', !r.ok && /pede pagamento na reserva/.test(r.error), r.error);
r = await bookPlan(C, slot(60), 'mercadopago', 'sinal', `, 1, 1, 'feito'`);
const s1 = r.rows?.[0];
check('sinal calculado pelo servidor (30% de R$ 80), não pelo app', r.ok && Number(s1.deposit_amount) === 24 && Number(s1.charge_amount) === 24 && s1.refund_status === null,
  r.ok ? `sinal ${s1.deposit_amount}, cobrado ${s1.charge_amount}` : r.error);
const fcu = (await db.query(`select (starts_at - free_cancel_until) = interval '24 hours' ok from public.bookings where id = '${s1?.id}'`)).rows[0];
check('prazo de cancelamento grátis gravado na reserva (24 h antes)', fcu?.ok === true);
r = await asService(`select public.mp_booking_payment_update('${s1?.id}', 'approved', '300', 23.5) x`);
check('pagamento abaixo do sinal não confirma', r.ok && /menor/.test(r.rows[0].x), r.ok ? r.rows[0].x : r.error);
r = await asService(`select public.mp_booking_payment_update('${s1?.id}', 'approved', '300', 24) x`);
check('sinal pago confirma o horário', r.ok && r.rows[0].x === 'aprovado', r.ok ? r.rows[0].x : r.error);

r = await as(C, `update public.bookings set refund_status = 'feito' where id = '${s1?.id}'`);
check('cliente não mexe na devolução', !r.ok, r.error);
r = await as(P, `update public.bookings set retained_amount = 80 where id = '${s1?.id}'`);
check('profissional não mexe no valor retido', !r.ok, r.error);
r = await as(A, `update public.bookings set refund_amount = 1 where id = '${s1?.id}'`);
check('nem o admin mexe na devolução pela API', !r.ok, r.error);

const before = (await calls()).length;
r = await as(C, `update public.bookings set status = 'cancelado' where id = '${s1?.id}' returning refund_amount, retained_amount, refund_status, cancelled_by`);
let call = await lastCall();
check('cancelou dentro do prazo: sinal devolvido inteiro', r.ok && Number(r.rows[0].refund_amount) === 24 && Number(r.rows[0].retained_amount) === 0 && r.rows[0].cancelled_by === 'cliente',
  r.ok ? JSON.stringify(r.rows[0]) : r.error);
check('devolução chama a função mp-devolver', (await calls()).length > before && /\/functions\/v1\/mp-devolver$/.test(call.url) && call.body.booking_id === s1?.id && call.url.includes('yjpbeufvnddnxaqrwjpe'),
  call?.url);
r = await as(C, `select * from public.mp_refund_job('${s1?.id}')`);
check('cliente não usa a função de devolução', !r.ok, r.error);
r = await asService(`select * from public.mp_refund_job('${s1?.id}')`);
check('mp-devolver lê a devolução decidida pelo banco', r.ok && Number(r.rows[0]?.refund_amount) === 24 && r.rows[0]?.payment_ref === '300', JSON.stringify(r.rows ?? r.error));
r = await asService(`select public.mp_refund_done('${s1?.id}', false, null, 'timeout') x`);
r = await asService(`select public.mp_refund_done('${s1?.id}', true, 'rf-1', null) x`);
let s1b = await bk(s1?.id);
check('devolução total confirmada marca o pagamento como estornado', r.ok && s1b.refund_status === 'feito' && s1b.payment_status === 'estornado' && s1b.refund_attempts === 1,
  `${s1b.refund_status}, ${s1b.payment_status}, ${s1b.refund_attempts} falha(s)`);
r = await asService(`select public.mp_refund_done('${s1?.id}', true, 'rf-2', null) x`);
check('devolução não é registrada duas vezes', r.ok && r.rows[0].x === 'nada a fazer', r.ok ? r.rows[0].x : r.error);
const refundNote = (await db.query(`select body from public.notifications where user_id = '${C}' and title = 'Devolução feita'`)).rows;
check('cliente recebe aviso da devolução', refundNote.length === 1 && refundNote[0].body.includes('R$ 24,00'), refundNote[0]?.body);
r = await as(A, `update public.bookings set status = 'confirmado' where id = '${s1?.id}'`);
check('horário com devolução não é reaberto', !r.ok && /não pode ser reaberto/.test(r.error), r.error);

// Cancelamento tardio: pagou tudo, fica o sinal e volta o resto
const soon = (h) => `date_trunc('hour', now()) + interval '${h} hours'`;
r = await bookPlan(C, soon(5), 'mercadopago', 'total');
const t1 = r.rows?.[0];
check('cliente escolhe pagar tudo na reserva', r.ok && Number(t1.charge_amount) === 80 && Number(t1.deposit_amount) === 24, r.error);
await asService(`select public.mp_booking_payment_update('${t1?.id}', 'approved', '301', 80)`);
r = await as(C, `update public.bookings set status = 'cancelado' where id = '${t1?.id}' returning refund_amount, retained_amount`);
check('cancelou fora do prazo: fica o sinal (R$ 24) e voltam R$ 56', r.ok && Number(r.rows[0].retained_amount) === 24 && Number(r.rows[0].refund_amount) === 56,
  r.ok ? JSON.stringify(r.rows[0]) : r.error);
const proNote = (await db.query(`select body from public.notifications where title = 'Agendamento cancelado' and link = '/appointment/${t1?.id}'`)).rows[0];
check('profissional é avisado de que fica com o sinal', proNote?.body.includes('Você fica com o sinal de R$ 24,00'), proNote?.body);
await asService(`select public.mp_refund_done('${t1?.id}', true, 'rf-3', null)`);
const t1b = await bk(t1?.id);
check('devolução parcial mantém o pagamento aprovado', t1b.refund_status === 'feito' && t1b.payment_status === 'aprovado', `${t1b.refund_status}, ${t1b.payment_status}`);

// Profissional cancela em cima da hora: devolve tudo
r = await bookPlan(C, soon(7), 'mercadopago', 'sinal');
const t2 = r.rows?.[0];
await asService(`select public.mp_booking_payment_update('${t2?.id}', 'approved', '302', 24)`);
r = await as(P, `update public.bookings set status = 'cancelado' where id = '${t2?.id}' returning refund_amount, cancelled_by`);
check('profissional cancelou: cliente recebe tudo de volta', r.ok && Number(r.rows[0].refund_amount) === 24 && r.rows[0].cancelled_by === 'profissional',
  r.ok ? JSON.stringify(r.rows[0]) : r.error);

// Falta
r = await bookPlan(C, soon(9), 'mercadopago', 'total');
const f1 = r.rows?.[0];
await asService(`select public.mp_booking_payment_update('${f1?.id}', 'approved', '303', 80)`);
r = await as(P, `update public.bookings set status = 'nao_compareceu' where id = '${f1?.id}'`);
check('falta só depois do horário marcado', !r.ok && /depois do horário/.test(r.error), r.error);
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);
  insert into public.bookings (id, user_id, professional_id, service_id, starts_at, source, payment_method, payment_plan)
  values ('66666666-6666-6666-6666-666666666666', '${C}', '${ANA}', '${CORTE}', now() - interval '2 hours', 'app', 'mercadopago', 'total');`);
await asService(`select public.mp_booking_payment_update('66666666-6666-6666-6666-666666666666', 'approved', '304', 80)`);
r = await as(P, `update public.bookings set status = 'nao_compareceu' where id = '66666666-6666-6666-6666-666666666666' returning refund_amount, retained_amount, cancelled_by`);
check('falta: profissional fica com o sinal e o resto volta', r.ok && Number(r.rows[0].retained_amount) === 24 && Number(r.rows[0].refund_amount) === 56,
  r.ok ? JSON.stringify(r.rows[0]) : r.error);
const noShow = (await db.query(`select body from public.notifications where user_id = '${C}' and title = 'Falta registrada'`)).rows[0];
check('cliente é avisado da falta e da devolução', noShow?.body.includes('R$ 24,00') && noShow?.body.includes('R$ 56,00'), noShow?.body);

// Prazo para pagar
r = await bookPlan(C, slot(64), 'mercadopago', 'sinal');
const e1 = r.rows?.[0];
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); update public.bookings set created_at = now() - interval '40 minutes' where id = '${e1?.id}';`);
r = await as(C, `select public.expire_unpaid_bookings()`);
check('cliente não dispara a limpeza de reservas', !r.ok, r.error);
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); select public.expire_unpaid_bookings();`);
let e1b = await bk(e1?.id);
check('reserva sem pagamento é liberada depois do prazo', e1b.status === 'cancelado' && e1b.cancelled_by === 'sistema', `${e1b.status}, ${e1b.cancelled_by}`);
check('pagamentos em dia não são liberados', (await bk(f1?.id)).status === 'confirmado');
r = await asService(`select public.mp_booking_payment_update('${e1?.id}', 'approved', '305', 24) x`);
e1b = await bk(e1?.id);
check('pagamento que chega depois da liberação é devolvido inteiro', e1b.payment_status === 'aprovado' && Number(e1b.refund_amount) === 24 && e1b.refund_status === 'pendente',
  r.ok ? r.rows[0].x : r.error);

// Plano e limites
r = await as(P, `update public.professionals set prepay_mode = 'total' where id = '${ANA}'`);
r = await bookPlan(C, slot(66), 'mercadopago', 'sinal');
check('quem pede pagamento total não aceita só o sinal', !r.ok && /não trabalha com sinal/.test(r.error), r.error);
await as(A, `select public.admin_save_booking_rules(10, 25, 48)`);
r = await as(C, `select * from public.booking_payment_options('${ANA}')`);
check('sinal do profissional respeita o novo máximo do admin', r.ok && Number(r.rows[0].deposit_percent) === 25 && r.rows[0].free_cancel_hours === 48, JSON.stringify(r.rows?.[0] ?? r.error));
const kept48 = (await db.query(`select (starts_at - free_cancel_until) = interval '24 hours' ok from public.bookings where id = '${f1?.id}'`)).rows[0];
check('mudar o prazo não altera reservas já feitas', kept48?.ok === true);
r = await as(P, `update public.professionals set prepay_mode = 'nenhum', deposit_percent = null where id = '${ANA}'`);
check('profissional volta para sem sinal', r.ok, r.error);
await as(A, `select public.admin_save_booking_rules(20, 50, 24, 30)`);
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); update public.bookings set cancelled_at = now() - interval '20 minutes' where refund_status = 'pendente';`);
const nRetry = (await db.query(`select public.retry_pending_refunds() n`)).rows[0].n;
check('tarefa automática tenta de novo as devoluções pendentes', nRetry >= 3, `${nRetry} chamada(s)`);
r = await as(C, `select public.retry_pending_refunds()`);
check('tarefa de devolução fechada para clientes', !r.ok, r.error);

// 16. Extrato do parceiro (0022): números do Mercado Pago no agendamento e extrato calculado no banco
const past = (h) => `date_trunc('day', now()) - interval '20 days' + interval '${h} hours'`;
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);
  insert into public.bookings (id, user_id, professional_id, service_id, starts_at, source, payment_method, payment_plan, mp_fee_amount) values
    ('77777777-0000-0000-0000-000000000001', '${C}', '${ANA}', '${CORTE}', ${past(9)}, 'app', 'local', null, 99);
  update public.professionals set prepay_mode = 'sinal', deposit_percent = 30 where id = '${ANA}';
  insert into public.bookings (id, user_id, professional_id, service_id, starts_at, source, payment_method, payment_plan, mp_fee_amount) values
    ('77777777-0000-0000-0000-000000000002', '${C}', '${ANA}', '${CORTE}', ${past(11)}, 'app', 'mercadopago', 'sinal', null),
    ('77777777-0000-0000-0000-000000000003', '${C}', '${ANA}', '${CORTE}', ${past(13)}, 'app', 'mercadopago', 'total', null);`);
const L = '77777777-0000-0000-0000-000000000001', SN = '77777777-0000-0000-0000-000000000002', TT = '77777777-0000-0000-0000-000000000003';
check('reserva nasce sem números de repasse forjados', (await bk(L)).mp_fee_amount === null);
await asService(`select public.mp_booking_payment_update('${SN}', 'approved', '400', 24)`);
await asService(`select public.mp_booking_payment_update('${TT}', 'approved', '401', 80)`);
r = await as(P, `select public.mp_booking_payment_fees('${SN}', 4, 1.19, 18.81, now() - interval '5 days', 'released')`);
check('profissional não grava taxa nem repasse', !r.ok, r.error);
r = await asService(`select public.mp_booking_payment_fees('${SN}', 4, 1.19, 18.81, now() - interval '5 days', 'released')`);
check('mp-webhook grava comissão, taxa e data do repasse', r.ok, r.error);
r = await as(P, `update public.bookings set mp_fee_amount = 0 where id = '${SN}'`);
check('profissional não apaga a taxa', !r.ok, r.error);
r = await as(A, `update public.bookings set money_release_date = now() where id = '${SN}'`);
check('nem o admin muda a data do repasse pela API', !r.ok, r.error);
r = await as(P, `update public.bookings set status = 'concluido' where id in ('${L}', '${SN}')`);
r = await as(P, `update public.bookings set status = 'nao_compareceu' where id = '${TT}'`);
await db.exec(`reset role; update public.professionals set prepay_mode = 'nenhum', deposit_percent = null where id = '${ANA}';`);

const win = `${past(0)}, ${past(24)}`;
r = await as(C, `select * from public.partner_statement('${ANA}', ${win})`);
check('cliente não vê o extrato do profissional', !r.ok && /próprio cadastro/.test(r.error), r.error);
r = await as(P, `select * from public.partner_statement('00000000-0000-0000-0000-000000000000', ${win})`);
check('profissional não vê o extrato de outro', !r.ok, r.error);
r = await as(P, `select * from public.partner_statement('${ANA}', ${win})`);
const rows = Object.fromEntries((r.rows ?? []).map((x) => [x.booking_id, x]));
const comm = Number((await bk(L)).commission_amount);
const n = (v) => Number(v);
check('extrato do período tem os 3 atendimentos', r.ok && r.rows.length === 3, r.ok ? `${r.rows.length} linha(s)` : r.error);
const l = rows[L], s = rows[SN], t = rows[TT];
check('pago no local: bruto no local e comissão não descontada pelo app',
  l && n(l.bruto) === 80 && n(l.pago_local) === 80 && n(l.comissao) === 0 && n(l.comissao_local) === comm && l.repasse_status === null,
  JSON.stringify(l));
check('sinal pelo app: comissão, taxa, líquido e repasse do Mercado Pago',
  s && n(s.bruto) === 80 && n(s.pago_app) === 24 && n(s.pago_local) === 56 && n(s.comissao) === 4 && n(s.taxa) === 1.19 && n(s.liquido_app) === 18.81 && s.repasse_status === 'liberado' && s.estimado === false,
  JSON.stringify(s));
check('falta com tudo pago: fica o sinal, devolução e comissão proporcional estimada',
  t && n(t.bruto) === 24 && n(t.devolvido) === 56 && n(t.comissao) === Math.round(Math.min(comm, 80) * 24 / 80 * 100) / 100 && t.estimado === true && t.repasse_status === 'aguardando',
  JSON.stringify(t));

r = await as(P, `select * from public.admin_partner_statements(${win})`);
check('profissional não vê os totais de todos', !r.ok, r.error);
r = await as(A, `select * from public.admin_partner_statements(${win})`);
const tot = r.rows?.find((x) => x.professional_id === ANA);
check('admin vê os totais por parceiro', r.ok && tot?.atendimentos === 3 && n(tot.bruto) === 184 && n(tot.pago_app) === 104 && n(tot.taxa) === 1.19 && tot.estimado === true,
  JSON.stringify(tot ?? r.error));
r = await as(A, `select count(*)::int n from public.partner_statement('${ANA}', ${win})`);
check('admin abre o extrato de um parceiro', r.ok && r.rows[0].n === 3, r.error);

// 17. Aviso antecipado de mudança na comissão (0023)
// Estado vindo da seção 13: padrão 10%, "Acordo Ana" 5% com teto R$ 2, campanha já encerrada.
const su = `reset role; select set_config('request.jwt.claim.sub', '', false);`;
const notices = async (extra = '') =>
  (await db.query(`select * from public.commission_notices where professional_id = '${ANA}' ${extra} order by created_at desc, id`)).rows;
const proNotes = async () =>
  (await db.query(`select title, body from public.notifications where user_id = '${P}' and kind = 'comissao' order by created_at desc`)).rows;

r = await as(P, `select public.admin_save_commission_notice(0)`);
check('profissional não muda o prazo do aviso', !r.ok, r.error);
r = await as(A, `select public.admin_save_commission_notice(200)`);
check('prazo do aviso tem limite', !r.ok && /0 a 180/.test(r.error), r.error);
r = await as(A, `select public.admin_save_commission_notice(30)`);
r = await as(P, `select public.commission_notice_days() d`);
check('prazo padrão de 30 dias, visível no app Pro', r.ok && r.rows[0].d === 30, r.ok ? `${r.rows[0].d} dias` : r.error);

const rule8 = (start) => `{"name":"Acordo novo Ana","kind":"regra","scope":"parceiro","professional_id":"${ANA}","percent":8,"active":true${start ? `,"starts_at":"${start}"` : ''}}`;
await db.exec(`${su} insert into public.push_tokens (token, user_id, app) values ('ExponentPushToken[pro-ana]', '${P}', 'pro') on conflict do nothing;`);
const before17 = (await notices()).length;
r = await as(P, `select * from public.admin_commission_impact('${rule8()}'::jsonb)`);
check('só o admin vê o impacto antes de salvar', !r.ok, r.error);
r = await as(A, `select * from public.admin_commission_impact('${rule8()}'::jsonb)`);
let imp = r.rows?.find((x) => x.professional_id === ANA);
check('painel mostra o aumento antes de salvar, com alerta de prazo', r.ok && imp?.kind === 'aumento' && n(imp.old_percent) === 5 && n(imp.new_percent) === 8 && imp.short_notice === true && imp.notice_days === 30,
  JSON.stringify(imp ?? r.error));
check('ver o impacto não envia aviso', (await notices()).length === before17);

const in40 = (await db.query(`select (now() + interval '40 days')::text t`)).rows[0].t;
r = await as(A, `insert into public.commission_rules (name, kind, scope, professional_id, percent, starts_at) values ('Acordo novo Ana', 'regra', 'parceiro', '${ANA}', 8, '${in40}') returning id`);
const r8 = r.rows?.[0]?.id;
let nt = (await notices())[0];
check('aumento com 40 dias gera aviso dentro do prazo', r.ok && nt?.rule_id === r8 && nt.kind === 'aumento' && n(nt.old_percent) === 5 && n(nt.new_percent) === 8 && nt.short_notice === false,
  JSON.stringify(nt ?? r.error));
let pn = (await proNotes())[0];
check('profissional recebe o aviso no app com as taxas e a data', pn?.title === 'Mudança na comissão' && /^A partir de \d\d\/\d\d\/\d{4}, a comissão Tesourinha sobre seus serviços passa de 5% para 8%/.test(pn.body) && /Reservas já feitas mantêm/.test(pn.body),
  pn?.body);
const pushed = (await db.query(`select count(*)::int n from net.calls c join public.notifications x on x.id::text = c.body->>'id'
  where x.user_id = '${P}' and x.kind = 'comissao' and c.url like '%/enviar-push'`)).rows[0].n;
check('aviso de comissão vai também por push', pushed >= 1, `${pushed} push(es)`);

r = await as(A, `update public.commission_rules set starts_at = now() + interval '3 days' where id = '${r8}'`);
const all8 = await notices(`and rule_id = '${r8}'`);
check('antecipar o aumento substitui o aviso anterior e marca "em cima da hora"',
  r.ok && all8.length === 2 && all8.filter((x) => x.superseded_at).length === 1 && all8.find((x) => !x.superseded_at)?.short_notice === true,
  JSON.stringify(all8.map((x) => [x.short_notice, !!x.superseded_at])));

const cntName = (await notices()).length;
r = await as(A, `update public.commission_rules set name = 'Acordo Ana 2027', notes = 'renomeado' where id = '${r8}'`);
check('mudar só o nome não gera aviso', r.ok && (await notices()).length === cntName);

r = await as(A, `insert into public.commission_rules (name, kind, scope, percent, starts_at, ends_at)
  values ('Dia sem taxa', 'campanha', 'global', 0, now() + interval '1 day', now() + interval '2 days') returning id`);
const dz = r.rows?.[0]?.id;
nt = (await notices(`and rule_id = '${dz}'`))[0];
pn = (await proNotes())[0];
check('campanha de 0% avisa a redução com início e fim', r.ok && nt?.kind === 'reducao' && n(nt.new_percent) === 0 && nt.ends_at !== null && pn?.title === 'Comissão menor' && /^De \d\d\/\d\d\/\d{4} a \d\d\/\d\d\/\d{4}/.test(pn.body),
  pn?.body ?? r.error);
const others = (await db.query(`select count(distinct professional_id)::int n from public.commission_notices where rule_id = '${dz}'`)).rows[0].n;
check('campanha para toda a plataforma avisa todos os profissionais ativos', others >= 2, `${others} profissional(is)`);

r = await as(A, `delete from public.commission_rules where id = '${r8}'`);
const after8 = await notices(`and rule_id = '${r8}'`);
const back = after8.find((x) => !x.superseded_at);
pn = (await proNotes())[0];
check('excluir o aumento antes de valer avisa que a taxa continua', r.ok && pn?.title === 'Aviso de comissão atualizado' && back?.kind === 'reducao' && n(back.old_percent) === 8 && n(back.new_percent) === 5 && after8.filter((x) => !x.superseded_at).length === 1,
  JSON.stringify(after8.map((x) => [x.kind, x.old_percent, x.new_percent, !!x.superseded_at])));

r = await as(A, `update public.commission_rules set max_amount = null where name = 'Acordo Ana'`);
pn = (await proNotes())[0];
check('tirar o teto conta como aumento e explica o teto', r.ok && /o teto da comissão Tesourinha sobre .* muda de R\$ 2,00 para sem teto/.test(pn?.body ?? ''), pn?.body ?? r.error);

// Lembrete 7 dias antes
r = await as(A, `insert into public.commission_rules (name, kind, scope, professional_id, percent, starts_at) values ('Reajuste Ana', 'regra', 'parceiro', '${ANA}', 9, now() + interval '5 days') returning id`);
const rj = r.rows?.[0]?.id;
await db.exec(`${su} update public.commission_notices set created_at = now() - interval '25 days' where rule_id = '${rj}';`);
r = await as(C, `select public.remind_commission_increases()`);
check('cliente não dispara os lembretes', !r.ok, r.error);
await db.exec(su);
const sent = (await db.query(`select public.remind_commission_increases() n`)).rows[0].n;
pn = (await proNotes())[0];
check('lembrete sai 7 dias antes do aumento', sent >= 1 && /^Lembrete: comissão muda em/.test(pn?.title ?? ''), `${sent} lembrete(s) · ${pn?.title}`);
const again = (await db.query(`select public.remind_commission_increases() n`)).rows[0].n;
check('lembrete não se repete', again === 0, `${again}`);
check('tarefa diária de lembrete agendada', (await db.query(`select count(*)::int n from cron.job where jobname = 'lembrete-comissao'`)).rows[0].n === 1);

// Quem vê o quê
r = await as(P, `select count(*)::int n from public.commission_notices where professional_id <> '${ANA}'`);
check('profissional só vê os próprios avisos', r.ok && r.rows[0].n === 0, r.ok ? `${r.rows[0].n}` : r.error);
r = await as(C, `select count(*)::int n from public.commission_notices`);
check('cliente não vê avisos de comissão', r.ok && r.rows[0].n === 0, r.error);
r = await as(P, `update public.commission_notices set short_notice = false`);
const stillShort = (await db.query(`select count(*)::int n from public.commission_notices where short_notice`)).rows[0].n;
check('profissional não altera avisos', !r.ok || stillShort > 0, r.error);
r = await as(A, `insert into public.commission_notices (rule_name, professional_id, kind, old_percent, new_percent, effective_at, notice_days) values ('x', '${ANA}', 'aumento', 1, 2, now(), 30)`);
check('nem o admin grava aviso pela API', !r.ok, r.error);
r = await as(A, `select count(*)::int n from public.commission_notices where short_notice`);
check('admin vê os avisos em cima da hora', r.ok && r.rows[0].n >= 1, r.error);

r = await as(P, `select * from public.my_commission() where service_id = '${CORTE}'`);
const pv = await as(A, `select * from public.commission_preview('${ANA}', '${CORTE}')`);
check('app Pro mostra a taxa de hoje de cada serviço, igual à do banco', r.ok && r.rows.length === 1 && n(r.rows[0].percent) === n(pv.rows?.[0]?.percent),
  r.ok ? `${r.rows[0]?.percent}% (${r.rows[0]?.rule_name})` : r.error);
r = await as(C, `select count(*)::int n from public.my_commission()`);
check('cliente não tem taxa de profissional', r.ok && r.rows[0].n === 0, r.error);
r = await as(C, `select * from private.commission_pick('${ANA}', '${CORTE}', now(), null, null)`);
check('funções internas do aviso fechadas para a API', !r.ok, r.error);

// 18. Campanhas por cidade, formados e boas-vindas (0024)
const rate = async () => (await as(P, `select percent, rule_name, rule_kind, ends_at from public.my_commission() where service_id = '${CORTE}'`)).rows?.[0];
const mkRule = async (cols, vals) => as(A, `insert into public.commission_rules (${cols}) values (${vals}) returning id`);
const drop = (id) => as(A, `delete from public.commission_rules where id = '${id}'`);
await db.exec(`${su} delete from public.commission_rules where scope <> 'global' or kind <> 'regra'; delete from public.commission_notices;`);
r = await as(A, `update public.professionals set tesourinha_alumni = false, city = 'São Paulo', state = 'sp', approved_at = now() - interval '100 days' where id = '${ANA}' returning city, state`);
check('admin define a cidade do profissional (UF normalizada)', r.ok && r.rows[0].state === 'SP', r.error);
check('ponto de partida: taxa padrão de 10%', n((await rate())?.percent) === 10, JSON.stringify(await rate()));

r = await as(P, `update public.professionals set city = 'Campinas' where id = '${ANA}'`);
check('profissional aprovado não troca a própria cidade', !r.ok && /cidade/.test(r.error), r.error);
r = await as(P, `update public.professionals set tesourinha_alumni = true where id = '${ANA}'`);
check('profissional não se dá o selo de formado', !r.ok, r.error);
r = await as(P, `update public.professionals set approved_at = now() where id = '${ANA}'`);
check('profissional não reinicia as boas-vindas', !r.ok, r.error);
r = await as(P, `update public.professionals set bio = 'Nova bio' where id = '${ANA}' returning bio`);
check('profissional ainda edita o próprio perfil', r.ok && r.rows[0]?.bio === 'Nova bio', r.error);

const week = `now() - interval '1 hour', now() + interval '7 days'`;
r = await mkRule('name, kind, scope, city, state, percent, starts_at, ends_at', `'Mês de SP', 'campanha', 'cidade', 'SAO  PAULO', 'SP', 3, ${week}`);
const cSP = r.rows?.[0]?.id;
check('campanha por cidade vale sem depender de acento ou maiúscula', r.ok && n((await rate()).percent) === 3, r.error ?? JSON.stringify(await rate()));
r = await mkRule('name, kind, scope, city, state, percent, starts_at, ends_at', `'Outro estado', 'campanha', 'cidade', 'São Paulo', 'RJ', 0, ${week}`);
check('cidade de mesmo nome em outro estado não vale', r.ok && n((await rate()).percent) === 3, r.error);
await drop(r.rows?.[0]?.id);
r = await as(A, `update public.professionals set city = 'Campinas' where id = '${ANA}'`);
pn = (await proNotes())[0];
check('mudar a cidade no painel muda a taxa e avisa', r.ok && n((await rate()).percent) === 10 && /passa de 3% para 10%/.test(pn?.body ?? ''), r.error ?? pn?.body);
await as(A, `update public.professionals set city = 'São Paulo' where id = '${ANA}'`);
await drop(cSP);

r = await mkRule('name, kind, scope, percent', `'Formados', 'beneficio', 'formados', 5`);
const bF = r.rows?.[0]?.id;
check('benefício de formados não vale para quem não tem o selo', r.ok && n((await rate()).percent) === 10, r.error);
r = await as(A, `update public.professionals set tesourinha_alumni = true where id = '${ANA}'`);
pn = (await proNotes())[0];
check('selo confirmado baixa a taxa e avisa', r.ok && n((await rate()).percent) === 5 && pn?.title === 'Comissão menor' && /passa de 10% para 5%/.test(pn.body), r.error ?? pn?.body);
r = await book(C, 55);
check('reserva grava a taxa do benefício', r.ok && n(r.rows[0].commission_percent) === 5 && r.rows[0].commission_rule_name === 'Formados', JSON.stringify(r.rows?.[0] ?? r.error));
r = await mkRule('name, kind, scope, percent, starts_at, ends_at', `'Dia zero', 'campanha', 'global', 0, ${week}`);
check('benefício nunca encarece: campanha de 0% continua 0%', r.ok && n((await rate()).percent) === 0, JSON.stringify(await rate()));
await drop(r.rows?.[0]?.id);
r = await mkRule('name, kind, scope, professional_id, percent, max_amount', `'Acordo com teto', 'regra', 'parceiro', '${ANA}', 10, 2`);
check('acordo com teto mais barato em reais vence o benefício', r.ok && (await rate()).rule_name === 'Acordo com teto', JSON.stringify(await rate()));
await drop(r.rows?.[0]?.id);

r = await mkRule('name, kind, scope, percent, welcome_days', `'Boas-vindas', 'beneficio', 'novos', 0, 60`);
const bN = r.rows?.[0]?.id;
check('boas-vindas não vale para parceiro antigo', r.ok && n((await rate()).percent) === 5, r.error);
r = await as(A, `select * from public.admin_commission_impact('{"id":"${bN}","welcome_days":130}'::jsonb)`);
imp = r.rows?.find((x) => x.professional_id === ANA);
check('painel prevê quem ganha com um prazo maior', r.ok && imp?.kind === 'reducao' && n(imp.new_percent) === 0, JSON.stringify(imp ?? r.error));
r = await as(A, `update public.professionals set approved_at = now() - interval '55 days' where id = '${ANA}'`);
let bv = await rate();
const daysLeft = (new Date(bv.ends_at) - Date.now()) / 864e5;
check('boas-vindas vale até a data do próprio parceiro', n(bv.percent) === 0 && bv.rule_kind === 'beneficio' && Math.abs(daysLeft - 5) < 0.1, JSON.stringify(bv));
r = await as(A, `select percent from public.commission_preview('${ANA}', '${CORTE}', now() + interval '6 days')`);
check('depois do prazo volta a taxa normal', r.ok && n(r.rows[0].percent) === 5, JSON.stringify(r.rows ?? r.error));
await db.exec(su);
const endSent = (await db.query(`select public.remind_commission_increases() n`)).rows[0].n;
pn = (await proNotes())[0];
check('lembrete antes do fim das boas-vindas diz a nova taxa', endSent === 1 && /^Lembrete/.test(pn.title) && /passa de 0% para 5%/.test(pn.body), pn?.body);
check('lembrete do fim não se repete', (await db.query(`select public.remind_commission_increases() n`)).rows[0].n === 0);

for (const [label, cols, vals] of [
  ['boas-vindas exige o prazo em dias', 'name, kind, scope, percent', `'x1', 'beneficio', 'novos', 0`],
  ['regra por cidade exige a UF', 'name, scope, city, percent', `'x2', 'cidade', 'Santos', 0`],
  ['formados só como benefício', 'name, kind, scope, percent', `'x3', 'regra', 'formados', 0`],
]) {
  r = await mkRule(cols, vals);
  check(label, !r.ok, r.error);
}

// Cadastro novo pelo app Pro, tentando se dar selo, nota e aprovação
r = await as(C2, `insert into public.professionals (profile_id, name, role, status, tesourinha_alumni, rating, reviews_count, approved_at, city, state)
  values ('${C2}', 'Nova Pro', 'Manicure', 'em_analise', true, 4.9, 500, now() - interval '1 day', 'Santos', 'sp') returning *`);
const np = r.rows?.[0];
check('cadastro novo: selo vira só declaração e nota não é forjada', r.ok && np.tesourinha_alumni === false && np.alumni_claimed === true && np.reviews_count === 0 && np.approved_at === null && np.state === 'SP', JSON.stringify(np ?? r.error));
r = await as(C2, `update public.professionals set city = 'Guarujá' where id = '${np?.id}' returning city`);
check('antes da aprovação, corrige a própria cidade', r.ok && r.rows[0]?.city === 'Guarujá', r.error);
r = await as(A, `update public.professionals set status = 'aprovado' where id = '${np?.id}' returning approved_at`);
const welcome = (await db.query(`select title, body from public.notifications where user_id = '${C2}' and kind = 'comissao'`)).rows[0];
check('aprovação inicia as boas-vindas e avisa até quando', r.ok && r.rows[0].approved_at !== null && /até \d\d\/\d\d\/\d{4}, sua comissão Tesourinha é de 0%/.test(welcome?.body ?? ''), welcome?.body ?? r.error);
const first = r.rows?.[0]?.approved_at;
await as(A, `update public.professionals set status = 'suspenso' where id = '${np?.id}'`);
r = await as(A, `update public.professionals set status = 'aprovado' where id = '${np?.id}' returning approved_at`);
check('suspender e reaprovar não reinicia as boas-vindas', r.ok && String(r.rows[0].approved_at) === String(first), r.error);
r = await as(C2, `select public.delete_my_account()`);
check('profissional consegue excluir a própria conta', r.ok, r.error);

// 19. Pacote de segurança (0025)
const asAnon = async (sql) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;`);
  try {
    return { ok: true, rows: (await db.query(sql)).rows };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    await db.exec('reset role;');
  }
};
await db.exec(su);
const fnSecret = (await db.query(`select decrypted_secret s from vault.decrypted_secrets where name = 'functions_secret'`)).rows[0]?.s;
check('segredo das funções sorteado no cofre', /^[0-9a-f]{64}$/.test(fnSecret ?? ''));
r = await asService(`select public.check_function_secret('${fnSecret}') a, public.check_function_secret('${'0'.repeat(64)}') b, public.check_function_secret('') c, public.check_function_secret(null) d`);
check('função só aceita o segredo certo', r.ok && r.rows[0].a === true && r.rows[0].b === false && r.rows[0].c === false && r.rows[0].d === false, JSON.stringify(r.rows ?? r.error));
r = await as(A, `select public.check_function_secret('x')`);
check('nem o admin testa o segredo pela API', !r.ok, r.error);
const noSecret = (await db.query(`select count(*)::int n from net.calls where headers->>'x-tesourinha-secret' is distinct from '${fnSecret}'`)).rows[0].n;
const sentTo = (await db.query(`select count(*) filter (where url like '%/enviar-push')::int push, count(*) filter (where url like '%/mp-devolver')::int devolver from net.calls`)).rows[0];
check('toda chamada do banco às funções leva o segredo', noSecret === 0 && sentTo.push > 0 && sentTo.devolver > 0, JSON.stringify(sentTo));

const WS = 'f'.repeat(64);
r = await as(P, `select public.admin_save_webhook_secret('${WS}')`);
check('profissional não troca a assinatura dos avisos', !r.ok, r.error);
r = await as(A, `select public.admin_save_webhook_secret('curta')`);
check('assinatura em formato errado é recusada', !r.ok && /inválida/.test(r.error), r.error);
r = await as(A, `select public.admin_save_webhook_secret('${WS}')`);
const wset = (await as(A, `select * from public.payment_settings`)).rows[0];
check('admin salva a assinatura e o painel só vê a data', r.ok && wset.mp_webhook_secret_set_at !== null && !JSON.stringify(wset).includes(WS), r.error);
r = await as(A, `select public.mp_webhook_secret()`);
check('nem o admin lê a assinatura pela API', !r.ok, r.error);
r = await asService(`select public.mp_webhook_secret() s`);
check('mp-webhook lê a assinatura', r.ok && r.rows[0].s === WS, r.error);
await asService(`select public.mp_webhook_seen(false)`);
r = await as(A, `select * from public.admin_webhook_status()`);
check('painel mostra o último aviso recusado', r.ok && r.rows[0].rejected_at !== null && r.rows[0].accepted_at === null, r.error);
r = await as(C, `select * from public.admin_webhook_status()`);
check('cliente não vê a situação dos avisos', !r.ok, r.error);
await as(A, `select public.admin_save_webhook_secret('')`);
r = await asService(`select public.mp_webhook_secret() s`);
check('admin remove a assinatura', r.ok && r.rows[0].s === null, r.error);

r = await asAnon(`select public.points_summary('${C}')`);
check('visitante não lê os pontos de ninguém', !r.ok, r.error);
r = await as(C2, `select public.points_summary('${C}')`);
check('cliente não lê os pontos de outra pessoa', !r.ok, r.error);
r = await as(C, `select public.points_summary() p`);
check('cliente vê os próprios pontos', r.ok && typeof r.rows[0].p.balance === 'number', r.error);

const definerViews = (await db.query(`select count(*)::int n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
  and coalesce(c.reloptions::text, '') not like '%security_invoker=true%'`)).rows[0].n;
check('nenhuma view pública ignora as regras de acesso', definerViews === 0, `${definerViews}`);
const noRls = (await db.query(`select string_agg(relname, ', ') t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`)).rows[0].t;
check('toda tabela pública tem RLS', noRls === null, noRls ?? 'ok');
r = await asAnon(`select * from public.professional_busy_slots where professional_id = '${ANA}'`);
check('visitante vê horários ocupados, sem dizer de quem', r.ok && r.rows.length > 0 && Object.keys(r.rows[0]).sort().join() === 'duration_min,professional_id,starts_at', r.ok ? `${r.rows.length} horário(s)` : r.error);
r = await asAnon(`select count(*)::int n from public.bookings`);
check('visitante não lê os agendamentos', !r.ok || r.rows[0].n === 0, r.error);
await db.exec(`${su} insert into public.time_off (professional_id, day) values ('${ANA}', current_date + 20) on conflict do nothing;`);
r = await asAnon(`select count(*)::int n from public.professional_days_off where professional_id = '${ANA}'`);
check('visitante vê as folgas de profissional ativo', r.ok && r.rows[0].n > 0, r.error);
await db.exec(`${su} update public.professionals set active = false where id = '${ANA}';`);
r = await asAnon(`select (select count(*) from public.professional_busy_slots where professional_id = '${ANA}')::int a, (select count(*) from public.professional_days_off where professional_id = '${ANA}')::int b`);
check('agenda de profissional fora do app não aparece', r.ok && r.rows[0].a === 0 && r.rows[0].b === 0, r.error);
await db.exec(`${su} update public.professionals set active = true where id = '${ANA}';`);

await db.exec(`${su} insert into public.course_classes (course_id, title, starts_at, ends_at) values ('${course.id}', 'Aula teste', now() + interval '1 day', now() + interval '26 hours');`);
const student = (await db.query(`select user_id from public.enrollments where course_id = '${course.id}' and status in ('inscrito', 'concluído') limit 1`)).rows[0]?.user_id;
r = await as(student, `select * from public.my_course_classes`);
check('aluno vê as próprias aulas, sem o código da chamada', !!student && r.ok && r.rows.length > 0 && !('check_in_code' in r.rows[0]), r.error ?? (student ? '' : 'sem aluno'));
r = await as(A, `select count(*)::int n from public.my_course_classes`);
check('quem não é aluno não vê aulas', r.ok && r.rows[0].n === 0, r.error);
r = await asAnon(`select * from public.my_course_classes`);
check('visitante não vê aulas', !r.ok || r.rows.length === 0, r.error);
r = await asAnon(`select taken from public.course_enrollment_counts where course_id = '${course.id}'`);
check('visitante vê quantas vagas foram ocupadas', r.ok && r.rows.length === 1 && r.rows[0].taken >= 1, JSON.stringify(r.rows ?? r.error));

// 20. Atendimento a domicílio (0026)
await db.exec(`${su} delete from public.time_off where professional_id = '${ANA}';`);
const cepSave = (cep, street, lat, lng) => `select public.cep_save('${cep}', '${street}', 'Centro', 'São Paulo', 'SP', ${lat}, ${lng})`;
r = await asService(cepSave('01001000', 'Praça da Sé', -23.55, -46.634));
await asService(cepSave('01310100', 'Avenida Paulista', -23.5614, -46.6559)); // ~2,6 km em linha reta
await asService(cepSave('13010000', 'Rua em Campinas', -22.9056, -47.0608)); // ~84 km
check('servidor guarda a posição do CEP', r.ok, r.error);
r = await as(C, cepSave('01001999', 'Falsa', -23.55, -46.634));
check('cliente não inventa a posição de um CEP', !r.ok, r.error);

const saveHome = (on, fee = "'km', 3") => `select public.save_home_service(${on}, '01001-000', 10, ${fee}, 30)`;
r = await as(C, saveHome(true));
check('cliente não configura domicílio', !r.ok, r.error);
r = await as(P, saveHome(true, `'fixa', 500`));
check('taxa de deslocamento tem limite', !r.ok && /200/.test(r.error), r.error);
r = await as(P, saveHome(true));
check('profissional liga o domicílio', r.ok, r.error);
r = await as(C, `select * from public.home_service_settings`);
check('cliente não vê o ponto de partida do profissional', r.ok && r.rows.length === 0, r.error);
r = await as(P, `update public.home_service_settings set fee = 9999`);
check('configuração de domicílio só muda pela função', !r.ok, r.error);

const addr = (uid, cep) => as(uid, `select public.save_my_address('Casa', '${cep}', 'Rua digitada', '100', 'ap 12', null, null) id`);
const near = (await addr(C, '01310-100')).rows?.[0]?.id;
const far = (await addr(C, '13010000')).rows?.[0]?.id;
r = await as(C, `select street, city from public.client_addresses where id = '${near}'`);
check('rua vem do CEP, não do que foi digitado', r.rows?.[0]?.street === 'Avenida Paulista', JSON.stringify(r.rows ?? r.error));
r = await addr(C, '99999999');
check('endereço exige CEP consultado', !r.ok, r.error);
r = await as(C2, `select * from public.client_addresses`);
check('cliente não vê endereço de outra pessoa', r.ok && r.rows.length === 0, r.error);
r = await as(P, `select * from public.client_addresses`);
check('profissional não lê os endereços dos clientes', r.ok && r.rows.length === 0, r.error);
r = await as(C, `update public.client_addresses set lat = -23.55 where id = '${near}'`);
check('cliente não altera a posição do endereço', !r.ok, r.error);

r = await as(C, `select * from public.home_service_quote('${ANA}', '${near}')`);
check('orçamento: 3 km a R$ 3 por km', r.ok && r.rows[0]?.available === true && r.rows[0].distance_km === 3 && Number(r.rows[0].fee) === 9, JSON.stringify(r.rows ?? r.error));
r = await as(C, `select * from public.home_service_quote('${ANA}', '${far}')`);
check('orçamento avisa endereço fora do raio', r.ok && r.rows[0]?.available === false, JSON.stringify(r.rows ?? r.error));
r = await as(C2, `select * from public.home_service_quote('${ANA}', '${near}')`);
check('orçamento não aceita endereço de outra pessoa', r.ok && r.rows.length === 0, r.error);

const homeAt = (h) => `date_trunc('day', now()) + interval '40 days ${h} hours'`;
const homeBook = (uid, h, address, extra = '', vals = '') => as(uid, `insert into public.bookings (user_id, professional_id, service_id, starts_at, place, address_id${extra})
  values ('${uid}', '${ANA}', '${CORTE}', ${homeAt(h)}, 'domicilio', ${address ? `'${address}'` : 'null'}${vals}) returning *`);
r = await homeBook(C, 12, near);
check('serviço só no local recusa domicílio', !r.ok && /não é feito a domicílio/.test(r.error), r.error);
await as(P, `update public.professional_services set place = 'ambos' where professional_id = '${ANA}' and service_id = '${CORTE}'`);
r = await homeBook(C, 12, far);
check('endereço fora do raio é recusado', !r.ok && /fora da área/.test(r.error), r.error);
r = await homeBook(C2, 12, near);
check('reserva não usa endereço de outra pessoa', !r.ok && /Escolha o endereço/.test(r.error), r.error);
const base = Number((await db.query(`select coalesce(ps.price, s.price_from) p from public.services s join public.professional_services ps on ps.service_id = s.id and ps.professional_id = '${ANA}' where s.id = '${CORTE}'`)).rows[0].p);
r = await homeBook(C, 12, near, ', travel_fee, travel_min, distance_km', ', 0, 0, 1');
const hb = r.rows?.[0];
check('taxa, trajeto e preço são do servidor', r.ok && Number(hb.travel_fee) === 9 && Number(hb.price) === base + 9 && hb.travel_min === 30 && hb.distance_km === 3 && hb.home_area === 'Centro, São Paulo', r.error ?? JSON.stringify({ fee: hb?.travel_fee, price: hb?.price, base }));

// Comissão sobre o deslocamento: desligada por padrão, opção do admin, gravada na reserva
const amt = async (id) => (await db.query(`select commission_percent::float p, commission_amount::float a, commission_on_travel t, price::float price, travel_fee::float fee, deposit_amount::float dep from public.bookings where id = '${id}'`)).rows[0];
await db.exec(`${su} create temp table regras_antes as select id from public.commission_rules where active; update public.commission_rules set active = false where active;
  insert into public.commission_rules (name, kind, scope, professional_id, percent) values ('Acordo domicílio', 'regra', 'parceiro', '${ANA}', 50);`);
r = await homeBook(C, 16, near);
const off = await amt(r.rows?.[0]?.id);
const offId = r.rows?.[0]?.id;
check('padrão: comissão só sobre o serviço, sem o deslocamento', off && off.t === false && off.p === 50 && off.a === Math.round(base * off.p) / 100, JSON.stringify(off ?? r.error));
r = await as(P, `select public.admin_save_commission_on_travel(true)`);
check('profissional não muda a comissão do deslocamento', !r.ok, r.error);
r = await as(A, `select public.admin_save_commission_on_travel(true)`);
const travelNotes = (await db.query(`select count(*)::int n from public.notifications where user_id = '${P}' and title = 'Comissão no atendimento a domicílio'`)).rows[0].n;
check('admin liga e quem atende a domicílio é avisado', r.ok && travelNotes === 1, r.error);
r = await as(A, `select public.admin_save_commission_on_travel(true)`);
check('salvar sem mudar não repete o aviso', (await db.query(`select count(*)::int n from public.notifications where user_id = '${P}' and title = 'Comissão no atendimento a domicílio'`)).rows[0].n === 1);
check('mudança fica na auditoria', (await db.query(`select count(*)::int n from public.audit_log where after->>'commission_on_travel' = 'true' and before->>'commission_on_travel' = 'false'`)).rows[0].n === 1);
r = await homeBook(C, 20, near, ', commission_on_travel', ', false');
const on = await amt(r.rows?.[0]?.id);
check('ligada: comissão sobre serviço e deslocamento, sem o app decidir', on && on.t === true && on.p === 50 && on.a === Math.round((base + 9) * on.p) / 100, JSON.stringify(on ?? r.error));
check('reserva anterior mantém a comissão', JSON.stringify(await amt(offId)) === JSON.stringify(off));
r = await as(A, `update public.bookings set commission_on_travel = true where id = '${offId}'`);
check('nem o admin muda a base da comissão de uma reserva', !r.ok, r.error);
await as(A, `select public.admin_save_commission_on_travel(false)`);
// Sinal: a mínima cobre a comissão, com a mesma base (50% de comissão > sinal padrão)
await db.exec(`${su} insert into public.mp_accounts (professional_id, mp_user_id) values ('${ANA}', 'mp-dom') on conflict do nothing; update public.professionals set prepay_mode = 'sinal' where id = '${ANA}';`);
r = await homeBook(C, 24, near, ', payment_method, payment_plan', `, 'mercadopago', 'sinal'`);
const dep = await amt(r.rows?.[0]?.id);
check('sinal cobre a comissão calculada sem o deslocamento', dep && dep.p === 50 && dep.dep === dep.a && dep.a === Math.round(base * dep.p) / 100, JSON.stringify(dep ?? r.error));
await db.exec(`${su} delete from public.bookings where id in ('${offId}', '${r.rows?.[0]?.id}'); delete from public.commission_rules where name = 'Acordo domicílio'; update public.commission_rules set active = true where id in (select id from regras_antes); drop table regras_antes; update public.professionals set prepay_mode = 'nenhum' where id = '${ANA}';`);

await db.exec(su);
const homeNote = (await db.query(`select body from public.notifications where user_id = '${P}' and kind = 'novo_agendamento' and link = '/appointment/${hb?.id}'`)).rows[0]?.body;
check('aviso diz que é a domicílio, sem o endereço', /a domicílio/.test(homeNote ?? '') && !/Paulista/.test(homeNote), homeNote);

const localAt = (h) => as(C, `insert into public.bookings (user_id, professional_id, service_id, starts_at) values ('${C}', '${ANA}', '${CORTE}', ${homeAt(h)}) returning id, place, travel_fee`);
r = await localAt(13);
check('trajeto de volta bloqueia a agenda', !r.ok && /reservado/.test(r.error), r.error);
r = await localAt(11);
check('trajeto de ida bloqueia a agenda', !r.ok && /reservado/.test(r.error), r.error);
r = await localAt(13.5);
check('depois do trajeto o horário está livre', r.ok && r.rows[0].place === 'local' && r.rows[0].travel_fee === null, r.error);
r = await asAnon(`select duration_min from public.professional_busy_slots where professional_id = '${ANA}' and starts_at = ${homeAt(11.5)}`);
check('agenda pública mostra o trajeto como ocupado', r.ok && r.rows[0]?.duration_min === 120, JSON.stringify(r.rows ?? r.error));

const readAddr = (uid) => as(uid, `select street, number from public.booking_addresses where booking_id = '${hb?.id}'`);
const payState = (method, status) => db.exec(`${su} update public.bookings set payment_method = '${method}', payment_status = '${status}' where id = '${hb?.id}';`);
await payState('mercadopago', 'pendente');
r = await readAddr(P);
check('sem pagamento, profissional ainda não vê o endereço', r.ok && r.rows.length === 0, JSON.stringify(r.rows ?? r.error));
await payState('mercadopago', 'aprovado');
r = await readAddr(P);
check('com a reserva paga, profissional vê o endereço', r.ok && r.rows[0]?.number === '100', JSON.stringify(r.rows ?? r.error));
r = await readAddr(C2);
check('outra pessoa não vê o endereço do atendimento', r.ok && r.rows.length === 0, JSON.stringify(r.rows ?? r.error));
await payState('local', 'pendente');
r = await as(P, `update public.bookings set travel_fee = 0, place = 'local' where id = '${hb?.id}'`);
check('profissional não muda o local nem a taxa', !r.ok, r.error);
r = await as(C, `delete from public.client_addresses where id = '${near}'`);
r = await readAddr(C);
check('apagar o endereço salvo não some com o da reserva', r.ok && r.rows.length === 1, r.error);
r = await as(C, `update public.bookings set status = 'cancelado' where id = '${hb?.id}' returning status`);
check('cliente cancela atendimento a domicílio', r.ok && r.rows[0]?.status === 'cancelado', r.error);
r = await readAddr(P);
check('cancelado, profissional deixa de ver o endereço', r.ok && r.rows.length === 0, JSON.stringify(r.rows ?? r.error));
await as(P, `update public.professional_services set place = 'domicilio' where professional_id = '${ANA}' and service_id = '${CORTE}'`);
r = await localAt(18);
check('serviço só a domicílio recusa atendimento no local', !r.ok && /só a domicílio/.test(r.error), r.error);
await as(P, saveHome(false));
const near2 = (await addr(C, '01310100')).rows?.[0]?.id;
r = await homeBook(C, 18, near2);
check('domicílio desligado recusa novas reservas', !r.ok && /não está atendendo/.test(r.error), r.error);
await as(P, `update public.professional_services set place = 'local' where professional_id = '${ANA}' and service_id = '${CORTE}'`);
r = await as(P, `select public.delete_my_account()`);
const leftover = (await db.query(`select count(*)::int n from public.home_service_settings where professional_id = '${ANA}'`)).rows[0].n;
check('excluir a conta apaga o ponto de partida', r.ok && leftover === 0, r.error);

const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
process.exit(failed ? 2 : 0);
