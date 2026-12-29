// Testes da Fase 4: Ajustes, Pet Show e Tesourinha Privé (migrações 0027 e 0028).
import { A, ANA, C, C2, CORTE, P, as, asAnon, check, db, finish, su } from './base.mjs';

const one = async (sql) => (await db.query(sql)).rows[0];
const notes = async (uid, title) => (await one(`select count(*)::int n from public.notifications where user_id = '${uid}' and title = '${title}'`)).n;
const at = (days, h) => `date_trunc('day', now()) + interval '${days} days ${h} hours'`;
let r;

// ---------- Ajustes ----------
r = await asAnon(`select * from public.app_config`);
check('app lê os ajustes públicos, com as duas áreas ligadas', r.ok && r.rows[0]?.pet_area === 'ligada' && r.rows[0].prive_area === 'ligada' && !('concierge_whatsapp' in r.rows[0]), r.error);
r = await as(C, `select * from public.app_settings`);
check('cliente não lê os ajustes internos', !r.ok || r.rows.length === 0, r.error);
r = await as(C, `update public.app_settings set pet_area = 'desligada' returning id`);
check('cliente não muda os ajustes', !r.ok || r.rows.length === 0, r.error);
r = await as(P, `update public.app_settings set prive_pro_min_bookings = 0 returning id`);
check('profissional não muda os critérios do Privé', !r.ok || r.rows.length === 0, r.error);
r = await as(A, `update public.app_settings set concierge_whatsapp = '11999990000', concierge_hours = 'Seg a sáb, 9h às 20h' returning pet_term_version v`);
check('admin define o WhatsApp do concierge', r.ok && r.rows[0]?.v === 1, r.error);
r = await as(A, `update public.app_settings set concierge_whatsapp = '(11) 9'`);
check('WhatsApp inválido é recusado', !r.ok, r.error);
r = await as(A, `insert into public.app_settings (id, pet_term, prive_nda) values (2, repeat('x', 60), repeat('x', 60))`);
check('só existe uma linha de ajustes', !r.ok, r.error);
check('mudança nos ajustes fica na auditoria', (await one(`select count(*)::int n from public.audit_log where after->>'concierge_whatsapp' = '11999990000'`)).n === 1);

// ---------- Pet Show: fichas ----------
await db.exec(su);
const BANHO = (await one(`select id from public.services where slug = 's-pet-banho'`)).id;
await db.exec(`update public.professionals set status = 'aprovado', active = true where id = '${ANA}';
  insert into public.commission_rules (name, kind, scope, professional_id, percent) values ('Acordo Ana', 'regra', 'parceiro', '${ANA}', 10);`);
const table = JSON.stringify({ species: ['cao'], sizes: { P: { price: 60, min: 60 }, M: { price: 80.5, min: 75 } }, coats: { longa: { price: 20, min: 30 } } });
r = await as(P, `insert into public.professional_services (professional_id, service_id, pet_table) values ('${ANA}', '${BANHO}', '{"species":["cao"],"sizes":{"P":{"price":-1,"min":60}}}')`);
check('tabela de preço por porte inválida é recusada', !r.ok, r.error);
r = await as(P, `insert into public.professional_services (professional_id, service_id, pet_table) values ('${ANA}', '${BANHO}', '${table}') returning service_id`);
check('profissional salva a tabela por porte e pelagem', r.ok, r.error);

const pet = (uid, name, size, coat, species = 'cao', owner = uid) => as(uid, `insert into public.pets (user_id, name, species, size, coat, temperament, allergies)
  values ('${owner}', '${name}', '${species}', '${size}', '${coat}', 'reativo', 'Perfume') returning id`);
