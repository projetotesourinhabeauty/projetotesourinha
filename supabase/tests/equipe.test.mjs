// Testes da equipe do painel: administradores, subadministradores e operadores (migração 0029).
import { A, ANA, C, C2, CORTE, P, as, asAnon, check, db, finish, su } from './base.mjs';

const one = async (sql) => (await db.query(sql)).rows[0];
const S = '66666666-6666-6666-6666-666666666666'; // subadministradora
const O = '77777777-7777-7777-7777-777777777777'; // operador
const A2 = '88888888-8888-8888-8888-888888888888'; // segundo administrador
await db.exec(`${su} insert into auth.users (id, email, raw_user_meta_data) values ('${S}', 's@x.com', '{"full_name":"Sub"}'), ('${O}', 'o@x.com', '{"full_name":"Operador"}'), ('${A2}', 'a2@x.com', '{"full_name":"Admin Dois"}');
  insert into public.bookings (id, user_id, professional_id, service_id, starts_at, source, price) values
    ('aaaaaaaa-0000-0000-0000-000000000001', '${C}', '${ANA}', '${CORTE}', now() + interval '3 days', 'app', 80),
    ('aaaaaaaa-0000-0000-0000-000000000002', '${O}', '${ANA}', '${CORTE}', now() + interval '4 days', 'app', 80);`);
const B1 = 'aaaaaaaa-0000-0000-0000-000000000001';
const BO = 'aaaaaaaa-0000-0000-0000-000000000002';
const set = (by, who, level, modules = {}) => as(by, `select public.admin_set_team('${who}', ${level ? `'${level}'` : 'null'}, '${JSON.stringify(modules)}')`);
/** Linhas que a pessoa enxerga; -1 quando dá erro. */
const n = async (uid, from) => { const x = await as(uid, `select count(*)::int n from ${from}`); return x.ok ? x.rows[0].n : -1; };
/** Linhas que a pessoa conseguiu mudar; 0 quando é barrada. */
const w = async (uid, sql) => { const x = await as(uid, sql); return x.ok ? x.rows.length : 0; };
let r;

// ---------- Quem dá acesso ----------
r = await set(C, C, 'admin');
check('cliente não vira administrador', !r.ok, r.error);
r = await asAnon(`select public.admin_set_team('${C}', 'admin')`);
check('visitante não chama a função da equipe', !r.ok, r.error);
r = await as(C, `insert into public.panel_team (user_id, level) values ('${C}', 'subadmin')`);
check('ninguém grava direto na tabela da equipe', !r.ok, r.error);
r = await as(A, `insert into public.panel_team (user_id, level) values ('${C}', 'subadmin')`);
check('nem o administrador grava sem passar pela função', !r.ok, r.error);
r = await set(A, O, 'operador', {});
check('operador precisa de pelo menos uma tela', !r.ok, r.error);
r = await set(A, O, 'operador', { comissoes: 'editar' });
check('operador não recebe Comissões', !r.ok, r.error);
r = await set(A, O, 'operador', { loja: 'tudo' });
check('permissão desconhecida é recusada', !r.ok, r.error);
r = await set(A, O, 'dono');
check('nível desconhecido é recusado', !r.ok, r.error);
r = await set(A, O, 'operador', { agendamentos: 'ver', repasses: 'editar' });
check('administrador cria operador', r.ok, r.error);
check('repasses fica só para consulta', (await one(`select modules m from public.panel_team where user_id = '${O}'`)).m.repasses === 'ver');
r = await set(A, S, 'subadmin');
check('administrador cria subadministrador', r.ok, r.error);
r = await set(S, C, 'operador', { loja: 'ver' });
check('subadministrador não dá acesso a ninguém', !r.ok, r.error);
r = await set(S, S, 'admin');
check('subadministrador não se promove', !r.ok, r.error);
r = await as(S, `update public.profiles set role = 'admin' where id = '${S}' returning id`);
check('subadministrador não muda o próprio papel no perfil', !r.ok || r.rows.length === 0, r.error);
check('mudança de acesso fica na auditoria, com quem fez', (await one(`select count(*)::int n from public.audit_log where table_name = 'equipe' and actor = '${A}'`)).n === 2);
check('operador vê só o próprio acesso', (await n(O, 'public.panel_team')) === 1);
check('administrador vê a equipe toda', (await n(A, 'public.panel_team')) === 2);

// ---------- Operador só com consulta em Agendamentos ----------
check('operador vê os agendamentos', (await n(O, 'public.bookings')) === 2);
check('só com "ver", não muda agendamento', (await w(O, `update public.bookings set status = 'concluido' where id = '${B1}' returning id`)) === 0);
check('vê o cliente do agendamento, mas não o cadastro todo', (await n(O, `public.profiles where id = '${C}'`)) === 1 && (await n(O, `public.profiles where id in ('${C2}', '${A}')`)) === 0);
r = await as(O, `select * from public.admin_partner_statements(now() - interval '30 days', now() + interval '30 days')`);
check('operador com Repasses abre os totais', r.ok, r.error);
check('operador sem Vagas, Cursos e Loja não vê candidaturas, inscrições e pedidos', (await n(O, `public.applications where user_id <> '${O}'`)) === 0 && (await n(O, `public.enrollments where user_id <> '${O}'`)) === 0 && (await n(O, `public.orders where user_id <> '${O}'`)) === 0);
r = await as(O, `select public.admin_create_prive_invite('x')`);
check('operador sem Privé não cria convite', !r.ok, r.error);
r = await as(O, `select public.points_summary('${C}')`);
check('operador sem Pontos não vê o saldo de ninguém', !r.ok, r.error);