const thor = (await pet(C, 'Thor', 'P', 'longa')).rows?.[0]?.id;
const mel = (await pet(C, 'Mel', 'M', 'curta')).rows?.[0]?.id;
const rex = (await pet(C, 'Rex', 'GG', 'curta')).rows?.[0]?.id;
const mia = (await pet(C, 'Mia', 'P', 'curta', 'gato')).rows?.[0]?.id;
const alheio = (await pet(C2, 'Bob', 'P', 'curta')).rows?.[0]?.id;
check('tutor cadastra os pets', thor && mel && rex && mia && alheio);
r = await pet(C, 'Intruso', 'P', 'curta', 'cao', C2);
check('não cadastra pet em nome de outra pessoa', !r.ok, r.error);
r = await as(C2, `select * from public.pets where id = '${thor}'`);
check('outra pessoa não vê o pet', r.ok && r.rows.length === 0, r.error);
r = await as(P, `select * from public.pets`);
check('profissional não lê a lista de pets', r.ok && r.rows.length === 0, r.error);

// ---------- Pet Show: reserva ----------
const petBook = (uid, when, pets, { cols = '', vals = '' } = {}) => as(uid, `insert into public.bookings (user_id, professional_id, service_id, starts_at, pet_ids${cols})
  values ('${uid}', '${ANA}', '${BANHO}', ${when}, ${pets ? `array[${pets.map((p) => `'${p}'`).join(',')}]::uuid[]` : 'null'}${vals}) returning *`);
r = await petBook(C, at(20, 12), [thor]);
check('sem aceitar o termo não reserva', !r.ok && /termo/.test(r.error), r.error);
r = await as(C, `select public.accept_pet_term(99)`);
check('não aceita versão errada do termo', !r.ok, r.error);
r = await as(C, `insert into public.pet_term_acceptances (user_id, version) values ('${C}', 1)`);
check('aceite só pela função', !r.ok, r.error);
await as(C, `select public.accept_pet_term(1)`);
r = await petBook(C, at(20, 12), null);
check('serviço de pet exige escolher o pet', !r.ok && /pet/.test(r.error), r.error);
r = await petBook(C, at(20, 12), [alheio]);
check('não reserva com o pet de outra pessoa', !r.ok && /Escolha o pet/.test(r.error), r.error);
r = await petBook(C, at(20, 12), [rex]);
check('porte fora da tabela é recusado', !r.ok && /Rex/.test(r.error), r.error);
r = await petBook(C, at(20, 12), [mia]);
check('espécie não atendida é recusada', !r.ok && /Mia/.test(r.error), r.error);
r = await petBook(C, at(20, 12), [thor, mel, mel], { cols: ', price, duration_min, pet_stage', vals: `, 1, 5, 'pronto'` });
const pb = r.rows?.[0];
check('dois pets na mesma visita: preço e tempo somados no servidor', r.ok && Number(pb.price) === 160.5 && pb.duration_min === 165 && pb.pet_ids.length === 2 && pb.pet_stage === null,
  r.error ?? JSON.stringify({ price: pb?.price, min: pb?.duration_min }));
check('comissão da reserva de pet segue a regra normal', Number(pb?.commission_percent) === 10 && Number(pb?.commission_amount) === 16.05, JSON.stringify([pb?.commission_percent, pb?.commission_amount]));
const n0 = (await one(`select body from public.notifications where user_id = '${P}' and link = '/appointment/${pb?.id}'`))?.body;
check('aviso ao profissional diz os pets', /para Mel e Thor/.test(n0 ?? ''), n0);
r = await as(P, `select name, allergies, temperament from public.booking_pets where booking_id = '${pb?.id}' order by name`);
check('profissional vê alergia e temperamento dos pets marcados', r.ok && r.rows.length === 2 && r.rows[1].allergies === 'Perfume' && r.rows[1].temperament === 'reativo', r.error);
r = await as(C2, `select * from public.booking_pets`);
check('outra pessoa não vê os pets do atendimento', r.ok && r.rows.length === 0, r.error);
r = await as(C, `update public.booking_pets set price = 1 where booking_id = '${pb?.id}'`);
check('tutor não muda o preço do pet', !r.ok, r.error);
r = await as(P, `update public.bookings set pet_stage = 'pronto' where id = '${pb?.id}'`);
check('etapa só muda pela função', !r.ok, r.error);