// ---------- Editando Agendamentos ----------
await set(A, O, 'operador', { agendamentos: 'editar' });
check('trocar as telas tira as antigas', !(await as(O, `select * from public.admin_partner_statements(now(), now())`)).ok);
r = await as(O, `update public.bookings set price = 1 where id = '${B1}' returning id`);
check('operador não muda o preço do agendamento', !r.ok, r.error);
r = await as(O, `update public.bookings set status = 'cancelado' where id = '${B1}' returning cancelled_by c`);
check('operador cancela, e fica registrado como equipe', r.ok && r.rows[0]?.c === 'admin', r.error);
r = await as(O, `update public.bookings set status = 'concluido' where id = '${BO}' returning id`);
check('no próprio agendamento valem as regras de cliente', !r.ok, r.error);
r = await as(O, `update public.bookings set status = 'cancelado' where id = '${BO}' returning cancelled_by c`);
check('cancelar o próprio conta como cliente (sinal retido)', r.ok && r.rows[0]?.c === 'cliente', r.error);
check('operador não edita serviços, produtos nem profissionais',
  (await w(O, `update public.services set price_from = 1 returning id`)) === 0
  && (await w(O, `insert into public.products (name, price) values ('x', 1) returning id`)) === 0
  && (await w(O, `update public.professionals set bio = 'x' returning id`)) === 0);

// ---------- Subadministrador ----------
check('subadministrador vê todas as pessoas', (await n(S, 'public.profiles')) === (await one('select count(*)::int n from public.profiles')).n);
check('subadministrador edita serviço, curso e vaga',
  (await w(S, `update public.services set description = 'x' where id = '${CORTE}' returning id`)) === 1
  && (await w(S, `update public.courses set subtitle = 'x' returning id`)) > 0
  && (await w(S, `update public.jobs set salary = 'x' returning id`)) > 0);
r = await as(S, `update public.professionals set status = 'suspenso', active = false where id = '${ANA}' returning id`);
const susp = r.ok && r.rows.length === 1;
r = await as(S, `update public.professionals set status = 'aprovado', active = true, city = 'Santos', state = 'SP' where id = '${ANA}' returning id`);
check('subadministrador suspende, aprova e muda a cidade do profissional', susp && r.ok && r.rows.length === 1, r.error);
r = await as(S, `update public.professionals set rating = 1 where id = '${ANA}'`);
check('nota do profissional continua travada', !r.ok, r.error);
r = await as(S, `update public.professionals set profile_id = '${S}' where id = '${ANA}'`);
check('subadministrador não assume o cadastro de um profissional', !r.ok, r.error);
r = await as(S, `insert into public.professionals (name, role, status, tesourinha_alumni, rating) values ('Nova', 'Manicure', 'aprovado', true, 1) returning status, tesourinha_alumni a, rating::float r, approved_at`);
check('cadastra profissional aprovado, com selo e nota padrão', r.ok && r.rows[0].status === 'aprovado' && r.rows[0].a && r.rows[0].r === 5 && r.rows[0].approved_at, r.error);
r = await as(S, `insert into public.professionals (name, role, status, profile_id) values ('Eu', 'Barbeira', 'aprovado', '${S}')`);
check('não aprova o próprio cadastro ao criar', !r.ok, r.error);
r = await as(S, `insert into public.professionals (name, role, status, profile_id, tesourinha_alumni) values ('Eu', 'Barbeira', 'em_analise', '${S}', true) returning tesourinha_alumni a`);
check('no próprio cadastro o selo espera conferência', r.ok && r.rows[0].a === false, r.error);
r = await as(S, `update public.professionals set status = 'aprovado' where profile_id = '${S}'`);
check('não aprova o próprio cadastro depois', !r.ok, r.error);

check('comissões, pagamentos, ajustes e auditoria ficam fora',
  (await n(S, 'public.commission_rules')) === 0 && (await n(S, 'public.payment_settings')) === 0
  && (await n(S, 'public.app_settings')) === 0 && (await n(S, 'public.audit_log')) === 0);
check('não cria regra de comissão', (await w(S, `insert into public.commission_rules (name, kind, scope, percent) values ('x', 'regra', 'global', 0) returning id`)) === 0);
r = await as(S, `select public.admin_save_payment_settings(null, null, null, null)`);
check('não grava credenciais de pagamento', !r.ok, r.error);
check('subadministrador não passa em is_admin', (await as(S, 'select public.is_admin() a')).rows[0].a === false);
check('panel_can não abre telas reservadas', (await as(S, `select public.panel_can('comissoes') or public.panel_can('ajustes') or public.panel_can('pagamentos') or public.panel_can('equipe') a`)).rows[0].a === false);