// Vacinas
await as(P, `update public.professionals set pet_vaccines_required = true where id = '${ANA}'`);
r = await petBook(C, at(21, 12), [thor]);
check('exige vacinas em dia quando o profissional pede', !r.ok && /vacina/.test(r.error), r.error);
const vac = (uid, id, kind, days, path = 'null') => as(uid, `insert into public.pet_vaccines (pet_id, kind, expires_on, photo_path) values ('${id}', '${kind}', current_date + ${days}, ${path}) returning id`);
await vac(C, thor, 'raiva', 200, `'${C}/carteira.jpg'`);
await vac(C, thor, 'multipla', 10);
r = await petBook(C, at(21, 12), [thor]);
check('vacina que vence antes do atendimento não vale', !r.ok && /vacina/.test(r.error), r.error);
await vac(C, thor, 'multipla', 300);
r = await petBook(C, at(21, 12), [thor]);
check('com raiva e múltipla em dia, reserva', r.ok, r.error);
r = await vac(C2, thor, 'gripe', 100);
check('não inclui vacina no pet de outra pessoa', !r.ok, r.error);
r = await vac(C, thor, 'gripe', 100, `'${C2}/x.jpg'`);
check('foto da vacina só da própria pasta', !r.ok, r.error);
await as(P, `update public.professionals set pet_vaccines_required = false where id = '${ANA}'`);
await db.exec(`${su} insert into storage.objects (bucket_id, name) values ('pets', '${C}/carteira.jpg'), ('pets', '${C}/outra.jpg');`);
r = await as(P, `select name from storage.objects where bucket_id = 'pets'`);
check('profissional abre só a carteira do pet marcado', r.ok && r.rows.length === 1 && r.rows[0].name.endsWith('carteira.jpg'), JSON.stringify(r.rows ?? r.error));
r = await as(C2, `select name from storage.objects where bucket_id = 'pets'`);
check('outra pessoa não abre fotos do bucket pets', r.ok && r.rows.length === 0, r.error);

// Leva e traz
await db.exec(`${su} insert into private.ceps (cep, street, neighborhood, city, state, lat, lng) values
  ('01001000', 'Praça da Sé', 'Sé', 'São Paulo', 'SP', -23.5503, -46.6340), ('01310100', 'Avenida Paulista', 'Centro', 'São Paulo', 'SP', -23.5650, -46.6520) on conflict (cep) do nothing;`);
r = await as(P, `select public.save_home_service(true, '01001-000', 10, 'fixa', 15, 30)`);
check('domicílio ligado para testar o leva e traz', r.ok, r.error);
r = await as(C, `select public.save_my_address('Casa', '01310-100', 'x', '100', null, null, null) id`);
const casa = r.rows?.[0]?.id;
const lt = { cols: ', place, address_id', vals: `, 'leva_traz', '${casa}'` };
r = await petBook(C, at(22, 12), [thor], lt);
check('leva e traz só se o serviço oferece', !r.ok && /leva e traz/.test(r.error), r.error);
await as(P, `update public.professional_services set pickup = true where professional_id = '${ANA}' and service_id = '${BANHO}'`);
r = await petBook(C, at(22, 12), [thor], lt);
const lb = r.rows?.[0];
check('leva e traz: taxa no preço e trajeto dobrado na agenda', r.ok && Number(lb.price) === 95 && Number(lb.travel_fee) === 15 && lb.travel_min === 60, r.error ?? JSON.stringify(lb));
check('comissão não incide sobre o leva e traz por padrão', Number(lb?.commission_amount) === 8, lb?.commission_amount);
r = await as(P, `select number from public.booking_addresses where booking_id = '${lb?.id}'`);
check('profissional vê o endereço para buscar o pet', r.ok && r.rows[0]?.number === '100', r.error);
r = await as(C, `insert into public.bookings (user_id, professional_id, service_id, starts_at, place, address_id) values ('${C}', '${ANA}', '${CORTE}', ${at(25, 12)}, 'leva_traz', '${casa}')`);
check('leva e traz não existe para serviço de beleza', !r.ok, r.error);

// No dia
r = await as(P, `select public.set_pet_stage('${lb?.id}', 'a_caminho')`);
check('etapas só no dia do atendimento', !r.ok && /dia/.test(r.error), r.error);
await db.exec(`${su} update public.bookings set starts_at = now() + interval '1 minute' where id = '${lb.id}';`);
r = await as(C, `select public.set_pet_stage('${lb?.id}', 'a_caminho')`);
check('tutor não muda a etapa', !r.ok, r.error);
r = await as(P, `select public.set_pet_stage('${lb?.id}', 'a_caminho')`);
check('profissional avisa que está a caminho', r.ok && (await one(`select pet_stage s from public.bookings where id = '${lb.id}'`)).s === 'a_caminho', r.error);
r = await as(P, `select public.set_pet_stage('${lb?.id}', null)`);
check('etapa vazia é recusada', !r.ok, r.error);

r = await as(P, `select public.propose_pet_size('${lb?.id}', '${thor}', 'GG', 'longa')`);
check('correção de porte só dentro da tabela', !r.ok && /tabela/.test(r.error), r.error);
r = await as(P, `select public.propose_pet_size('${lb?.id}', '${thor}', 'M', 'longa') s`);
let pr = await one(`select price::float p from public.bookings where id = '${lb.id}'`);
check('corrigir o porte não muda o preço antes do aceite', r.ok && r.rows[0].s === 'pendente' && pr.p === 95 && (await notes(C, 'Confirme o novo preço')) === 1, r.error);
r = await as(P, `select public.answer_pet_size('${lb?.id}', '${thor}', true)`);
check('profissional não aceita no lugar do tutor', !r.ok, r.error);
r = await as(C, `select public.answer_pet_size('${lb?.id}', '${thor}', true)`);
pr = await one(`select price::float p, commission_amount::float c, commission_percent::float pc from public.bookings where id = '${lb.id}'`);
check('tutor aceita: preço e comissão acompanham', r.ok && pr.p === 115.5 && pr.pc === 10 && pr.c === 10.05, r.error ?? JSON.stringify(pr));
r = await as(C, `select public.answer_pet_size('${lb?.id}', '${thor}', true)`);
check('não responde duas vezes', !r.ok, r.error);

const report = (uid, photos = `array['${P}/antes.jpg']`) => as(uid, `select public.save_pet_report('${lb?.id}', '${thor}', 'normal', false, true, 'tranquilo', 'Lindo', ${photos})`);
r = await report(C);
check('tutor não escreve o boletim', !r.ok, r.error);
r = await report(P, `array['${C}/outra.jpg']`);
check('boletim só com fotos do profissional', !r.ok && /Foto/.test(r.error), r.error);
r = await report(P);
await report(P);
check('boletim salvo avisa o tutor uma vez', r.ok && (await notes(C, 'Boletim de Thor')) === 1, r.error);
r = await as(C2, `select * from public.pet_reports`);
check('outra pessoa não lê o boletim', r.ok && r.rows.length === 0, r.error);
await db.exec(`${su} insert into storage.objects (bucket_id, name) values ('pets', '${P}/antes.jpg'), ('pets', '${P}/privada.jpg');`);
r = await as(C, `select name from storage.objects where bucket_id = 'pets' and name like '${P}%'`);
check('tutor abre só as fotos do boletim', r.ok && r.rows.length === 1, JSON.stringify(r.rows ?? r.error));

// Lembretes
await db.exec(`${su} delete from public.pet_vaccines; insert into public.pet_vaccines (pet_id, kind, expires_on) values ('${mel}', 'raiva', current_date + 10), ('${mel}', 'multipla', current_date + 60);
  update public.pets set bath_every_days = 15 where id = '${mel}';
  insert into public.bookings (id, user_id, professional_id, service_id, starts_at, source, status) values ('66666666-6666-6666-6666-666666666666', '${C}', '${ANA}', '${BANHO}', now() - interval '20 days', 'app', 'concluido');
  insert into public.booking_pets (booking_id, pet_id, name, species, size, coat, temperament, price, duration_min) values ('66666666-6666-6666-6666-666666666666', '${mel}', 'Mel', 'cao', 'M', 'curta', 'docil', 80, 60);`);