r = await as(S, `insert into public.points_ledger (user_id, delta, reason, description, ref_id) values ('${C}', 50, 'ajuste', 'Bônus', gen_random_uuid()) returning id`);
check('lança pontos para cliente, com auditoria', r.ok && (await one(`select count(*)::int n from public.audit_log where table_name = 'points_ledger' and actor = '${S}'`)).n === 1, r.error);
r = await as(S, `insert into public.points_ledger (user_id, delta, reason, description, ref_id) values ('${S}', 5000, 'ajuste', 'Para mim', gen_random_uuid())`);
check('não lança pontos para si', !r.ok, r.error);
r = await as(S, `select public.admin_set_prive_member('${S}', true)`);
check('não se inclui no Privé', !r.ok, r.error);
r = await as(S, `select public.admin_set_prive_member('${C2}', true)`);
check('inclui cliente no Privé', r.ok, r.error);

// ---------- Loja ----------
await db.exec(`${su} insert into public.orders (id, user_id, subtotal, total) values ('bbbbbbbb-0000-0000-0000-000000000001', '${C}', 100, 100), ('bbbbbbbb-0000-0000-0000-000000000002', '${O}', 100, 100);`);
await set(A, O, 'operador', { loja: 'editar' });
r = await as(O, `update public.orders set status = 'pago', payment_status = 'aprovado' where user_id = '${C}' returning id`);
check('operador da Loja dá andamento ao pedido', r.ok && r.rows.length === 1, r.error);
r = await as(O, `update public.orders set total = 1 where user_id = '${C}' returning id`);
check('operador da Loja não muda o valor do pedido', !r.ok, r.error);
check('operador não marca o próprio pedido como pago', (await w(O, `update public.orders set status = 'pago' where user_id = '${O}' returning id`)) === 0);
r = await as(O, `select public.cancel_my_order('bbbbbbbb-0000-0000-0000-000000000002')`);
check('operador ainda usa o app como cliente', r.ok && (await one(`select status s from public.orders where user_id = '${O}'`)).s === 'cancelado', r.error);

// ---------- Cursos e arquivos ----------
const file = (uid, bucket, name) => as(uid, `insert into storage.objects (bucket_id, name) values ('${bucket}', '${name}')`);
check('operador da Loja envia foto do painel, mas não material de curso', (await file(O, 'fotos', 'admin/p.jpg')).ok && !(await file(O, 'materiais', 'x.pdf')).ok);
await set(A, O, 'operador', { cursos: 'ver' });
check('com Cursos só para ver, não envia nada', !(await file(O, 'fotos', 'admin/q.jpg')).ok && !(await file(O, 'materiais', 'x.pdf')).ok);
const course = (await one('select id from public.courses limit 1')).id;
await db.exec(`${su} insert into public.enrollments (user_id, course_id) values ('${C}', '${course}'), ('${S}', '${course}');`);
check('vê a turma, sem emitir certificado', (await n(O, `public.enrollments where user_id = '${C}'`)) === 1 && (await w(O, `update public.enrollments set status = 'concluído' where user_id = '${C}' returning id`)) === 0);
check('subadministrador emite certificado de aluno, nunca o próprio',
  (await w(S, `update public.enrollments set status = 'concluído' where user_id = '${C}' returning id`)) === 1
  && (await w(S, `update public.enrollments set status = 'concluído' where user_id = '${S}' returning id`)) === 0);

// ---------- Administradores ----------
r = await set(A, A, 'operador', { loja: 'ver' });
check('administrador não muda o próprio acesso', !r.ok, r.error);
r = await set(A, A2, 'admin');
check('administrador cria outro administrador', r.ok && (await as(A2, 'select public.is_admin() a')).rows[0].a === true, r.error);
await set(A, S, 'admin');
check('quem vira administrador sai da lista de níveis menores', (await one(`select count(*)::int n from public.panel_team where user_id = '${S}'`)).n === 0);
r = await set(A2, S, null);
check('acesso retirado para na hora', r.ok && (await as(S, 'select public.is_admin() a')).rows[0].a === false && (await n(S, `public.bookings where user_id <> '${S}'`)) === 0, r.error);
await set(A, P, 'admin');
await set(A, P, null);
check('profissional que deixa de ser administrador volta a ser profissional', (await one(`select role r from public.profiles where id = '${P}'`)).r === 'profissional');

// ---------- E-mail do perfil ----------
r = await as(C, `update public.profiles set email = 'gestor@empresa.com', city = 'Santos' where id = '${C}' returning email, city`);
check('ninguém troca o e-mail do perfil para se passar por outro', r.ok && r.rows[0].email === 'c@x.com' && r.rows[0].city === 'Santos', r.error);

finish();