await db.query(`select public.send_pet_reminders()`);
check('lembrete de vacina a vencer', (await notes(C, 'Vacina de Mel')) === 1);
check('lembrete de banho respeita horário já marcado', (await notes(C, 'Hora do banho de Mel')) === 0);
await db.exec(`update public.bookings set status = 'cancelado' where id = '${pb.id}'`);
await db.query(`select public.send_pet_reminders()`);
await db.query(`select public.send_pet_reminders()`);
check('lembrete de banho sai uma vez só', (await notes(C, 'Hora do banho de Mel')) === 1 && (await notes(C, 'Vacina de Mel')) === 1);

r = await as(A, `update public.app_settings set pet_term = pet_term || ' Texto novo.' returning pet_term_version v`);
check('mudar o termo cria versão nova', r.ok && r.rows[0].v === 2, r.error);
r = await petBook(C, at(23, 12), [thor]);
check('termo novo precisa de novo aceite', !r.ok && /termo/.test(r.error), r.error);
await as(C, `select public.accept_pet_term(2)`);
await as(A, `update public.app_settings set pet_area = 'em_breve'`);
r = await petBook(C, at(23, 12), [thor]);
check('área "em breve" não recebe reservas', !r.ok && /ainda não/.test(r.error), r.error);
await as(A, `update public.app_settings set pet_area = 'ligada'`);

// ---------- Privé: profissional ----------
r = await as(P, `update public.professionals set prive = true where id = '${ANA}'`);
check('profissional não se dá o selo Privé', !r.ok, r.error);
r = await as(A, `update public.professionals set prive = true where id = '${ANA}'`);
check('selo só pela função, nem o painel grava direto', !r.ok, r.error);
const apply = (v = 1) => as(P, `select public.apply_prive('Atendo noivas há dez anos em São Paulo.', '@ana', ${v})`);
await db.exec(`${su} update public.professionals set rating = 4.9 where id = '${ANA}';`);
r = await apply();
check('candidatura exige os critérios', !r.ok && /critérios/.test(r.error), r.error);
r = await as(P, `select public.my_prive_path() j`);
check('caminho mostra os números e a meta', r.ok && r.rows[0].j.min_done === 30 && r.rows[0].j.meets === false && r.rows[0].j.nda.length > 50, r.error);
r = await as(C, `select public.my_prive_path()`);
check('cliente não tem caminho de profissional', !r.ok, r.error);
await as(A, `update public.app_settings set prive_pro_min_bookings = 1`);
r = await apply(9);
check('candidatura exige o termo de sigilo atual', !r.ok && /sigilo/.test(r.error), r.error);
r = await apply();
check('profissional se candidata', r.ok, r.error);
r = await apply();
check('não envia duas candidaturas', !r.ok && /análise/.test(r.error), r.error);
const app = (await one(`select id from public.prive_applications`)).id;
r = await as(P, `select public.admin_decide_prive('${app}', true, null)`);
check('profissional não aprova a si mesmo', !r.ok, r.error);
r = await as(A, `select public.admin_decide_prive('${app}', true, null)`);
check('admin aprova e o selo aparece', r.ok && (await one(`select prive p from public.professionals where id = '${ANA}'`)).p === true && (await notes(P, 'Bem-vindo(a) ao Privé')) === 1, r.error);
r = await as(P, `update public.prive_pros set exempt = true`);
check('profissional não se isenta dos critérios', !r.ok, r.error);

// ---------- Privé: membros ----------
await as(P, `insert into public.professional_services (professional_id, service_id) values ('${ANA}', '${CORTE}') on conflict do nothing`);
r = await as(P, `update public.professional_services set prive_price = 200 where professional_id = '${ANA}' and service_id = '${CORTE}' returning prive_price`);
check('profissional define o preço Privé', r.ok && r.rows.length === 1, r.error);
const pv = (uid, when, prive = true, cols = '', vals = '') => as(uid, `insert into public.bookings (user_id, professional_id, service_id, starts_at, prive${cols}) values ('${uid}', '${ANA}', '${CORTE}', ${when}, ${prive}${vals}) returning *`);
r = await pv(C2, at(30, 12));
check('quem não é membro não reserva pelo Privé', !r.ok && /membros/.test(r.error), r.error);
r = await as(C2, `select public.my_prive() j`);
check('não membro não recebe o WhatsApp do concierge', r.ok && r.rows[0].j.member === false && r.rows[0].j.concierge_whatsapp === null, r.error);
r = await as(C2, `insert into public.prive_members (user_id, source) values ('${C2}', 'equipe')`);
check('ninguém se inclui como membro', !r.ok, r.error);
r = await as(C2, `select public.create_prive_invite()`);
check('não membro não cria convite', !r.ok, r.error);
r = await as(C2, `select public.admin_create_prive_invite('x')`);
check('cliente não cria convite da equipe', !r.ok, r.error);
const code = (await as(A, `select public.admin_create_prive_invite('Cliente fundador') c`)).rows?.[0]?.c;
r = await as(C2, `select * from public.prive_invites`);
check('convites dos outros não aparecem', r.ok && r.rows.length === 0, r.error);
r = await as(C, `select public.redeem_prive_invite('${code?.toLowerCase()}')`);
check('convite vira associação', r.ok, r.error);
r = await as(C2, `select public.redeem_prive_invite('${code}')`);
check('convite não é usado duas vezes', !r.ok && /inválido/.test(r.error), r.error);
r = await as(C, `select public.my_prive() j`);
check('membro vê o concierge e os convites', r.ok && r.rows[0].j.member && r.rows[0].j.concierge_whatsapp === '11999990000' && r.rows[0].j.invites_left === 3, JSON.stringify(r.rows ?? r.error));
const mine = [];
for (let i = 0; i < 4; i++) mine.push(await as(C, `select public.create_prive_invite() c`));
check('convites por membro têm limite', mine.slice(0, 3).every((x) => x.ok) && !mine[3].ok, mine[3].error);
r = await as(C, `select public.redeem_prive_invite('${mine[0].rows[0].c}')`);
check('membro não usa o próprio convite', !r.ok, r.error);

// ---------- Privé: reserva e comissão ----------
r = await pv(C, at(30, 12), true, ', price', ', 1');
let v1 = r.rows?.[0];
check('reserva Privé usa o preço Privé do servidor', r.ok && Number(v1.price) === 200 && v1.prive === true, r.error ?? JSON.stringify(v1));
check('acordo com o parceiro vale também no Privé', Number(v1?.commission_percent) === 10, v1?.commission_percent);
const n1 = (await one(`select body from public.notifications where user_id = '${P}' and link = '/appointment/${v1?.id}'`))?.body;
check('aviso da reserva Privé não mostra o nome do cliente', /^Cliente Privé marcou/.test(n1 ?? ''), n1);
await db.exec(`${su} delete from public.commission_rules where name = 'Acordo Ana';`);
const normal = await pv(C, at(31, 12), false);
r = await pv(C, at(31, 16));
check('sem regra Privé, vale a comissão normal', r.ok && r.rows[0].commission_percent === normal.rows?.[0]?.commission_percent, r.error ?? normal.error);
r = await as(A, `insert into public.commission_rules (name, kind, scope, vertical, percent) values ('Comissão Privé', 'regra', 'vertical', 'prive', 22) returning id`);
check('admin cria a regra Privé e avisa os profissionais Privé', r.ok && (await notes(P, 'Comissão da área Privé')) === 1, r.error);
r = await pv(C, at(32, 12));
const n2 = await pv(C, at(32, 16), false);
check('comissão Privé só na reserva feita pela área Privé', Number(r.rows?.[0]?.commission_percent) === 22 && n2.rows?.[0]?.commission_percent === normal.rows?.[0]?.commission_percent && Number(n2.rows?.[0]?.price) !== 200,
  JSON.stringify([r.rows?.[0]?.commission_percent, n2.rows?.[0]?.commission_percent]));
await as(A, `insert into public.commission_rules (name, kind, scope, percent, starts_at, ends_at) values ('Campanha zero', 'campanha', 'global', 0, now() - interval '1 hour', now() + interval '1 day')`);
r = await pv(C, at(33, 12));
check('campanha 0% em vigor vale também no Privé', Number(r.rows?.[0]?.commission_percent) === 0, r.error ?? r.rows?.[0]?.commission_rule_name);
await db.exec(`${su} delete from public.commission_rules where name = 'Campanha zero';`);
r = await as(C, `update public.bookings set prive = false where id = '${v1?.id}'`);
check('reserva não sai do Privé depois de feita', !r.ok, r.error);
r = await as(P, `update public.bookings set prive = false where id = '${v1?.id}'`);
check('profissional não tira a reserva do Privé', !r.ok, r.error);

// Horários reservados
r = await as(P, `insert into public.prive_hours (professional_id, weekday, start_time, end_time)
  select '${ANA}', extract(dow from (${at(35, 18)}) at time zone 'America/Sao_Paulo')::int, '14:00', '18:00' returning id`);
check('profissional reserva horários para membros', r.ok, r.error);
r = await as(C2, `insert into public.prive_hours (professional_id, weekday, start_time, end_time) values ('${ANA}', 1, '08:00', '09:00')`);
check('cliente não mexe nos horários reservados', !r.ok, r.error);
r = await pv(C2, at(35, 18), false);   // 18h UTC = 15h em São Paulo
check('horário reservado recusa quem não é membro', !r.ok && /reservado para membros/.test(r.error), r.error);
r = await pv(C, at(35, 18), false);
check('membro usa o horário reservado', r.ok, r.error);
r = await pv(C2, at(35, 22), false);
check('fora da faixa reservada, todos marcam', r.ok, r.error);

// ---------- Fotos do perfil e extrato ----------
await db.exec(`${su} insert into storage.objects (bucket_id, name) values ('fotos', '${C}/pet-1.jpg'), ('fotos', '${C2}/pet-2.jpg');`);
r = await as(C, `select name from storage.objects where bucket_id = 'fotos'`);
check('cada pessoa lista só a própria pasta de fotos', r.ok && r.rows.length === 1 && r.rows[0].name.startsWith(C), JSON.stringify(r.rows ?? r.error));

// Pago pelo app (R$ 100, comissão de 10% retida); depois o porte corrigido leva o preço a R$ 130.
await db.exec(`${su} insert into public.bookings (id, user_id, professional_id, service_id, starts_at, source, price) values ('88888888-8888-8888-8888-888888888888', '${C2}', '${ANA}', '${CORTE}', now() - interval '20 days', 'app', 100);
  set session_replication_role = replica;
  update public.bookings set price = 130, commission_percent = 10, commission_cap = null, travel_fee = 0, payment_method = 'mercadopago', payment_status = 'aprovado', paid_amount = 100,
    mp_app_fee_amount = 10, mp_fee_amount = 1, status = 'concluido' where id = '88888888-8888-8888-8888-888888888888';
  set session_replication_role = origin;`);
r = await as(P, `select * from public.partner_statement('${ANA}', now() - interval '21 days', now() - interval '19 days') where booking_id = '88888888-8888-8888-8888-888888888888'`);
check('extrato mostra a comissão da diferença paga no local', r.ok && r.rows.length === 1 && Number(r.rows[0].comissao) === 10 && Number(r.rows[0].comissao_local) === 3 && Number(r.rows[0].pago_local) === 30, JSON.stringify(r.rows ?? r.error));
await db.exec(`${su} set session_replication_role = replica; delete from public.bookings where id = '88888888-8888-8888-8888-888888888888'; set session_replication_role = origin;`);

// ---------- Concierge e garantia ----------
const ask = (uid, kind, booking = 'null') => as(uid, `select public.open_concierge_request('${kind}', 'Preciso de equipe para o casamento', null, 'Jardins', ${booking}) id`);
r = await ask(C2, 'noiva');
check('concierge é só para membros', !r.ok && /membros/.test(r.error), r.error);
r = await ask(C, 'noiva');
const req = r.rows?.[0]?.id;
check('membro abre pedido ao concierge', r.ok, r.error);
r = await as(C2, `select * from public.concierge_messages`);
check('outra pessoa não lê a conversa', r.ok && r.rows.length === 0, r.error);
r = await as(C2, `select public.concierge_say('${req}', 'oi')`);
check('outra pessoa não escreve na conversa', !r.ok, r.error);
r = await as(A, `select public.concierge_say('${req}', 'Olá! Já estou vendo.')`);
check('equipe responde, o pedido anda e o cliente é avisado', r.ok && (await one(`select status s from public.concierge_requests where id = '${req}'`)).s === 'em_andamento' && (await notes(C, 'Concierge Privé')) === 1, r.error);
r = await as(C, `insert into public.concierge_messages (request_id, from_team, body) values ('${req}', true, 'falso')`);
check('cliente não se passa pela equipe', !r.ok, r.error);
r = await as(C, `select public.admin_concierge_status('${req}', 'concluido')`);
check('cliente não muda o status do pedido', !r.ok, r.error);
await as(A, `select public.admin_concierge_status('${req}', 'concluido')`);
r = await as(C, `select public.concierge_say('${req}', 'mais uma coisa')`);
check('pedido encerrado não recebe mensagem', !r.ok, r.error);
r = await ask(C, 'garantia', `'${v1?.id}'`);
check('garantia só depois do atendimento', !r.ok && /Garantia/.test(r.error), r.error);
await db.exec(`${su} update public.bookings set starts_at = now() - interval '2 days', status = 'concluido' where id = '${v1.id}';`);
r = await ask(C, 'garantia', `'${v1?.id}'`);
check('garantia dentro do prazo é aceita', r.ok, r.error);
r = await ask(C, 'garantia', `'${v1?.id}'`);
check('garantia é acionada uma vez por atendimento', !r.ok, r.error);

// ---------- Entrada automática e saída ----------
await db.exec(`${su} insert into public.bookings (id, user_id, professional_id, service_id, starts_at, source, price) values ('77777777-7777-7777-7777-777777777777', '${C2}', '${ANA}', '${CORTE}', now() - interval '3 days', 'app', 3000);
  update public.bookings set price = 3000 where id = '77777777-7777-7777-7777-777777777777';
  update public.bookings set status = 'concluido' where id = '77777777-7777-7777-7777-777777777777';`);
check('gastou o mínimo em 12 meses: vira membro e é avisado', (await one(`select source s from public.prive_members where user_id = '${C2}'`))?.s === 'gasto' && (await notes(C2, 'Você agora é Privé')) === 1);
await as(A, `select public.admin_set_prive_member('${C2}', false)`);
r = await as(C2, `select public.my_prive() j`);
check('retirado pelo admin não volta sozinho', r.ok && r.rows[0].j.member === false, r.error);
r = await as(C2, `select public.redeem_prive_invite('${mine[1].rows[0].c}')`);
check('retirado pelo admin não volta por convite', !r.ok, r.error);

const hasSeal = async () => (await one(`select prive p from public.professionals where id = '${ANA}'`)).p;
await db.exec(`${su} update public.app_settings set prive_pro_min_bookings = 500; select public.review_prive_pros();`);
check('abaixo dos critérios: avisa e mantém o selo', (await hasSeal()) && (await notes(P, 'Atenção ao seu selo Privé')) === 1);
await db.exec(`update public.prive_pros set below_since = now() - interval '40 days'; select public.review_prive_pros();`);
check('fora do prazo de recuperação: perde o selo', !(await hasSeal()) && (await notes(P, 'Selo Privé encerrado')) === 1);
await as(A, `select public.admin_set_prive_pro('${ANA}', true)`);
await db.exec(`${su} update public.prive_pros set below_since = now() - interval '40 days'; select public.review_prive_pros();`);
check('convidado pela curadoria não perde pelos critérios', await hasSeal());
r = await as(P, `select public.admin_set_prive_pro('${ANA}', true)`);
check('só o admin convida para o Privé', !r.ok, r.error);

// ---------- Excluir conta ----------
r = await as(C, `select public.delete_my_account()`);
const left = await one(`select (select count(*) from public.pets where user_id = '${C}') + (select count(*) from public.prive_members where user_id = '${C}') + (select count(*) from public.concierge_requests where user_id = '${C}') n`);
check('excluir a conta apaga pets, Privé e concierge', r.ok && Number(left.n) === 0, r.error ?? JSON.stringify(left));
r = await as(P, `select public.delete_my_account()`);
check('profissional que sai perde o selo e as candidaturas', r.ok && !(await hasSeal()) && (await one(`select count(*)::int n from public.prive_applications`)).n === 0, r.error);

finish();
