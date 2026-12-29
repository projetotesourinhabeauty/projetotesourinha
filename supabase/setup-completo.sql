-- Tesourinha Beauty · configuração completa do banco (gerado por supabase/scripts/generate-seed.mjs)
-- Cole tudo no SQL Editor do Supabase e clique em Run. Rode só uma vez em um projeto novo.

-- ======== 0001_init.sql ========
-- Tesourinha Beauty · esquema inicial (Supabase / Postgres)
-- Aplique com: supabase db push   (ou cole no SQL Editor do Supabase)

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------
-- Perfis (1:1 com auth.users)
-- ---------------------------------------------------------------
create type user_role as enum ('cliente', 'aluno', 'profissional', 'admin');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  phone text,
  city text,
  avatar_url text,
  role user_role not null default 'cliente',
  created_at timestamptz not null default now()
);

-- Cria o perfil automaticamente no cadastro
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, phone)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), new.raw_user_meta_data ->> 'phone');
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------------------------------------------------------------
-- Catálogo
-- ---------------------------------------------------------------
create table public.categories (
  id text primary key,            -- 'cabelo', 'barba', ...
  name text not null,
  icon text not null,
  sort_order int not null default 0
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  category_id text not null references public.categories (id),
  name text not null,
  description text,
  duration_min int not null check (duration_min > 0),
  price_from numeric(10, 2) not null check (price_from >= 0),
  icon text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.professionals (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles (id) on delete set null,
  name text not null,
  role text not null,
  bio text,
  neighborhood text,
  latitude double precision,
  longitude double precision,
  years_experience int not null default 0,
  tesourinha_alumni boolean not null default false,
  avatar_url text,
  rating numeric(2, 1) not null default 5.0,
  reviews_count int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.professional_services (
  professional_id uuid references public.professionals (id) on delete cascade,
  service_id uuid references public.services (id) on delete cascade,
  price numeric(10, 2),
  primary key (professional_id, service_id)
);

-- Grade semanal de atendimento (0 = domingo)
create table public.working_hours (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  slot_minutes int not null default 60
);

-- ---------------------------------------------------------------
-- Agendamentos
-- ---------------------------------------------------------------
create type booking_status as enum ('confirmado', 'concluido', 'cancelado');

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  professional_id uuid not null references public.professionals (id),
  service_id uuid not null references public.services (id),
  starts_at timestamptz not null,
  status booking_status not null default 'confirmado',
  price numeric(10, 2),
  notes text,
  created_at timestamptz not null default now()
);

-- Impede dois agendamentos ativos no mesmo horário do mesmo profissional
create unique index bookings_no_double_booking
  on public.bookings (professional_id, starts_at)
  where status <> 'cancelado';

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid unique references public.bookings (id) on delete cascade,
  professional_id uuid not null references public.professionals (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

create table public.favorites (
  user_id uuid references public.profiles (id) on delete cascade,
  professional_id uuid references public.professionals (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, professional_id)
);

-- ---------------------------------------------------------------
-- Cursos (Associação Tesourinha)
-- ---------------------------------------------------------------
create type course_modality as enum ('Presencial', 'Online', 'Híbrido');
create type enrollment_status as enum ('inscrito', 'lista de espera', 'concluído', 'cancelado');

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text,
  area text not null,
  level text not null default 'Iniciante',
  duration_hours int not null,
  modality course_modality not null default 'Presencial',
  start_date date,
  seats int not null,
  description text,
  modules text[] not null default '{}',
  certificate boolean not null default true,
  cover_url text,
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status enrollment_status not null default 'inscrito',
  created_at timestamptz not null default now(),
  unique (course_id, user_id)
);

-- ---------------------------------------------------------------
-- Vagas de emprego
-- ---------------------------------------------------------------
create type application_status as enum ('nova', 'em análise', 'aprovada', 'recusada');

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  company text not null,
  location text,
  job_type text not null,
  salary text,
  description text,
  requirements text[] not null default '{}',
  benefits text[] not null default '{}',
  open boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.resumes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  full_name text not null,
  phone text not null,
  email text,
  city text,
  role text,
  experience text,
  about text,
  file_url text,
  updated_at timestamptz not null default now()
);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status application_status not null default 'nova',
  created_at timestamptz not null default now(),
  unique (job_id, user_id)
);

-- ---------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.services enable row level security;
alter table public.professionals enable row level security;
alter table public.professional_services enable row level security;
alter table public.working_hours enable row level security;
alter table public.bookings enable row level security;
alter table public.reviews enable row level security;
alter table public.favorites enable row level security;
alter table public.courses enable row level security;
alter table public.enrollments enable row level security;
alter table public.jobs enable row level security;
alter table public.resumes enable row level security;
alter table public.applications enable row level security;

-- Perfis: cada um vê/edita o seu; admin vê todos
create policy "perfil próprio" on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "editar perfil próprio" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Só admin pode mudar o papel (role) de alguém
create or replace function public.protect_profile_role()
returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Somente administradores podem alterar o papel do usuário';
  end if;
  return new;
end $$;

create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();
create policy "admin gerencia perfis" on public.profiles for all using (public.is_admin());

-- Catálogo público (somente itens ativos/publicados); escrita só admin
create policy "categorias públicas" on public.categories for select using (true);
create policy "serviços ativos" on public.services for select using (active or public.is_admin());
create policy "profissionais ativos" on public.professionals for select using (active or public.is_admin());
create policy "serviços do profissional" on public.professional_services for select using (true);
create policy "horários públicos" on public.working_hours for select using (true);
create policy "cursos publicados" on public.courses for select using (published or public.is_admin());
create policy "vagas abertas" on public.jobs for select using (open or public.is_admin());
create policy "avaliações públicas" on public.reviews for select using (true);

create policy "admin categorias" on public.categories for all using (public.is_admin());
create policy "admin serviços" on public.services for all using (public.is_admin());
create policy "admin profissionais" on public.professionals for all using (public.is_admin());
create policy "admin serviços do profissional" on public.professional_services for all using (public.is_admin());
create policy "admin horários" on public.working_hours for all using (public.is_admin());
create policy "admin cursos" on public.courses for all using (public.is_admin());
create policy "admin vagas" on public.jobs for all using (public.is_admin());

-- Dados do usuário
create policy "meus agendamentos" on public.bookings for select using (user_id = auth.uid() or public.is_admin());
create policy "criar agendamento" on public.bookings for insert with check (user_id = auth.uid());
create policy "cancelar meu agendamento" on public.bookings for update using (user_id = auth.uid() or public.is_admin());

create policy "minha avaliação" on public.reviews for insert with check (user_id = auth.uid());
create policy "meus favoritos" on public.favorites for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "minhas inscrições" on public.enrollments for select using (user_id = auth.uid() or public.is_admin());
create policy "inscrever-se" on public.enrollments for insert with check (user_id = auth.uid());
create policy "admin inscrições" on public.enrollments for update using (public.is_admin());

create policy "meu currículo" on public.resumes for all using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid());

create policy "minhas candidaturas" on public.applications for select using (user_id = auth.uid() or public.is_admin());
create policy "candidatar-se" on public.applications for insert with check (user_id = auth.uid());
create policy "admin candidaturas" on public.applications for update using (public.is_admin());

-- ---------------------------------------------------------------
-- Categorias iniciais
-- ---------------------------------------------------------------
insert into public.categories (id, name, icon, sort_order) values
  ('cabelo', 'Cabelo', 'cut-outline', 1),
  ('barba', 'Barba', 'man-outline', 2),
  ('estetica', 'Estética', 'sparkles-outline', 3),
  ('unhas', 'Manicure', 'hand-left-outline', 4),
  ('depilacao', 'Depilação', 'leaf-outline', 5),
  ('spa', 'Spa', 'water-outline', 6),
  ('maquiagem', 'Maquiagem', 'color-palette-outline', 7);


-- ======== 0002_profissional.sql ========
-- Tesourinha Beauty · app do profissional (Tesourinha Pro)
-- Cadastro com aprovação, agenda própria, folgas, encaixes e permissões (RLS) do profissional.

-- ---------------------------------------------------------------
-- Status do atendimento: "não compareceu"
-- (ADD VALUE não pode ser usado na mesma transação; nada abaixo usa o valor novo)
-- ---------------------------------------------------------------
alter type booking_status add value if not exists 'nao_compareceu';

-- ---------------------------------------------------------------
-- Profissionais: aprovação pela Associação e dados do perfil
-- ---------------------------------------------------------------
create type professional_status as enum ('em_analise', 'aprovado', 'suspenso');

alter table public.professionals
  add column status professional_status not null default 'em_analise',
  add column phone text,
  add column category_ids text[] not null default '{}',
  add column slot_minutes int not null default 30 check (slot_minutes in (15, 30, 60));

-- Profissionais já cadastrados pelo painel continuam visíveis
update public.professionals set status = 'aprovado';

create unique index professionals_one_per_profile on public.professionals (profile_id) where profile_id is not null;

-- Preço e duração próprios por serviço
alter table public.professional_services add column duration_min int check (duration_min > 0);

-- Id do profissional do usuário logado (ou null)
create or replace function public.my_professional_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.professionals where profile_id = auth.uid();
$$;

-- Profissional não altera sozinho status, nota, avaliações nem selo de ex-aluno
create or replace function public.protect_professional_fields()
returns trigger language plpgsql as $$
begin
  if not public.is_admin() and (
    new.status is distinct from old.status
    or new.rating is distinct from old.rating
    or new.reviews_count is distinct from old.reviews_count
    or new.tesourinha_alumni is distinct from old.tesourinha_alumni
    or new.profile_id is distinct from old.profile_id
  ) then
    raise exception 'Somente administradores podem alterar estes campos do profissional';
  end if;
  return new;
end $$;

create trigger professionals_protect_fields
  before update on public.professionals
  for each row execute function public.protect_professional_fields();

-- Ao aprovar, o perfil do usuário passa a ter o papel "profissional"
create or replace function public.on_professional_approved()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'aprovado' and old.status is distinct from 'aprovado' and new.profile_id is not null then
    update public.profiles set role = 'profissional' where id = new.profile_id and role = 'cliente';
  end if;
  return new;
end $$;

create trigger professionals_approved
  after update of status on public.professionals
  for each row execute function public.on_professional_approved();

-- ---------------------------------------------------------------
-- Folgas e bloqueios de agenda
-- ---------------------------------------------------------------
create table public.time_off (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  day date not null,
  reason text,                       -- visível só para o profissional e o admin
  created_at timestamptz not null default now(),
  unique (professional_id, day)
);
alter table public.time_off enable row level security;

-- ---------------------------------------------------------------
-- Agendamentos: encaixes lançados pelo profissional
-- ---------------------------------------------------------------
alter table public.bookings
  alter column user_id drop not null,
  add column source text not null default 'app' check (source in ('app', 'encaixe')),
  add column client_name text,
  add column client_phone text,
  add column duration_min int check (duration_min > 0),
  add constraint bookings_has_client check (user_id is not null or client_name is not null);

-- ---------------------------------------------------------------
-- Disponibilidade pública (sem expor dados de clientes)
-- Views rodam com as permissões do dono, por isso mostram só o necessário.
-- ---------------------------------------------------------------
create view public.professional_busy_slots as
  select b.professional_id, b.starts_at, coalesce(b.duration_min, s.duration_min) as duration_min
  from public.bookings b
  join public.services s on s.id = b.service_id
  where b.status = 'confirmado' and b.starts_at >= now() - interval '1 day';

create view public.professional_days_off as
  select professional_id, day from public.time_off where day >= current_date;

grant select on public.professional_busy_slots, public.professional_days_off to anon, authenticated;

-- ---------------------------------------------------------------
-- RLS do profissional
-- ---------------------------------------------------------------

-- Catálogo: só aparece profissional aprovado e ativo; o próprio profissional se vê sempre
drop policy "profissionais ativos" on public.professionals;
create policy "profissionais aprovados" on public.professionals for select
  using ((active and status = 'aprovado') or profile_id = auth.uid() or public.is_admin());

create policy "cadastrar-se como profissional" on public.professionals for insert
  with check (profile_id = auth.uid() and status = 'em_analise');

create policy "editar meu perfil profissional" on public.professionals for update
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- Serviços, horários e folgas do próprio profissional
create policy "meus serviços" on public.professional_services for all
  using (professional_id = public.my_professional_id()) with check (professional_id = public.my_professional_id());

create policy "meus horários" on public.working_hours for all
  using (professional_id = public.my_professional_id()) with check (professional_id = public.my_professional_id());

create policy "minhas folgas" on public.time_off for all
  using (professional_id = public.my_professional_id() or public.is_admin())
  with check (professional_id = public.my_professional_id() or public.is_admin());

-- Agenda: o profissional vê e atualiza (concluir, não compareceu, cancelar) os próprios atendimentos
create policy "agenda do profissional" on public.bookings for select
  using (professional_id = public.my_professional_id());

create policy "atualizar atendimento" on public.bookings for update
  using (professional_id = public.my_professional_id()) with check (professional_id = public.my_professional_id());

create policy "lançar encaixe" on public.bookings for insert
  with check (professional_id = public.my_professional_id() and source = 'encaixe');

-- Nome e telefone dos clientes que agendaram com o profissional
create policy "clientes do profissional" on public.profiles for select
  using (exists (
    select 1 from public.bookings b
    where b.user_id = profiles.id and b.professional_id = public.my_professional_id()
  ));


-- ======== 0003_catalogo.sql ========
-- Tesourinha Beauty · ajustes de catálogo para o app do cliente ler tudo do Supabase.

-- Avaliações de demonstração não têm usuário real: guardamos o nome do autor.
alter table public.reviews
  alter column user_id drop not null,
  add column author_name text,
  add constraint reviews_has_author check (user_id is not null or author_name is not null);

-- Ícone (nome Ionicons) de cursos e vagas
alter table public.courses add column icon text;
alter table public.jobs add column icon text;

-- "slug": identificador curto e estável (ex.: 'p-ana'). Links antigos, como os da landing page,
-- continuam funcionando porque o app aceita o id (uuid) ou o slug.
alter table public.services add column slug text unique;
alter table public.professionals add column slug text unique;
alter table public.courses add column slug text unique;
alter table public.jobs add column slug text unique;

-- Vagas ocupadas por curso (a tabela enrollments é privada, então contamos numa view pública)
create view public.course_enrollment_counts as
  select c.id as course_id, count(e.id) filter (where e.status in ('inscrito', 'concluído'))::int as taken
  from public.courses c
  left join public.enrollments e on e.course_id = c.id
  group by c.id;

grant select on public.course_enrollment_counts to anon, authenticated;

-- Nota e quantidade de avaliações do profissional acompanham as avaliações reais
create or replace function public.refresh_professional_rating()
returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.professional_id, old.professional_id);
begin
  update public.professionals p
  set rating = coalesce((select round(avg(rating)::numeric, 1) from public.reviews where professional_id = pid), 5.0),
      reviews_count = (select count(*) from public.reviews where professional_id = pid)
  where p.id = pid;
  return null;
end $$;

create trigger reviews_refresh_rating
  after insert or update or delete on public.reviews
  for each row execute function public.refresh_professional_rating();

-- A trava de campos do profissional (0002) não deve barrar:
--  - atualizações feitas por outros gatilhos (como o cálculo da nota acima);
--  - quem não está logado como usuário do app (SQL Editor / service role do Supabase).
create or replace function public.protect_professional_fields()
returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin() and (
    new.status is distinct from old.status
    or new.rating is distinct from old.rating
    or new.reviews_count is distinct from old.reviews_count
    or new.tesourinha_alumni is distinct from old.tesourinha_alumni
    or new.profile_id is distinct from old.profile_id
  ) then
    raise exception 'Somente administradores podem alterar estes campos do profissional';
  end if;
  return new;
end $$;

-- Mesma regra para o papel do usuário (0001): o SQL Editor do Supabase pode promover alguém a admin.
create or replace function public.protect_profile_role()
returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null and not public.is_admin() then
    raise exception 'Somente administradores podem alterar o papel do usuário';
  end if;
  return new;
end $$;


-- ======== 0004_seed_demo.sql ========
-- Tesourinha Beauty · dados de demonstração (gerado por supabase/scripts/generate-seed.mjs)
-- Pode rodar mais de uma vez: usa ids fixos e "on conflict do nothing".

insert into public.services (id, slug, category_id, name, description, duration_min, price_from, icon) values
  ('1b476aac-045f-5006-a01e-21acdbf9aa1c', 's-corte-fem', 'cabelo', 'Corte Feminino', 'Corte personalizado com lavagem e finalização.', 60, 80, 'cut-outline'),
  ('edc8ba54-fa27-5cb7-a5ea-b129a504f08f', 's-corte-masc', 'cabelo', 'Corte Masculino', 'Corte clássico ou moderno, com acabamento na navalha.', 40, 45, 'cut-outline'),
  ('b0a9545f-4879-578d-a038-039aa8ba6b80', 's-coloracao', 'cabelo', 'Coloração / Mechas', 'Coloração global, mechas, luzes ou morena iluminada.', 180, 220, 'color-fill-outline'),
  ('b0e64556-3a63-547d-a2c0-50f568ef4b6d', 's-escova', 'cabelo', 'Escova', 'Escova modelada ou lisa com produtos profissionais.', 45, 55, 'flame-outline'),
  ('3be7eb14-ea3d-533d-aaac-d103994386ac', 's-tratamento', 'cabelo', 'Tratamentos Capilares', 'Hidratação, nutrição, reconstrução e cronograma capilar.', 60, 90, 'flask-outline'),
  ('2195add6-cc39-5832-a2a6-392bf3e913e5', 's-barba', 'barba', 'Barba', 'Barba desenhada com toalha quente e hidratação.', 30, 40, 'man-outline'),
  ('4322b555-bd40-5d55-ad06-f9c6254ccc6c', 's-manicure', 'unhas', 'Manicure e Pedicure', 'Cutilagem, esmaltação tradicional ou em gel.', 75, 60, 'hand-left-outline'),
  ('359f7654-a975-5d52-ac02-517276271b48', 's-facial', 'estetica', 'Estética Facial', 'Limpeza de pele profunda, peeling e revitalização.', 70, 130, 'happy-outline'),
  ('ad277cf4-e5cd-56d8-ab7a-68b76ad7ec4c', 's-sobrancelha', 'estetica', 'Design de Sobrancelhas', 'Design com pinça, henna ou brow lamination.', 40, 50, 'eye-outline'),
  ('bcb87c1a-4742-5df5-a01f-05dc816ded56', 's-depilacao', 'depilacao', 'Depilação', 'Depilação com cera quente, fria ou linha.', 45, 45, 'leaf-outline'),
  ('e6bfc133-9329-59a2-acc1-7957a17fa46e', 's-spa', 'spa', 'Spa e Bem-estar', 'Massagem relaxante, pedras quentes e aromaterapia.', 60, 140, 'water-outline'),
  ('ef81c637-8a45-5c43-afdf-90137cbdac03', 's-make', 'maquiagem', 'Maquiagem Social', 'Make para eventos, festas e ensaios.', 60, 150, 'color-palette-outline')
on conflict (id) do nothing;

insert into public.professionals (id, slug, name, role, bio, neighborhood, years_experience, tesourinha_alumni, rating, reviews_count, status, category_ids, slot_minutes) values
  ('876a9045-e4fb-5c9f-adf3-efaf112061c3', 'p-ana', 'Ana Paula', 'Cabeleireira', 'Especialista em cortes femininos e finalização. Formada pela Associação Tesourinha, apaixonada por realçar a beleza natural de cada cliente.', 'Santo Amaro, SP', 9, true, 5, 120, 'aprovado', array['cabelo']::text[], 60),
  ('0b184185-5374-5ccc-a098-5c14c49b4fef', 'p-carlos', 'Carlos Silva', 'Barbeiro', 'Barbeiro clássico com toque moderno. Degradê, navalhado e barba terapia.', 'Campo Limpo, SP', 7, true, 4.9, 98, 'aprovado', array['barba', 'cabelo']::text[], 60),
  ('de96d93a-5b43-5dc2-aa93-2b40792cbd01', 'p-mariana', 'Mariana Costa', 'Colorista', 'Colorista com foco em loiros saudáveis, morena iluminada e correção de cor.', 'Moema, SP', 11, false, 5, 76, 'aprovado', array['cabelo']::text[], 60),
  ('254a93a2-5049-592e-a80b-c9ec6ec49975', 'p-lucas', 'Lucas Mendes', 'Especialista em Mechas', 'Mechas, balayage e técnicas de iluminação. Aluno destaque da turma 2019 da Tesourinha.', 'Jardim São Luís, SP', 6, true, 4.8, 62, 'aprovado', array['cabelo']::text[], 60),
  ('93c2c29e-8939-55ed-abcc-6b1894530c1e', 'p-fernanda', 'Fernanda Alves', 'Esteticista', 'Esteticista facial e corporal. Protocolos personalizados para cada tipo de pele.', 'Capão Redondo, SP', 8, true, 5, 84, 'aprovado', array['estetica', 'depilacao', 'spa']::text[], 60),
  ('ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 'p-jessica', 'Jéssica Rocha', 'Manicure e Nail Designer', 'Alongamento em gel, nail art e cuidados completos com mãos e pés.', 'Santo Amaro, SP', 5, true, 4.9, 143, 'aprovado', array['unhas']::text[], 60),
  ('29cccfc1-90d0-54a3-ac84-2f555951459e', 'p-renata', 'Renata Lima', 'Maquiadora', 'Maquiagem social, noivas e editoriais. Pele iluminada e duradoura.', 'Vila Andrade, SP', 10, false, 4.9, 57, 'aprovado', array['maquiagem', 'estetica']::text[], 60)
on conflict (id) do nothing;

insert into public.professional_services (professional_id, service_id) values
  ('876a9045-e4fb-5c9f-adf3-efaf112061c3', '1b476aac-045f-5006-a01e-21acdbf9aa1c'),
  ('876a9045-e4fb-5c9f-adf3-efaf112061c3', 'b0e64556-3a63-547d-a2c0-50f568ef4b6d'),
  ('876a9045-e4fb-5c9f-adf3-efaf112061c3', '3be7eb14-ea3d-533d-aaac-d103994386ac'),
  ('876a9045-e4fb-5c9f-adf3-efaf112061c3', 'b0a9545f-4879-578d-a038-039aa8ba6b80'),
  ('0b184185-5374-5ccc-a098-5c14c49b4fef', 'edc8ba54-fa27-5cb7-a5ea-b129a504f08f'),
  ('0b184185-5374-5ccc-a098-5c14c49b4fef', '2195add6-cc39-5832-a2a6-392bf3e913e5'),
  ('de96d93a-5b43-5dc2-aa93-2b40792cbd01', 'b0a9545f-4879-578d-a038-039aa8ba6b80'),
  ('de96d93a-5b43-5dc2-aa93-2b40792cbd01', '3be7eb14-ea3d-533d-aaac-d103994386ac'),
  ('de96d93a-5b43-5dc2-aa93-2b40792cbd01', 'b0e64556-3a63-547d-a2c0-50f568ef4b6d'),
  ('254a93a2-5049-592e-a80b-c9ec6ec49975', 'b0a9545f-4879-578d-a038-039aa8ba6b80'),
  ('254a93a2-5049-592e-a80b-c9ec6ec49975', '1b476aac-045f-5006-a01e-21acdbf9aa1c'),
  ('93c2c29e-8939-55ed-abcc-6b1894530c1e', '359f7654-a975-5d52-ac02-517276271b48'),
  ('93c2c29e-8939-55ed-abcc-6b1894530c1e', 'ad277cf4-e5cd-56d8-ab7a-68b76ad7ec4c'),
  ('93c2c29e-8939-55ed-abcc-6b1894530c1e', 'bcb87c1a-4742-5df5-a01f-05dc816ded56'),
  ('93c2c29e-8939-55ed-abcc-6b1894530c1e', 'e6bfc133-9329-59a2-acc1-7957a17fa46e'),
  ('ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', '4322b555-bd40-5d55-ad06-f9c6254ccc6c'),
  ('29cccfc1-90d0-54a3-ac84-2f555951459e', 'ef81c637-8a45-5c43-afdf-90137cbdac03'),
  ('29cccfc1-90d0-54a3-ac84-2f555951459e', 'ad277cf4-e5cd-56d8-ab7a-68b76ad7ec4c')
on conflict (professional_id, service_id) do nothing;

insert into public.working_hours (id, professional_id, weekday, start_time, end_time, slot_minutes) values
  ('9a98ec79-e09f-52c6-acc2-98a50b641da3', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 1, '09:00', '12:00', 60),
  ('7ccbae9d-6883-5690-a89d-a07c14545862', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 1, '13:00', '19:00', 60),
  ('7be5f91b-8270-5566-a317-47580d103afa', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 2, '09:00', '12:00', 60),
  ('4c37d634-1fc9-5796-a168-501be65c9b33', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 2, '13:00', '19:00', 60),
  ('538af359-54d8-5fa6-a85d-bb03958439b6', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 3, '09:00', '12:00', 60),
  ('cd50a162-71ae-5507-ae95-5600b0fab24f', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 3, '13:00', '19:00', 60),
  ('1223e4f3-97b0-5ca7-a48a-79d0088759b8', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 4, '09:00', '12:00', 60),
  ('7df2d589-a001-54ae-a5eb-4b91303b652e', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 4, '13:00', '19:00', 60),
  ('405ec49e-9ab1-58a9-a748-d792e6ffe108', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 5, '09:00', '12:00', 60),
  ('59753450-f553-5f9d-af7c-1f87f0af393a', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 5, '13:00', '19:00', 60),
  ('0489590c-d180-5a81-a95d-30bb8400836c', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 6, '09:00', '12:00', 60),
  ('77b5cc73-f372-5852-a5a5-0e5266e34951', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 6, '13:00', '19:00', 60),
  ('d5ec979c-edfc-5aa4-af8d-75536e2a37df', '0b184185-5374-5ccc-a098-5c14c49b4fef', 1, '09:00', '12:00', 60),
  ('37b0488f-f1c5-5367-a009-a00eab3435d0', '0b184185-5374-5ccc-a098-5c14c49b4fef', 1, '13:00', '19:00', 60),
  ('dee54af5-0168-5473-a25e-69a0cc1a884d', '0b184185-5374-5ccc-a098-5c14c49b4fef', 2, '09:00', '12:00', 60),
  ('f847d1d0-7e01-5d88-a5a7-538627259a80', '0b184185-5374-5ccc-a098-5c14c49b4fef', 2, '13:00', '19:00', 60),
  ('5ce47b6f-38f5-5a66-a194-b8586a8b1b55', '0b184185-5374-5ccc-a098-5c14c49b4fef', 3, '09:00', '12:00', 60),
  ('e10f09a0-4fed-5120-ae2a-648e46822b72', '0b184185-5374-5ccc-a098-5c14c49b4fef', 3, '13:00', '19:00', 60),
  ('19282c1e-fe31-5b8c-a7c9-be4eba2f326e', '0b184185-5374-5ccc-a098-5c14c49b4fef', 4, '09:00', '12:00', 60),
  ('ac673391-7cdf-5cc3-a381-a77c70b75607', '0b184185-5374-5ccc-a098-5c14c49b4fef', 4, '13:00', '19:00', 60),
  ('ccdc4b70-9d63-587c-adad-e0e78bc628ae', '0b184185-5374-5ccc-a098-5c14c49b4fef', 5, '09:00', '12:00', 60),
  ('be76f006-d76c-5c33-a8a4-2b5c5c719123', '0b184185-5374-5ccc-a098-5c14c49b4fef', 5, '13:00', '19:00', 60),
  ('4fbec093-a13d-58ba-ac13-e234e45d73b3', '0b184185-5374-5ccc-a098-5c14c49b4fef', 6, '09:00', '12:00', 60),
  ('3f632ba9-3eb7-5ebc-a9d3-a95a653f8ce2', '0b184185-5374-5ccc-a098-5c14c49b4fef', 6, '13:00', '19:00', 60),
  ('96a2383e-4838-5616-ac85-bb79baf0e34f', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 1, '09:00', '12:00', 60),
  ('521af1ba-38cb-5c69-a7ee-110751bf5e0a', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 1, '13:00', '19:00', 60),
  ('28e2b9b0-8cf2-5d05-a3fc-b7bea7752783', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 2, '09:00', '12:00', 60),
  ('b406d9a0-6374-5845-a4dd-d7ab1813cb89', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 2, '13:00', '19:00', 60),
  ('f47f6bb3-de36-5f09-a15d-7fe26e27ac6a', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 3, '09:00', '12:00', 60),
  ('6c46503f-73ae-5b49-a92d-8a93765d653d', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 3, '13:00', '19:00', 60),
  ('e94bc111-a7aa-50fd-af58-10ec4f64b2e6', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 4, '09:00', '12:00', 60),
  ('d1c139ca-319e-5453-a1bb-1593106f1495', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 4, '13:00', '19:00', 60),
  ('f2bec8ad-9ff5-569e-ad6c-388460fb8fc5', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 5, '09:00', '12:00', 60),
  ('a3bf4771-c9b9-5400-a6b1-886be6178d10', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 5, '13:00', '19:00', 60),
  ('3fd60df6-f3de-54a6-a0a4-f6eb7d68fc1e', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 6, '09:00', '12:00', 60),
  ('65670cef-dd9a-58ba-a27b-4373fb95693d', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 6, '13:00', '19:00', 60),
  ('defccfc6-ce13-5427-a83a-6583a284ce2e', '254a93a2-5049-592e-a80b-c9ec6ec49975', 1, '09:00', '12:00', 60),
  ('8b6c5ee5-b640-59af-a9f0-bcda9bfd43a2', '254a93a2-5049-592e-a80b-c9ec6ec49975', 1, '13:00', '19:00', 60),
  ('add0e360-b46d-54ce-a6b3-a0e328dcd119', '254a93a2-5049-592e-a80b-c9ec6ec49975', 2, '09:00', '12:00', 60),
  ('b8237086-ac15-56ef-a8ed-0cbdc070f3a0', '254a93a2-5049-592e-a80b-c9ec6ec49975', 2, '13:00', '19:00', 60),
  ('29a563a4-fdb7-5a3f-a78c-fcab8a6d2b50', '254a93a2-5049-592e-a80b-c9ec6ec49975', 3, '09:00', '12:00', 60),
  ('60085ed0-9706-5496-a10b-1f0d1a6ff7e0', '254a93a2-5049-592e-a80b-c9ec6ec49975', 3, '13:00', '19:00', 60),
  ('bee71c71-7ca3-536d-aac2-797bf997b82b', '254a93a2-5049-592e-a80b-c9ec6ec49975', 4, '09:00', '12:00', 60),
  ('a9c54da0-d6f5-539f-a231-a087aed444d5', '254a93a2-5049-592e-a80b-c9ec6ec49975', 4, '13:00', '19:00', 60),
  ('a06eb6c0-c237-56e3-a8ee-61630fc70226', '254a93a2-5049-592e-a80b-c9ec6ec49975', 5, '09:00', '12:00', 60),
  ('12640d21-b0f2-5d70-af86-6cf6d2b885df', '254a93a2-5049-592e-a80b-c9ec6ec49975', 5, '13:00', '19:00', 60),
  ('26608ca6-6150-5891-aee7-b2e468aa3cd0', '254a93a2-5049-592e-a80b-c9ec6ec49975', 6, '09:00', '12:00', 60),
  ('289eb534-4830-5848-a226-1d56b7608d52', '254a93a2-5049-592e-a80b-c9ec6ec49975', 6, '13:00', '19:00', 60),
  ('c6f8bede-439b-50ab-a9a2-7aa914b29ace', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 1, '09:00', '12:00', 60),
  ('9e53c743-ea24-551a-a303-97fb63a95270', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 1, '13:00', '19:00', 60),
  ('dc85d7cb-1b59-50c2-ac42-456ac787921d', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 2, '09:00', '12:00', 60),
  ('fec75643-c775-5142-ad87-90465f11918f', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 2, '13:00', '19:00', 60),
  ('3aad30c1-bd5d-56ac-a3ae-9665c193b7d5', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 3, '09:00', '12:00', 60),
  ('d3c7afbc-7e38-5ed7-ad62-f152103608f8', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 3, '13:00', '19:00', 60),
  ('14bdf908-aff5-5979-ac7b-d97a4c1ba2a2', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 4, '09:00', '12:00', 60),
  ('9925aefb-ee5e-561e-a313-7849e3769b4b', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 4, '13:00', '19:00', 60),
  ('9149280a-3d35-55d8-a848-9565f7429ee8', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 5, '09:00', '12:00', 60),
  ('dea2fde5-76f6-5de3-a064-7b1b8f7edb33', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 5, '13:00', '19:00', 60),
  ('1b878da1-6ca6-587f-aff3-c66989081c99', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 6, '09:00', '12:00', 60),
  ('d2ffe54f-35d6-5c4b-aca5-1091a877fc7d', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 6, '13:00', '19:00', 60),
  ('f963c799-4565-550e-a665-91b412f7f280', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 1, '09:00', '12:00', 60),
  ('f5541713-7f55-5fc5-a8d5-5cc8b669d446', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 1, '13:00', '19:00', 60),
  ('63639cdf-ed11-5354-aab1-3c4ef6a8be60', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 2, '09:00', '12:00', 60),
  ('f1f917c7-def1-57f8-ad60-6406b573ac04', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 2, '13:00', '19:00', 60),
  ('3c0a89be-96b7-5c7c-a2b6-dee1eb5d3255', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 3, '09:00', '12:00', 60),
  ('933d637a-a597-556b-ae3c-2039583ad99a', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 3, '13:00', '19:00', 60),
  ('0da1df7c-202e-5556-a94f-2851a327681b', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 4, '09:00', '12:00', 60),
  ('460aa44b-9280-5dd6-a26b-5082fb1cd9bc', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 4, '13:00', '19:00', 60),
  ('a3cd5db3-61a5-59e5-a118-77b8878e0adf', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 5, '09:00', '12:00', 60),
  ('b8e8d630-bd1d-5493-a3a9-68f28afe7128', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 5, '13:00', '19:00', 60),
  ('6e3f38c9-be81-5509-a808-5a962036d502', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 6, '09:00', '12:00', 60),
  ('67d7972b-8f87-5327-a797-fa5cc21b8648', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 6, '13:00', '19:00', 60),
  ('09f85098-d583-5835-a219-f0e43c1b8c7f', '29cccfc1-90d0-54a3-ac84-2f555951459e', 1, '09:00', '12:00', 60),
  ('d981b6a2-968a-5b56-aabf-9927f0232a1e', '29cccfc1-90d0-54a3-ac84-2f555951459e', 1, '13:00', '19:00', 60),
  ('77d4edd0-1d19-5ccf-af12-1244179901f5', '29cccfc1-90d0-54a3-ac84-2f555951459e', 2, '09:00', '12:00', 60),
  ('8fb0a2aa-690c-5a97-ae78-a1ef61a55e73', '29cccfc1-90d0-54a3-ac84-2f555951459e', 2, '13:00', '19:00', 60),
  ('da976520-8ec5-5bda-ad14-2bd5d2089628', '29cccfc1-90d0-54a3-ac84-2f555951459e', 3, '09:00', '12:00', 60),
  ('4751a9eb-fbce-5ea8-a4f5-8fdfa3f5f1d7', '29cccfc1-90d0-54a3-ac84-2f555951459e', 3, '13:00', '19:00', 60),
  ('e65358ff-18f0-5cbd-a563-88f2d8761a8d', '29cccfc1-90d0-54a3-ac84-2f555951459e', 4, '09:00', '12:00', 60),
  ('c719cdbf-52d5-5e48-a6cb-bc3bb7054e83', '29cccfc1-90d0-54a3-ac84-2f555951459e', 4, '13:00', '19:00', 60),
  ('58827807-784e-5936-a617-6e84cfa9bb85', '29cccfc1-90d0-54a3-ac84-2f555951459e', 5, '09:00', '12:00', 60),
  ('fb2ce68a-c849-5d7b-a576-dbe5582a65e1', '29cccfc1-90d0-54a3-ac84-2f555951459e', 5, '13:00', '19:00', 60),
  ('91b314f2-393a-5d64-a202-c5bd56ec87e5', '29cccfc1-90d0-54a3-ac84-2f555951459e', 6, '09:00', '12:00', 60),
  ('f21c62f9-ced8-5e75-a257-55c681fb7aab', '29cccfc1-90d0-54a3-ac84-2f555951459e', 6, '13:00', '19:00', 60)
on conflict (id) do nothing;

insert into public.reviews (id, professional_id, author_name, rating, comment, created_at) values
  ('8a6f1f34-2981-5510-a799-aa49f9d8b713', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 'Juliana M.', 5, 'Atendimento impecável! Saí do salão me sentindo outra pessoa.', '2026-10-28'),
  ('12130002-dc99-50b9-ad34-dde4c931bcb5', '876a9045-e4fb-5c9f-adf3-efaf112061c3', 'Patrícia S.', 5, 'A Ana entende exatamente o que a gente quer. Recomendo muito.', '2026-10-12'),
  ('0fcf71b6-d531-53bd-a666-e81ed1efc91b', '0b184185-5374-5ccc-a098-5c14c49b4fef', 'Rafael T.', 5, 'Melhor degradê da região. Pontual e caprichoso.', '2026-11-02'),
  ('ddba7ab3-d9bf-5fc8-ad5b-d9fb57dd9967', '0b184185-5374-5ccc-a098-5c14c49b4fef', 'Bruno L.', 5, 'Ambiente top e atendimento rápido.', '2026-10-20'),
  ('1e1de711-e27d-5e24-a71e-b058b5b7670c', 'de96d93a-5b43-5dc2-aa93-2b40792cbd01', 'Camila R.', 5, 'Meu loiro nunca ficou tão bonito e o cabelo continua saudável!', '2026-10-30'),
  ('e2a082a1-db9d-5b52-a671-df36222a753d', '254a93a2-5049-592e-a80b-c9ec6ec49975', 'Fernanda P.', 5, 'Balayage perfeito, muito profissional.', '2026-10-08'),
  ('b7967e1a-8c99-5b1d-acd9-12cd0eba0e54', '93c2c29e-8939-55ed-abcc-6b1894530c1e', 'Larissa C.', 5, 'Limpeza de pele maravilhosa, mãos de fada!', '2026-11-05'),
  ('64619fc4-ff18-5a5f-a010-2420b316fed3', 'ac242b2c-eadd-5e43-aa05-d0dc3e6f6b9d', 'Aline F.', 5, 'Unhas lindas e duram muito. Super caprichosa.', '2026-11-01'),
  ('225067b3-c471-586b-adcd-61abb356b890', '29cccfc1-90d0-54a3-ac84-2f555951459e', 'Bianca O.', 5, 'Make perfeita para meu casamento, durou a noite toda!', '2026-09-21')
on conflict (id) do nothing;

insert into public.courses (id, slug, title, subtitle, area, level, duration_hours, modality, start_date, seats, description, modules, certificate, icon, published) values
  ('650a3fde-8e9c-536b-a84a-d42f722ea881', 'c-cabeleireiro', 'Curso de Cabeleireiro', 'Básico e Avançado', 'cabelo', 'Iniciante', 120, 'Presencial', '2026-12-01', 30, 'Formação completa em cabeleireiro: visagismo, cortes, escovas, química e atendimento. Turmas práticas com modelos reais.', array['Fundamentos e visagismo', 'Técnicas de corte feminino', 'Escova e finalização', 'Coloração e química', 'Atendimento e postura profissional']::text[], true, 'cut-outline', true),
  ('93e7979a-4991-5bc4-a1e1-0542b2d7d3cf', 'c-barbeiro', 'Curso de Barbeiro', 'Do básico ao profissional', 'barba', 'Iniciante', 80, 'Presencial', '2026-12-08', 25, 'Aprenda cortes masculinos clássicos e modernos, degradê, navalha e barboterapia.', array['Ferramentas e higiene', 'Cortes clássicos', 'Degradê e freestyle', 'Barba e barboterapia']::text[], true, 'man-outline', true),
  ('fe857ced-9017-5be6-a194-89c416d6ee28', 'c-manicure', 'Manicure e Pedicure', 'Beleza e saúde nas suas mãos', 'unhas', 'Iniciante', 40, 'Presencial', '2026-11-24', 20, 'Técnicas de cutilagem, esmaltação, biossegurança e introdução à nail art.', array['Biossegurança', 'Cutilagem', 'Esmaltação perfeita', 'Nail art básica']::text[], true, 'hand-left-outline', true),
  ('ae5fc051-522e-5a21-a211-828a6176087e', 'c-depilacao', 'Depilação', 'Técnicas profissionais', 'estetica', 'Iniciante', 24, 'Presencial', '2026-12-15', 18, 'Depilação com cera quente e fria, linha e cuidados pós-depilação.', array['Tipos de pele e pelos', 'Cera quente e fria', 'Depilação com linha']::text[], true, 'leaf-outline', true),
  ('aabf69ed-60ce-5c3f-a5f4-6828a42815e3', 'c-facial', 'Estética Facial', 'Cuidados e bem-estar', 'estetica', 'Intermediário', 60, 'Híbrido', '2027-01-12', 20, 'Limpeza de pele, protocolos faciais, análise de pele e cosmetologia.', array['Anatomia da pele', 'Limpeza de pele', 'Protocolos e peelings', 'Cosmetologia']::text[], true, 'sparkles-outline', true),
  ('2a47954b-8f77-59f3-a414-9093e109687f', 'c-empreender', 'Empreendedorismo', 'Gestão e atendimento', 'gestao', 'Iniciante', 16, 'Online', '2026-11-20', 200, 'Como abrir seu próprio negócio de beleza: precificação, redes sociais, MEI e fidelização.', array['Precificação', 'Marketing nas redes sociais', 'Formalização e MEI', 'Fidelização de clientes']::text[], true, 'briefcase-outline', true)
on conflict (id) do nothing;

insert into public.jobs (id, slug, title, company, location, job_type, salary, description, requirements, benefits, icon, open, created_at) values
  ('82c88169-2ba9-540b-a4ba-e0eeab550a7e', 'j-cabeleireiro', 'Cabeleireiro(a)', 'Salão Bella Vista', 'Zona Sul - SP', 'Tempo integral', 'R$ 2.500 + comissão', 'Buscamos cabeleireiro(a) com experiência em cortes e escovas para equipe em crescimento.', array['Experiência mínima de 1 ano', 'Disponibilidade aos sábados', 'Boa comunicação']::text[], array['Vale-transporte', 'Comissão de 40%', 'Cursos de atualização']::text[], 'cut-outline', true, '2026-11-09'),
  ('b408f935-fefd-53e6-af2d-cbd8856ecaac', 'j-barbeiro', 'Barbeiro(a)', 'Barbearia Parceira', 'Campo Limpo - SP', 'Meio período', 'Comissionado', 'Barbearia parceira da Tesourinha contrata barbeiro(a) para período da tarde.', array['Domínio de degradê', 'Curso de barbeiro concluído']::text[], array['Comissão de 50%', 'Ambiente climatizado']::text[], 'man-outline', true, '2026-11-07'),
  ('5684e58a-1d8a-5143-a717-8181f4fa02a9', 'j-manicure', 'Manicure', 'Clínica de Estética Lumi', 'Moema - SP', 'Tempo integral', 'R$ 1.900 + comissão', 'Vaga para manicure e pedicure com conhecimento em esmaltação em gel.', array['Certificado de biossegurança', 'Experiência com gel']::text[], array['Vale-refeição', 'Plano de saúde após 3 meses']::text[], 'hand-left-outline', true, '2026-11-05'),
  ('6a241ef1-5d34-5ace-a751-1f02cbf0e024', 'j-esteticista', 'Esteticista', 'Spa e Bem-estar Aura', 'Vila Mariana - SP', 'Meio período', null, 'Atendimento facial e corporal em spa urbano.', array['Formação em estética', 'Experiência com protocolos faciais']::text[], array['Horário flexível', 'Desconto em tratamentos']::text[], 'sparkles-outline', true, '2026-11-03'),
  ('9670f83c-d287-5ebe-a3a4-d8819781c033', 'j-recepcionista', 'Recepcionista', 'Salão de Beleza Glow', 'Santo Amaro - SP', 'Tempo integral', 'R$ 1.800', 'Recepção, agenda de clientes e atendimento via WhatsApp.', array['Ensino médio completo', 'Boa organização']::text[], array['Vale-transporte', 'Vale-refeição']::text[], 'call-outline', true, '2026-11-01')
on conflict (id) do nothing;


-- ======== 0005_seguranca.sql ========
-- Tesourinha Beauty · ajustes apontados pelo Security Advisor do Supabase

-- Funções de gatilho não devem ser chamadas pela API (/rest/v1/rpc/...).
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.on_professional_approved() from public, anon, authenticated;
revoke execute on function public.refresh_professional_rating() from public, anon, authenticated;

-- search_path fixo nas funções de proteção (evita sequestro de search_path).
alter function public.protect_profile_role() set search_path = public;
alter function public.protect_professional_fields() set search_path = public;

-- Observação: is_admin() e my_professional_id() continuam executáveis por anon/authenticated
-- porque são usadas nas políticas de RLS. As views professional_busy_slots, professional_days_off
-- e course_enrollment_counts são "security definer" de propósito: expõem só dados agregados/mínimos
-- (horário ocupado, dia de folga, nº de inscritos) de tabelas que são privadas.


-- ======== 0006_painel.sql ========
-- Tesourinha Beauty · dados que o painel administrativo precisa

-- E-mail no perfil (o painel lista usuários; auth.users não é acessível pela API).
alter table public.profiles add column if not exists email text;

update public.profiles p set email = u.email
from auth.users u
where u.id = p.id and p.email is null;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, phone, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'phone',
    new.email
  );
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Valor do agendamento: quando o app não envia, usa o preço do serviço
-- (o preço do profissional, se houver, tem prioridade).
create or replace function public.fill_booking_price()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.price is null then
    select coalesce(ps.price, s.price_from) into new.price
    from public.services s
    left join public.professional_services ps
      on ps.service_id = s.id and ps.professional_id = new.professional_id
    where s.id = new.service_id;
  end if;
  return new;
end $$;
revoke execute on function public.fill_booking_price() from public, anon, authenticated;

drop trigger if exists bookings_fill_price on public.bookings;
create trigger bookings_fill_price
  before insert on public.bookings
  for each row execute function public.fill_booking_price();


-- ======== 0007_permissoes_api.sql ========
-- Tesourinha Beauty · permissões da API (Data API)
-- Projetos novos do Supabase não liberam mais as tabelas do schema public para os papéis da API
-- automaticamente. Quem decide o que cada um vê continua sendo o RLS (políticas das migrações anteriores).

grant usage on schema public to anon, authenticated;

-- Visitante (sem login): só leitura do catálogo público.
grant select on public.categories, public.services, public.professionals, public.professional_services,
  public.working_hours, public.reviews, public.courses, public.jobs to anon;

-- Usuário logado: acesso às tabelas, sempre filtrado pelas políticas de RLS.
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Views públicas (já liberadas nas migrações 0002/0003; repetido por segurança).
grant select on public.professional_busy_slots, public.professional_days_off, public.course_enrollment_counts to anon, authenticated;

-- Tabelas criadas no futuro por migrações já nascem liberadas para usuários logados (RLS continua valendo).
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;


-- ======== 0008_fotos.sql ========
-- Fotos reais: bucket público "fotos" no Supabase Storage.
-- Cada usuário envia só para a própria pasta (<uid>/...); o admin envia para qualquer pasta.
-- Leitura é pela URL pública (bucket público), sem permitir listar arquivos.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "fotos_envio_propria_pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

create policy "fotos_atualiza_propria_pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'fotos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

create policy "fotos_remove_propria_pasta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Foto/capa dos cursos e foto do profissional já existem (courses.cover_url, professionals.avatar_url).


-- ======== 0009_notificacoes.sql ========
-- Notificações: central de avisos no app (cliente e profissional), lembrete de agendamento
-- e push no celular (Expo Push, enviado pela Edge Function "enviar-push").

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------
-- Avisos
-- ---------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,          -- novo_agendamento | confirmado | cancelado | concluido | lembrete | aprovado | aviso
  title text not null,
  body text not null,
  link text,                   -- rota no app, ex.: /bookings ou /appointment/<id>
  app text not null default 'cliente' check (app in ('cliente', 'pro')),
  read_at timestamptz,
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;

create policy "ver meus avisos" on public.notifications for select using (user_id = auth.uid());
create policy "marcar meus avisos" on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "apagar meus avisos" on public.notifications for delete using (user_id = auth.uid());
create policy "admin gerencia avisos" on public.notifications for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------
-- Tokens de push dos aparelhos
-- ---------------------------------------------------------------
create table public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  app text not null check (app in ('cliente', 'pro')),
  platform text,
  updated_at timestamptz not null default now()
);
alter table public.push_tokens enable row level security;
create policy "meus aparelhos" on public.push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Preferências (tela Configurações do app do cliente)
alter table public.profiles
  add column notify_reminders boolean not null default true,
  add column notify_courses boolean not null default true,
  add column notify_jobs boolean not null default false;

alter table public.bookings add column reminder_sent_at timestamptz;

-- ---------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------
create or replace function public.notify_user(p_user uuid, p_app text, p_kind text, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  insert into public.notifications (user_id, app, kind, title, body, link)
  values (p_user, p_app, p_kind, p_title, p_body, p_link);
end $$;
revoke execute on function public.notify_user(uuid, text, text, text, text, text) from public, anon, authenticated;

create or replace function public.fmt_br(ts timestamptz)
returns text language sql immutable set search_path = public as $$
  select to_char(ts at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
$$;

-- ---------------------------------------------------------------
-- Gatilhos de agendamento
-- ---------------------------------------------------------------
create or replace function public.on_booking_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro record;
  v_service text;
  v_client text;
  v_when text := public.fmt_br(new.starts_at);
begin
  select p.id, p.name, p.profile_id into v_pro from public.professionals p where p.id = new.professional_id;
  select s.name into v_service from public.services s where s.id = new.service_id;
  select coalesce(pr.full_name, new.client_name, 'Cliente') into v_client
    from (select 1) x left join public.profiles pr on pr.id = new.user_id;

  if tg_op = 'INSERT' then
    -- Encaixe é lançado pelo próprio profissional: não precisa avisar ninguém.
    if new.source = 'app' then
      perform public.notify_user(v_pro.profile_id, 'pro', 'novo_agendamento', 'Novo agendamento',
        format('%s marcou %s para %s.', v_client, v_service, v_when), '/appointment/' || new.id);
      perform public.notify_user(new.user_id, 'cliente', 'confirmado', 'Agendamento confirmado',
        format('%s com %s, %s.', v_service, v_pro.name, v_when), '/bookings');
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'cancelado' then
      if auth.uid() is not null and auth.uid() = new.user_id then
        perform public.notify_user(v_pro.profile_id, 'pro', 'cancelado', 'Agendamento cancelado',
          format('%s cancelou %s de %s.', v_client, v_service, v_when), '/appointment/' || new.id);
      else
        perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Agendamento cancelado',
          format('%s com %s, %s, foi cancelado. Que tal escolher outro horário?', v_service, v_pro.name, v_when), '/bookings');
      end if;
    elsif new.status = 'concluido' then
      perform public.notify_user(new.user_id, 'cliente', 'concluido', 'Como foi seu atendimento?',
        format('Conte como foi %s com %s. Sua avaliação ajuda outros clientes.', v_service, v_pro.name), '/bookings');
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.on_booking_notify() from public, anon, authenticated;

create trigger bookings_notify
  after insert or update of status on public.bookings
  for each row execute function public.on_booking_notify();

-- Cadastro profissional aprovado pela Associação
create or replace function public.on_professional_status_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'aprovado' and old.status is distinct from 'aprovado' then
    perform public.notify_user(new.profile_id, 'pro', 'aprovado', 'Cadastro aprovado!',
      'Seu perfil já aparece para os clientes no app Tesourinha Beauty. Boas vendas!', '/');
  end if;
  return new;
end $$;
revoke execute on function public.on_professional_status_notify() from public, anon, authenticated;

create trigger professionals_status_notify
  after update of status on public.professionals
  for each row execute function public.on_professional_status_notify();

-- ---------------------------------------------------------------
-- Lembrete: ~24h antes (ou 2h antes, para quem marcou em cima da hora)
-- ---------------------------------------------------------------
create or replace function public.send_booking_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select b.id, b.user_id, b.starts_at, s.name as service, p.name as pro
    from public.bookings b
    join public.services s on s.id = b.service_id
    join public.professionals p on p.id = b.professional_id
    join public.profiles pr on pr.id = b.user_id
    where b.status = 'confirmado'
      and b.reminder_sent_at is null
      and b.starts_at > now()
      and (
        (b.starts_at <= now() + interval '24 hours' and b.created_at <= b.starts_at - interval '26 hours')
        or b.starts_at <= now() + interval '2 hours'
      )
      and pr.notify_reminders
    for update of b skip locked
  loop
    perform public.notify_user(r.user_id, 'cliente', 'lembrete', 'Lembrete do seu horário',
      format('%s com %s, %s. Até lá!', r.service, r.pro, public.fmt_br(r.starts_at)), '/bookings');
    update public.bookings set reminder_sent_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.send_booking_reminders() from public, anon, authenticated;

select cron.schedule('lembretes-agendamento', '*/10 * * * *', $$select public.send_booking_reminders()$$);

-- ---------------------------------------------------------------
-- Push: cada aviso novo chama a Edge Function "enviar-push" (que só envia
-- avisos ainda não enviados, então chamá-la de novo não duplica nada).
-- ---------------------------------------------------------------
create or replace function public.on_notification_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.push_tokens t where t.user_id = new.user_id and t.app = new.app) then
    perform net.http_post(
      url := 'https://nwykuwvtmvwlycizojom.supabase.co/functions/v1/enviar-push',
      body := jsonb_build_object('id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return new;
end $$;
revoke execute on function public.on_notification_push() from public, anon, authenticated;

create trigger notifications_push
  after insert on public.notifications
  for each row execute function public.on_notification_push();

grant select, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;


-- ======== 0010_excluir_conta.sql ========
-- Exclusão de conta pelo próprio usuário (exigência da Apple e da LGPD).
-- Apaga o login e o perfil (e, em cascata, agendamentos, favoritos, inscrições, currículo,
-- candidaturas, avisos e aparelhos). O cadastro profissional, se houver, sai do app
-- e perde os dados de contato, mas o histórico de atendimentos de outros clientes é mantido.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Entre na sua conta para excluí-la';
  end if;
  update public.professionals
     set active = false, phone = null, avatar_url = null, bio = ''
   where profile_id = v_uid;
  delete from auth.users where id = v_uid;
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;


-- ======== 0011_area_aluno.sql ========
-- Área do Aluno: aulas das turmas, presença por QR Code, materiais e certificado digital.

-- ---------------------------------------------------------------
-- Aulas (encontros) de cada curso
-- ---------------------------------------------------------------
create table public.course_classes (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  title text not null,                       -- ex.: "Módulo 1 · Visagismo"
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  room text,
  teacher text,
  -- Código do QR da chamada (o aluno escaneia na aula). Só o admin enxerga.
  check_in_code text not null unique default encode(extensions.gen_random_bytes(9), 'hex'),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index course_classes_course_idx on public.course_classes (course_id, starts_at);
alter table public.course_classes enable row level security;

-- Aluno vê as aulas pela view my_course_classes (sem o código da chamada).
create policy "admin aulas" on public.course_classes for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------
-- Presença
-- ---------------------------------------------------------------
create table public.attendance (
  class_id uuid not null references public.course_classes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  method text not null default 'qr' check (method in ('qr', 'manual')),
  checked_at timestamptz not null default now(),
  primary key (class_id, user_id)
);
alter table public.attendance enable row level security;
create policy "minha presença" on public.attendance for select using (user_id = auth.uid() or public.is_admin());
create policy "admin presença" on public.attendance for all using (public.is_admin()) with check (public.is_admin());

-- Aulas que o aluno logado pode ver (sem o código da chamada) e se ele esteve presente.
create view public.my_course_classes with (security_invoker = false) as
  select c.id, c.course_id, c.title, c.starts_at, c.ends_at, c.room, c.teacher,
         exists (select 1 from public.attendance a where a.class_id = c.id and a.user_id = auth.uid()) as present
  from public.course_classes c
  where exists (
    select 1 from public.enrollments e
    where e.course_id = c.course_id and e.user_id = auth.uid() and e.status in ('inscrito', 'concluído')
  );

-- ---------------------------------------------------------------
-- Materiais (apostilas, vídeos, links)
-- ---------------------------------------------------------------
create table public.course_materials (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  title text not null,
  url text not null,
  kind text not null default 'link' check (kind in ('pdf', 'video', 'link')),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.course_materials enable row level security;
create policy "materiais do meu curso" on public.course_materials for select using (
  public.is_admin() or exists (
    select 1 from public.enrollments e
    where e.course_id = course_materials.course_id and e.user_id = auth.uid() and e.status in ('inscrito', 'concluído')
  )
);
create policy "admin materiais" on public.course_materials for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------
-- Certificado
-- ---------------------------------------------------------------
alter table public.enrollments
  add column completed_at timestamptz,
  add column certificate_code text unique;

-- Presença por QR: o aluno logado envia o código lido na aula.
-- Vale de 30 min antes do início até 30 min depois do fim da aula.
create or replace function public.check_in(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  c record;
begin
  if v_uid is null then raise exception 'Entre na sua conta para registrar a presença'; end if;
  select cc.*, co.title as course_title into c
    from public.course_classes cc join public.courses co on co.id = cc.course_id
   where cc.check_in_code = lower(trim(p_code));
  if not found then raise exception 'QR Code inválido'; end if;
  if now() < c.starts_at - interval '30 minutes' or now() > c.ends_at + interval '30 minutes' then
    raise exception 'A chamada desta aula não está aberta agora';
  end if;
  if not exists (select 1 from public.enrollments e where e.course_id = c.course_id and e.user_id = v_uid and e.status = 'inscrito') then
    raise exception 'Você não está inscrito(a) neste curso';
  end if;
  insert into public.attendance (class_id, user_id, method) values (c.id, v_uid, 'qr')
  on conflict (class_id, user_id) do nothing;
  return json_build_object('course', c.course_title, 'class', c.title, 'course_id', c.course_id);
end $$;
revoke execute on function public.check_in(text) from public, anon;
grant execute on function public.check_in(text) to authenticated;

-- Ao concluir (admin marca "concluído"): gera o código do certificado, avisa o aluno
-- e, se ele já for profissional, aplica o selo "Formado pela Tesourinha".
create or replace function public.on_enrollment_completed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_course text;
begin
  if new.status = 'concluído' and old.status is distinct from 'concluído' then
    new.completed_at := coalesce(new.completed_at, now());
    new.certificate_code := coalesce(new.certificate_code, upper(encode(extensions.gen_random_bytes(5), 'hex')));
    select title into v_course from public.courses where id = new.course_id;
    perform public.notify_user(new.user_id, 'cliente', 'aprovado', 'Parabéns, você se formou!',
      format('Seu certificado do curso %s está pronto no app.', v_course), '/my/courses');
    update public.professionals set tesourinha_alumni = true where profile_id = new.user_id;
  end if;
  return new;
end $$;
revoke execute on function public.on_enrollment_completed() from public, anon, authenticated;

create trigger enrollments_completed
  before update of status on public.enrollments
  for each row execute function public.on_enrollment_completed();

-- Quem se formou e depois vira profissional já entra com o selo.
create or replace function public.on_professional_alumni()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.enrollments e where e.user_id = new.profile_id and e.status = 'concluído') then
    new.tesourinha_alumni := true;
  end if;
  return new;
end $$;
revoke execute on function public.on_professional_alumni() from public, anon, authenticated;

create trigger professionals_alumni
  before insert on public.professionals
  for each row execute function public.on_professional_alumni();

-- Verificação pública do certificado (página /certificado no site).
create or replace function public.verify_certificate(p_code text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'name', p.full_name,
    'course', c.title,
    'hours', c.duration_hours,
    'completed_at', e.completed_at,
    'code', e.certificate_code
  )
  from public.enrollments e
  join public.profiles p on p.id = e.user_id
  join public.courses c on c.id = e.course_id
  where e.certificate_code = upper(trim(p_code)) and e.status = 'concluído'
$$;
grant execute on function public.verify_certificate(text) to anon, authenticated;

grant select on public.my_course_classes to authenticated;
grant select on public.attendance, public.course_materials to authenticated;
grant select, insert, update, delete on public.course_classes, public.attendance, public.course_materials to authenticated;


-- ======== 0012_materiais.sql ========
-- Apostilas em PDF dos cursos: bucket público "materiais" (só o admin envia).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('materiais', 'materiais', true, 31457280, array['application/pdf'])
on conflict (id) do nothing;

create policy "materiais_admin_envia" on storage.objects
  for insert to authenticated with check (bucket_id = 'materiais' and public.is_admin());
create policy "materiais_admin_atualiza" on storage.objects
  for update to authenticated using (bucket_id = 'materiais' and public.is_admin());
create policy "materiais_admin_remove" on storage.objects
  for delete to authenticated using (bucket_id = 'materiais' and public.is_admin());


-- ======== 0013_pontos.sql ========
-- Pontos "Tesourinhas" e níveis (Bronze, Prata, Ouro).
-- Ganha-se pontos usando a plataforma; eles valem 12 meses e viram cupons de desconto na loja.

-- ---------------------------------------------------------------
-- Regras (o admin ajusta os valores no painel)
-- ---------------------------------------------------------------
create table public.points_rules (
  key text primary key,
  label text not null,
  points int not null check (points >= 0),
  active boolean not null default true
);
insert into public.points_rules (key, label, points) values
  ('atendimento_cliente', 'Atendimento concluído (cliente)', 50),
  ('avaliacao', 'Avaliação publicada', 20),
  ('curso_concluido', 'Curso concluído', 200),
  ('indicacao', 'Amigo indicado fez o 1º atendimento', 100),
  ('atendimento_pro', 'Atendimento concluído (profissional)', 20)
on conflict (key) do nothing;
alter table public.points_rules enable row level security;
create policy "regras visíveis" on public.points_rules for select using (true);
create policy "admin regras" on public.points_rules for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------
-- Extrato
-- ---------------------------------------------------------------
create table public.points_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  delta int not null check (delta <> 0),
  reason text not null,                 -- chave da regra, 'resgate' ou 'ajuste'
  description text not null,
  ref_id uuid,                          -- agendamento, avaliação, inscrição, cupom...
  created_at timestamptz not null default now(),
  expires_at timestamptz,               -- só para créditos (12 meses)
  unique (user_id, reason, ref_id)      -- evita crédito em dobro
);
create index points_ledger_user_idx on public.points_ledger (user_id, created_at desc);
alter table public.points_ledger enable row level security;
create policy "meu extrato" on public.points_ledger for select using (user_id = auth.uid() or public.is_admin());
create policy "admin extrato" on public.points_ledger for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------
-- Cupons (resgate de pontos)
-- ---------------------------------------------------------------
create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  code text not null unique default upper(encode(extensions.gen_random_bytes(4), 'hex')),
  value numeric(10, 2) not null check (value > 0),
  source text not null default 'pontos',
  expires_at timestamptz not null default now() + interval '90 days',
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.coupons enable row level security;
create policy "meus cupons" on public.coupons for select using (user_id = auth.uid() or public.is_admin());
create policy "admin cupons" on public.coupons for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------
-- Indicação
-- ---------------------------------------------------------------
alter table public.profiles
  add column referral_code text unique,
  add column referred_by uuid references public.profiles (id) on delete set null;

-- Código de indicação do usuário logado (gera na primeira vez, para contas antigas).
create or replace function public.my_referral_code()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_code text;
begin
  if auth.uid() is null then return null; end if;
  select referral_code into v_code from public.profiles where id = auth.uid();
  if v_code is null then
    v_code := upper(encode(extensions.gen_random_bytes(3), 'hex'));
    update public.profiles set referral_code = v_code where id = auth.uid();
  end if;
  return v_code;
end $$;
revoke execute on function public.my_referral_code() from public, anon;
grant execute on function public.my_referral_code() to authenticated;

create or replace function public.set_referral_code()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.referral_code is null then
    new.referral_code := upper(encode(extensions.gen_random_bytes(3), 'hex'));
  end if;
  return new;
end $$;
create trigger profiles_referral_code before insert on public.profiles
  for each row execute function public.set_referral_code();

-- Quem se cadastra com código de indicação (metadado "ref" do cadastro) fica ligado a quem indicou.
create or replace function public.link_referral()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ref text;
  v_by uuid;
begin
  select raw_user_meta_data->>'ref' into v_ref from auth.users where id = new.id;
  if v_ref is not null and length(trim(v_ref)) > 0 then
    select id into v_by from public.profiles where referral_code = upper(trim(v_ref)) and id <> new.id;
    if v_by is not null then
      update public.profiles set referred_by = v_by where id = new.id;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.link_referral() from public, anon, authenticated;
create trigger profiles_link_referral after insert on public.profiles
  for each row execute function public.link_referral();

-- ---------------------------------------------------------------
-- Saldo (FIFO: o resgate consome primeiro os pontos mais antigos) e nível
-- ---------------------------------------------------------------
create or replace function public.points_summary(p_user uuid default auth.uid())
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_spent int;
  v_balance int := 0;
  v_year int;
  v_expiring int := 0;
  r record;
  v_use int;
  v_left int;
  v_level text;
  v_next int;
begin
  if p_user is null or (p_user <> auth.uid() and not public.is_admin()) then
    raise exception 'Sem acesso';
  end if;
  select coalesce(-sum(delta), 0) into v_spent from public.points_ledger where user_id = p_user and delta < 0;
  for r in select delta, expires_at from public.points_ledger where user_id = p_user and delta > 0 order by created_at loop
    v_use := least(r.delta, v_spent);
    v_spent := v_spent - v_use;
    v_left := r.delta - v_use;
    if r.expires_at is null or r.expires_at > now() then
      v_balance := v_balance + v_left;
      if r.expires_at is not null and r.expires_at <= now() + interval '30 days' then
        v_expiring := v_expiring + v_left;
      end if;
    end if;
  end loop;
  select coalesce(sum(delta), 0) into v_year from public.points_ledger
   where user_id = p_user and delta > 0 and created_at > now() - interval '12 months';
  v_level := case when v_year >= 1500 then 'Ouro' when v_year >= 500 then 'Prata' else 'Bronze' end;
  v_next := case when v_year >= 1500 then null when v_year >= 500 then 1500 else 500 end;
  return json_build_object('balance', v_balance, 'year_points', v_year, 'level', v_level,
    'next_level_at', v_next, 'expiring_30d', v_expiring);
end $$;
grant execute on function public.points_summary(uuid) to authenticated;

-- Crédito de pontos conforme a regra (ignora regra desligada e crédito repetido).
create or replace function public.award_points(p_user uuid, p_rule text, p_ref uuid, p_desc text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pts int;
begin
  if p_user is null then return; end if;
  select points into v_pts from public.points_rules where key = p_rule and active;
  if v_pts is null or v_pts <= 0 then return; end if;
  insert into public.points_ledger (user_id, delta, reason, description, ref_id, expires_at)
  values (p_user, v_pts, p_rule, p_desc, p_ref, now() + interval '12 months')
  on conflict (user_id, reason, ref_id) do nothing;
  if found then
    perform public.notify_user(p_user, case when p_rule = 'atendimento_pro' then 'pro' else 'cliente' end, 'pontos',
      format('+%s Tesourinhas', v_pts), p_desc, '/points');
  end if;
end $$;
revoke execute on function public.award_points(uuid, text, uuid, text) from public, anon, authenticated;

-- Resgate: 100 pontos = R$ 5,00 de cupom (múltiplos de 100).
create or replace function public.redeem_points(p_points int)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_balance int;
  v_coupon public.coupons;
begin
  if v_uid is null then raise exception 'Entre na sua conta'; end if;
  if p_points is null or p_points < 100 or p_points % 100 <> 0 then
    raise exception 'Resgate em múltiplos de 100 pontos';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_uid::text));
  v_balance := (public.points_summary(v_uid)->>'balance')::int;
  if v_balance < p_points then raise exception 'Saldo insuficiente'; end if;
  insert into public.coupons (user_id, value) values (v_uid, p_points / 100 * 5) returning * into v_coupon;
  insert into public.points_ledger (user_id, delta, reason, description, ref_id)
  values (v_uid, -p_points, 'resgate', format('Cupom %s de R$ %s', v_coupon.code, to_char(v_coupon.value, 'FM999990D00')), v_coupon.id);
  return json_build_object('code', v_coupon.code, 'value', v_coupon.value, 'expires_at', v_coupon.expires_at);
end $$;
revoke execute on function public.redeem_points(int) from public, anon;
grant execute on function public.redeem_points(int) to authenticated;

-- ---------------------------------------------------------------
-- Gatilhos que dão pontos
-- ---------------------------------------------------------------
create or replace function public.on_booking_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro record;
  v_service text;
  v_ref uuid;
  v_first boolean;
begin
  if new.status = 'concluido' and old.status is distinct from 'concluido' then
    select name, profile_id into v_pro from public.professionals where id = new.professional_id;
    select name into v_service from public.services where id = new.service_id;
    perform public.award_points(new.user_id, 'atendimento_cliente', new.id, format('%s com %s', v_service, v_pro.name));
    perform public.award_points(v_pro.profile_id, 'atendimento_pro', new.id, format('Atendimento de %s', v_service));
    -- Indicação: primeiro atendimento concluído do indicado vale pontos para quem indicou.
    if new.user_id is not null then
      select referred_by into v_ref from public.profiles where id = new.user_id;
      select not exists (select 1 from public.bookings b where b.user_id = new.user_id and b.status = 'concluido' and b.id <> new.id) into v_first;
      if v_ref is not null and v_first then
        perform public.award_points(v_ref, 'indicacao', new.user_id, 'Seu convite virou atendimento');
      end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.on_booking_points() from public, anon, authenticated;
create trigger bookings_points after update of status on public.bookings
  for each row execute function public.on_booking_points();

create or replace function public.on_review_points()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.award_points(new.user_id, 'avaliacao', new.id, 'Obrigado pela avaliação!');
  return new;
end $$;
revoke execute on function public.on_review_points() from public, anon, authenticated;
create trigger reviews_points after insert on public.reviews
  for each row execute function public.on_review_points();

create or replace function public.on_course_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_course text;
begin
  if new.status = 'concluído' and old.status is distinct from 'concluído' then
    select title into v_course from public.courses where id = new.course_id;
    perform public.award_points(new.user_id, 'curso_concluido', new.id, format('Formatura: %s', v_course));
  end if;
  return new;
end $$;
revoke execute on function public.on_course_points() from public, anon, authenticated;
create trigger enrollments_points after update of status on public.enrollments
  for each row execute function public.on_course_points();

grant select on public.points_rules to anon, authenticated;
grant select on public.points_ledger, public.coupons to authenticated;
grant insert, update, delete on public.points_rules, public.points_ledger, public.coupons to authenticated;


-- ======== 0014_loja.sql ========
-- Loja Tesourinha: produtos com preço Pro (profissional aprovado paga menos),
-- carrinho, pedidos, cupons de pontos e acompanhamento pelo painel.
-- Pagamento: começa "na retirada"; o Mercado Pago entra depois (colunas já previstas).

-- ---------------------------------------------------------------
-- Configuração (uma linha só)
-- ---------------------------------------------------------------
create table public.store_settings (
  id int primary key default 1 check (id = 1),
  open boolean not null default true,
  pro_discount_pct int not null default 15 check (pro_discount_pct between 0 and 90), -- desconto Pro padrão
  pickup_address text not null default 'Retirada na Associação Tesourinha',
  delivery_enabled boolean not null default false,
  delivery_fee numeric(10, 2) not null default 0 check (delivery_fee >= 0),
  online_payment boolean not null default false  -- liga quando o Mercado Pago estiver configurado
);
insert into public.store_settings (id) values (1) on conflict do nothing;
alter table public.store_settings enable row level security;
create policy "config visível" on public.store_settings for select using (true);
create policy "admin config" on public.store_settings for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------
-- Produtos
-- ---------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  category text not null default 'Cabelo',
  price numeric(10, 2) not null check (price > 0),
  pro_price numeric(10, 2) check (pro_price > 0),   -- vazio = usa o desconto Pro padrão
  stock int not null default 0 check (stock >= 0),
  image_url text,
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index products_active_idx on public.products (active, category, sort_order);
alter table public.products enable row level security;
create policy "produtos ativos" on public.products for select using (active or public.is_admin());
create policy "admin produtos" on public.products for all using (public.is_admin()) with check (public.is_admin());

-- Profissional aprovado e ativo compra com preço Pro.
create or replace function public.is_pro_buyer(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.professionals where profile_id = p_user and status = 'aprovado' and active)
$$;
grant execute on function public.is_pro_buyer(uuid) to authenticated;

-- Preço Pro efetivo de um produto.
create or replace function public.pro_price_of(p public.products)
returns numeric language sql stable set search_path = public as $$
  select coalesce(p.pro_price, round(p.price * (100 - (select pro_discount_pct from public.store_settings where id = 1)) / 100.0, 2))
$$;

-- ---------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number int generated always as identity,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'novo'
    check (status in ('novo', 'pago', 'separando', 'pronto', 'enviado', 'entregue', 'cancelado')),
  pro_price boolean not null default false,
  subtotal numeric(10, 2) not null,
  discount numeric(10, 2) not null default 0,
  delivery_fee numeric(10, 2) not null default 0,
  total numeric(10, 2) not null,
  coupon_id uuid references public.coupons (id) on delete set null,
  delivery text not null default 'retirada' check (delivery in ('retirada', 'entrega')),
  address text,
  payment_method text not null default 'retirada' check (payment_method in ('retirada', 'pix', 'cartao')),
  payment_status text not null default 'pendente' check (payment_status in ('pendente', 'aprovado', 'recusado', 'estornado')),
  payment_ref text,                    -- id do pagamento no Mercado Pago
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_user_idx on public.orders (user_id, created_at desc);
create index orders_status_idx on public.orders (status, created_at desc);
alter table public.orders enable row level security;
create policy "meus pedidos" on public.orders for select using (user_id = auth.uid() or public.is_admin());
create policy "admin pedidos" on public.orders for all using (public.is_admin()) with check (public.is_admin());

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  name text not null,
  unit_price numeric(10, 2) not null,
  qty int not null check (qty > 0)
);
create index order_items_order_idx on public.order_items (order_id);
alter table public.order_items enable row level security;
create policy "itens dos meus pedidos" on public.order_items for select using (
  public.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid())
);
create policy "admin itens" on public.order_items for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------
-- Fechar pedido: preços, estoque e cupom são conferidos no banco.
-- p_items: [{"product_id": "...", "qty": 2}, ...]
-- ---------------------------------------------------------------
create or replace function public.place_order(p_items jsonb, p_coupon text default null, p_delivery text default 'retirada',
  p_address text default null, p_payment text default 'retirada', p_notes text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.store_settings;
  v_pro boolean;
  v_item jsonb;
  v_prod public.products;
  v_qty int;
  v_unit numeric;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_fee numeric := 0;
  v_coupon public.coupons;
  v_order public.orders;
begin
  if v_uid is null then raise exception 'Entre na sua conta para comprar'; end if;
  select * into v_cfg from public.store_settings where id = 1;
  if not v_cfg.open then raise exception 'A loja está fechada no momento'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'Seu carrinho está vazio'; end if;
  if p_delivery not in ('retirada', 'entrega') then raise exception 'Forma de entrega inválida'; end if;
  if p_delivery = 'entrega' then
    if not v_cfg.delivery_enabled then raise exception 'Entrega indisponível; escolha retirada'; end if;
    if coalesce(length(trim(p_address)), 0) < 8 then raise exception 'Informe o endereço de entrega'; end if;
    v_fee := v_cfg.delivery_fee;
  end if;
  if p_payment <> 'retirada' and not v_cfg.online_payment then raise exception 'Pagamento online ainda não disponível'; end if;
  v_pro := public.is_pro_buyer(v_uid);

  insert into public.orders (user_id, pro_price, subtotal, total, delivery, address, payment_method, notes)
  values (v_uid, v_pro, 0, 0, p_delivery, nullif(trim(p_address), ''), p_payment, nullif(trim(p_notes), ''))
  returning * into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty < 1 or v_qty > 50 then raise exception 'Quantidade inválida'; end if;
    select * into v_prod from public.products where id = (v_item->>'product_id')::uuid and active for update;
    if not found then raise exception 'Um produto do carrinho não está mais disponível'; end if;
    if v_prod.stock < v_qty then raise exception 'Só temos % unidade(s) de %', v_prod.stock, v_prod.name; end if;
    v_unit := case when v_pro then public.pro_price_of(v_prod) else v_prod.price end;
    update public.products set stock = stock - v_qty where id = v_prod.id;
    insert into public.order_items (order_id, product_id, name, unit_price, qty) values (v_order.id, v_prod.id, v_prod.name, v_unit, v_qty);
    v_subtotal := v_subtotal + v_unit * v_qty;
  end loop;

  if coalesce(trim(p_coupon), '') <> '' then
    select * into v_coupon from public.coupons
     where code = upper(trim(p_coupon)) and user_id = v_uid and used_at is null and expires_at > now()
     for update;
    if not found then raise exception 'Cupom inválido, vencido ou já usado'; end if;
    v_discount := least(v_coupon.value, v_subtotal);
    update public.coupons set used_at = now() where id = v_coupon.id;
  end if;

  update public.orders
     set subtotal = v_subtotal, discount = v_discount, delivery_fee = v_fee,
         total = v_subtotal - v_discount + v_fee, coupon_id = v_coupon.id
   where id = v_order.id
  returning * into v_order;

  perform public.notify_user(v_uid, case when v_pro then 'pro' else 'cliente' end, 'pedido',
    format('Pedido #%s recebido', v_order.number),
    case when p_delivery = 'retirada' then format('Avisaremos quando estiver pronto para retirar. Total %s.', to_char(v_order.total, 'FML999G990D00'))
         else format('Avisaremos quando sair para entrega. Total %s.', to_char(v_order.total, 'FML999G990D00')) end,
    '/orders');
  return json_build_object('id', v_order.id, 'number', v_order.number, 'total', v_order.total);
end $$;
revoke execute on function public.place_order(jsonb, text, text, text, text, text) from public, anon;
grant execute on function public.place_order(jsonb, text, text, text, text, text) to authenticated;

-- Cliente cancela o próprio pedido enquanto ainda não foi separado.
create or replace function public.cancel_my_order(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.orders set status = 'cancelado'
   where id = p_order and user_id = auth.uid() and status = 'novo' and payment_status = 'pendente';
  if not found then raise exception 'Este pedido não pode mais ser cancelado pelo app'; end if;
end $$;
revoke execute on function public.cancel_my_order(uuid) from public, anon;
grant execute on function public.cancel_my_order(uuid) to authenticated;

-- Mudança de status: devolve estoque/cupom ao cancelar e avisa o cliente.
create or replace function public.on_order_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_title text;
  v_body text;
begin
  new.updated_at := now();
  if new.status = old.status then return new; end if;
  if new.status = 'cancelado' then
    update public.products p set stock = p.stock + i.qty
      from public.order_items i where i.order_id = new.id and i.product_id = p.id;
    if new.coupon_id is not null then
      update public.coupons set used_at = null where id = new.coupon_id and expires_at > now();
    end if;
  end if;
  v_title := format('Pedido #%s', new.number);
  v_body := case new.status
    when 'pago' then 'Pagamento confirmado. Já estamos separando.'
    when 'separando' then 'Estamos separando seus produtos.'
    when 'pronto' then 'Seu pedido está pronto para retirada.'
    when 'enviado' then 'Seu pedido saiu para entrega.'
    when 'entregue' then 'Pedido entregue. Obrigado pela compra!'
    when 'cancelado' then 'Pedido cancelado. Se usou cupom, ele voltou para você.'
    else null end;
  if v_body is not null then
    perform public.notify_user(new.user_id, case when new.pro_price then 'pro' else 'cliente' end, 'pedido', v_title, v_body, '/orders');
  end if;
  return new;
end $$;
revoke execute on function public.on_order_status() from public, anon, authenticated;
create trigger orders_status before update on public.orders
  for each row execute function public.on_order_status();

-- Pontos por compra entregue (regra ajustável no painel: pontos por pedido).
insert into public.points_rules (key, label, points) values ('compra_loja', 'Compra na loja entregue', 30)
on conflict (key) do nothing;

create or replace function public.on_order_points()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'entregue' and old.status is distinct from 'entregue' then
    perform public.award_points(new.user_id, 'compra_loja', new.id, format('Compra #%s na loja', new.number));
  end if;
  return new;
end $$;
revoke execute on function public.on_order_points() from public, anon, authenticated;
create trigger orders_points after update of status on public.orders
  for each row execute function public.on_order_points();

grant select on public.store_settings, public.products to anon, authenticated;
grant select on public.orders, public.order_items to authenticated;
grant insert, update, delete on public.store_settings, public.products, public.orders, public.order_items to authenticated;


-- ======== 0015_loja_vitrine.sql ========
-- Vitrine da loja: quantos produtos por linha (o admin escolhe 1 ou 2) e destaque de produto.
alter table public.store_settings
  add column if not exists grid_columns int not null default 2 check (grid_columns in (1, 2)),
  add column if not exists banner_title text not null default 'Produtos profissionais para sua beleza',
  add column if not exists banner_subtitle text not null default 'Use seus cupons de pontos. Profissional aprovado compra com desconto.',
  add column if not exists banner_image_url text;

alter table public.products
  add column if not exists featured boolean not null default false;


-- ======== 0016_mercado_pago.sql ========
-- Pagamento online pelo Mercado Pago (Checkout Pro: Pix, cartão e boleto na mesma tela).
-- O pedido é criado como antes (place_order) com p_payment = 'mercadopago'; a Edge Function
-- "mp-pagar" cria o link de pagamento e a "mp-webhook" confirma quando o Mercado Pago aprova.
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('retirada', 'pix', 'cartao', 'mercadopago'));

alter table public.orders
  add column if not exists payment_url text,          -- link do checkout (reaproveitado no botão "Pagar")
  add column if not exists paid_at timestamptz;

-- Chamada só pela Edge Function mp-webhook (service role), depois de consultar o pagamento
-- direto na API do Mercado Pago. Aprovado: marca pago e avisa; recusado/estornado: só registra.
create or replace function public.mp_payment_update(p_order uuid, p_status text, p_payment_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.orders;
begin
  select * into v from public.orders where id = p_order for update;
  if not found then return; end if;
  if p_status = 'approved' then
    update public.orders
       set payment_status = 'aprovado', payment_ref = p_payment_id, paid_at = coalesce(paid_at, now()),
           status = case when status = 'novo' then 'pago' else status end
     where id = p_order;
  elsif p_status in ('rejected', 'cancelled') and v.payment_status = 'pendente' then
    update public.orders set payment_status = 'recusado', payment_ref = p_payment_id where id = p_order;
  elsif p_status in ('refunded', 'charged_back') then
    update public.orders set payment_status = 'estornado', payment_ref = p_payment_id where id = p_order;
  end if;
end $$;
revoke execute on function public.mp_payment_update(uuid, text, text) from public, anon, authenticated;

-- Quem teve o cartão recusado pode tentar de novo: o pedido volta a "pendente".
create or replace function public.retry_my_payment(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.orders set payment_status = 'pendente'
   where id = p_order and user_id = auth.uid() and payment_status = 'recusado' and status = 'novo';
end $$;
revoke execute on function public.retry_my_payment(uuid) from public, anon;
grant execute on function public.retry_my_payment(uuid) to authenticated;


-- ======== 0017_correcoes_seguranca.sql ========
-- Correções de segurança da revisão de 11/12/2026 (docs/PRD.md, seção "Estado atual").
-- Fecha as falhas críticas e altas que dependem do banco:
--   1. cliente alterava qualquer campo do próprio agendamento (e gerava pontos marcando "concluído");
--   2. matrícula podia nascer "concluída", com código de certificado escolhido pelo próprio aluno;
--   3. avaliação de qualquer profissional sem atendimento;
--   4. pontos por encaixes fictícios do profissional e por indicação forjada;
--   5. apostilas (bucket "materiais") abertas para quem tivesse o link.
-- De quebra: o preço e a duração do agendamento passam a ser calculados no servidor, e o banco
-- recusa um agendamento do app que se sobreponha a outro do mesmo profissional.
--
-- Os apps continuam enviando os mesmos dados. Única mudança de código: as apostilas agora abrem
-- por link temporário (apps/mobile/src/lib/materials.ts e o painel).
-- Admin (is_admin) e tarefas internas sem login (auth.uid() nulo) não são afetados.

-- ---------------------------------------------------------------------------------------------
-- 1. Agendamentos
-- ---------------------------------------------------------------------------------------------

-- 1a. Criação pelo cliente: o servidor define cliente, origem, status, preço e duração,
--     e recusa sobreposição com outro agendamento confirmado do mesmo profissional.
--     Encaixes lançados pelo próprio profissional seguem como antes (preço e duração livres).
create or replace function public.guard_booking_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_price numeric;
  v_dur int;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.source = 'encaixe' and new.professional_id = public.my_professional_id() then
    return new;
  end if;

  if not exists (
    select 1 from public.professionals p
     where p.id = new.professional_id and p.active and p.status = 'aprovado'
  ) then
    raise exception 'Profissional indisponível';
  end if;

  select coalesce(ps.price, s.price_from), coalesce(ps.duration_min, s.duration_min)
    into v_price, v_dur
    from public.services s
    left join public.professional_services ps
      on ps.service_id = s.id and ps.professional_id = new.professional_id
   where s.id = new.service_id and s.active;
  if v_dur is null then
    raise exception 'Serviço indisponível';
  end if;

  if new.starts_at <= now() then
    raise exception 'Escolha um horário futuro';
  end if;

  new.user_id          := auth.uid();
  new.source           := 'app';
  new.status           := 'confirmado';
  new.price            := v_price;
  new.duration_min     := v_dur;
  new.client_name      := null;
  new.client_phone     := null;
  new.reminder_sent_at := null;
  new.created_at       := now();

  -- Trava curta por profissional: dois clientes não pegam o mesmo intervalo ao mesmo tempo.
  perform pg_advisory_xact_lock(hashtext('booking:' || new.professional_id::text));
  if exists (
    select 1
      from public.bookings b
      left join public.services s on s.id = b.service_id
     where b.professional_id = new.professional_id
       and b.status = 'confirmado'
       and tstzrange(b.starts_at, b.starts_at + make_interval(mins => coalesce(b.duration_min, s.duration_min, 0)))
           && tstzrange(new.starts_at, new.starts_at + make_interval(mins => v_dur))
  ) then
    -- Mesmo código do índice bookings_no_double_booking: o app já mostra a mensagem certa.
    raise exception 'Este horário acabou de ser reservado. Escolha outro.' using errcode = '23505';
  end if;

  return new;
end $$;

drop trigger if exists bookings_guard_insert on public.bookings;
-- Roda depois de bookings_fill_price (ordem alfabética) e sobrescreve o preço.
create trigger bookings_guard_insert
  before insert on public.bookings
  for each row execute function public.guard_booking_insert();

-- 1b. Alteração: o cliente só cancela um agendamento confirmado; o profissional não troca
--     cliente, profissional nem origem, não muda o preço de agendamentos do app e não conclui
--     atendimento de um dia que ainda não chegou.
create or replace function public.guard_booking_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro uuid;
begin
  if auth.uid() is null or public.is_admin() or pg_trigger_depth() > 1 then
    return new;
  end if;

  v_pro := public.my_professional_id();
  if v_pro is not null and old.professional_id = v_pro then
    if new.user_id is distinct from old.user_id
       or new.professional_id is distinct from old.professional_id
       or new.source is distinct from old.source
       or new.created_at is distinct from old.created_at
       or (old.source = 'app' and (new.price is distinct from old.price
                                   or new.service_id is distinct from old.service_id)) then
      raise exception 'Este campo do agendamento não pode ser alterado';
    end if;
    if new.status = 'concluido' and old.status is distinct from 'concluido'
       and (new.starts_at at time zone 'America/Sao_Paulo')::date
           > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'Só dá para concluir no dia do atendimento ou depois';
    end if;
    return new;
  end if;

  -- Cliente: somente confirmado -> cancelado, sem tocar em nenhum outro campo.
  if (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status')
     or not (old.status = 'confirmado' and new.status = 'cancelado') then
    raise exception 'Você só pode cancelar um agendamento confirmado';
  end if;
  return new;
end $$;

drop trigger if exists bookings_guard_update on public.bookings;
create trigger bookings_guard_update
  before update on public.bookings
  for each row execute function public.guard_booking_update();

-- 1c. Pontos: só para atendimentos marcados pelo app por um cliente com conta que não seja o
--     próprio profissional. Encaixes deixam de render pontos.
create or replace function public.on_booking_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro record;
  v_service text;
  v_ref uuid;
  v_first boolean;
begin
  if new.status = 'concluido' and old.status is distinct from 'concluido' then
    select name, profile_id into v_pro from public.professionals where id = new.professional_id;
    if new.source is distinct from 'app' or new.user_id is null or new.user_id = v_pro.profile_id then
      return new;
    end if;
    select name into v_service from public.services where id = new.service_id;
    perform public.award_points(new.user_id, 'atendimento_cliente', new.id, format('%s com %s', v_service, v_pro.name));
    perform public.award_points(v_pro.profile_id, 'atendimento_pro', new.id, format('Atendimento de %s', v_service));
    select referred_by into v_ref from public.profiles where id = new.user_id;
    select not exists (
      select 1 from public.bookings b where b.user_id = new.user_id and b.status = 'concluido' and b.id <> new.id
    ) into v_first;
    if v_ref is not null and v_first then
      perform public.award_points(v_ref, 'indicacao', new.user_id, 'Seu convite virou atendimento');
    end if;
  end if;
  return new;
end $$;

-- 1d. Indicação: o código e o "indicado por" deixam de ser editáveis pelo próprio usuário
--     (antes dava para apontar uma segunda conta como padrinho e colher os pontos).
create or replace function public.protect_profile_role()
returns trigger language plpgsql set search_path = public as $$
begin
  if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Somente administradores podem alterar o papel do usuário';
    end if;
    if new.referral_code is distinct from old.referral_code or new.referred_by is distinct from old.referred_by then
      raise exception 'O código de indicação não pode ser alterado';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Matrículas: sempre nascem "inscrito" (ou "lista de espera" se a turma lotou), sem
--    certificado. Só o admin conclui, e aí o gatilho enrollments_completed gera o código.
-- ---------------------------------------------------------------------------------------------
create or replace function public.guard_enrollment_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_seats int;
  v_taken int;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  select seats into v_seats from public.courses where id = new.course_id and published;
  if not found then
    raise exception 'Curso indisponível';
  end if;

  perform pg_advisory_xact_lock(hashtext('enroll:' || new.course_id::text));
  select count(*) into v_taken
    from public.enrollments
   where course_id = new.course_id and status in ('inscrito', 'concluído');

  new.user_id          := auth.uid();
  new.status           := case when v_taken >= v_seats then 'lista de espera'::enrollment_status
                               else 'inscrito'::enrollment_status end;
  new.certificate_code := null;
  new.completed_at     := null;
  new.created_at       := now();
  return new;
end $$;

drop trigger if exists enrollments_guard_insert on public.enrollments;
create trigger enrollments_guard_insert
  before insert on public.enrollments
  for each row execute function public.guard_enrollment_insert();

-- ---------------------------------------------------------------------------------------------
-- 3. Avaliações: só de quem teve atendimento concluído com aquele profissional
--    (uma por agendamento, pelo índice único que já existe em reviews.booking_id).
-- ---------------------------------------------------------------------------------------------
drop policy if exists "minha avaliação" on public.reviews;
create policy "minha avaliação" on public.reviews
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
        from public.bookings b
       where b.id = reviews.booking_id
         and b.user_id = (select auth.uid())
         and b.professional_id = reviews.professional_id
         and b.status = 'concluido'
    )
  );

-- ---------------------------------------------------------------------------------------------
-- 4. Apostilas: bucket privado. Lê quem é admin ou está inscrito (ou formado) no curso que usa
--    o arquivo. Os apps passam a abrir por link temporário (createSignedUrl).
-- ---------------------------------------------------------------------------------------------
update storage.buckets set public = false where id = 'materiais';

drop policy if exists "materiais_aluno_le" on storage.objects;
create policy "materiais_aluno_le" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'materiais'
    and (
      public.is_admin()
      or exists (
        select 1
          from public.course_materials m
          join public.enrollments e on e.course_id = m.course_id
         where e.user_id = (select auth.uid())
           and e.status in ('inscrito', 'concluído')
           and m.url like ('%/materiais/' || objects.name)
      )
    )
  );


-- ======== 0018_revoga_gatilhos_guard.sql ========
-- Tesourinha Beauty · as funções de gatilho da 0017 não devem aparecer como RPC na API.
-- Gatilhos continuam funcionando: o Postgres só confere EXECUTE ao criar o gatilho, não ao disparar.
revoke execute on function public.guard_booking_insert() from public, anon, authenticated;
revoke execute on function public.guard_booking_update() from public, anon, authenticated;
revoke execute on function public.guard_enrollment_insert() from public, anon, authenticated;


-- ======== 0019_comissao.sql ========
-- Fase 1 · Comissão (docs/PRD.md, "Modelo de negócio").
-- Regras de comissão editáveis pelo admin, campanhas com prazo (inclusive de 0%), histórico de
-- auditoria e percentual gravado no agendamento no momento da reserva.
--
-- Qual regra vale (decidido no servidor, nunca no app):
--   1. Campanha em vigor vence qualquer regra fixa. Entre duas campanhas, vale a mais específica;
--      se forem do mesmo nível, a de menor taxa.
--   2. Sem campanha, vale a regra fixa mais específica: parceiro > categoria > vertical > global.
--      Entre regras do mesmo nível, a que começou por último. Assim o admin agenda um aumento
--      com aviso prévio criando a nova regra com data de início.
-- A data que conta é a da reserva, não a do atendimento. Mudanças nas regras não alteram
-- agendamentos já feitos.
-- Só agendamentos feitos pelo app (source = 'app') têm comissão; encaixes são pagos por fora.

-- ---------------------------------------------------------------------------------------------
-- 1. Vertical de cada categoria (Beleza, Pet Show, Privé)
-- ---------------------------------------------------------------------------------------------
alter table public.categories
  add column if not exists vertical text not null default 'beleza'
  check (vertical in ('beleza', 'pet', 'prive'));

-- ---------------------------------------------------------------------------------------------
-- 2. Regras e campanhas
-- ---------------------------------------------------------------------------------------------
create table public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 80),
  kind text not null default 'regra' check (kind in ('regra', 'campanha')),
  scope text not null check (scope in ('global', 'vertical', 'categoria', 'parceiro')),
  vertical text check (vertical in ('beleza', 'pet', 'prive')),
  category_id text references public.categories (id) on delete cascade,
  professional_id uuid references public.professionals (id) on delete cascade,
  percent numeric(5, 2) not null check (percent between 0 and 100),
  max_amount numeric(10, 2) check (max_amount >= 0),     -- teto em reais por atendimento (opcional)
  starts_at timestamptz,                                  -- vazio = já vale
  ends_at timestamptz,                                    -- vazio = sem fim
  active boolean not null default true,
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint commission_rules_alvo check (
       (scope = 'global'    and vertical is null     and category_id is null     and professional_id is null)
    or (scope = 'vertical'  and vertical is not null and category_id is null     and professional_id is null)
    or (scope = 'categoria' and vertical is null     and category_id is not null and professional_id is null)
    or (scope = 'parceiro'  and vertical is null     and category_id is null     and professional_id is not null)),
  constraint commission_rules_periodo check (starts_at is null or ends_at is null or ends_at > starts_at),
  constraint commission_rules_campanha check (kind = 'regra' or (starts_at is not null and ends_at is not null))
);
create index commission_rules_professional_idx on public.commission_rules (professional_id);
create index commission_rules_category_idx on public.commission_rules (category_id);

alter table public.commission_rules enable row level security;
create policy "admin gerencia comissões" on public.commission_rules
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.commission_rules from anon;

-- Quem criou e quando mudou: sempre do servidor.
create or replace function public.touch_commission_rule()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.touch_commission_rule() from public, anon, authenticated;
create trigger commission_rules_touch
  before insert or update on public.commission_rules
  for each row execute function public.touch_commission_rule();

-- Regra padrão inicial: 0% até o admin definir o percentual no painel.
insert into public.commission_rules (name, kind, scope, percent, notes)
values ('Padrão da plataforma', 'regra', 'global', 0, 'Defina aqui o percentual padrão cobrado sobre os serviços pagos pelo app.');

-- ---------------------------------------------------------------------------------------------
-- 3. Histórico de auditoria (quem mudou, de quanto para quanto e quando)
-- ---------------------------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id text,
  action text not null check (action in ('criou', 'alterou', 'apagou')),
  before jsonb,
  after jsonb,
  actor uuid,
  actor_name text,
  at timestamptz not null default now()
);
create index audit_log_table_idx on public.audit_log (table_name, at desc);

alter table public.audit_log enable row level security;
create policy "admin lê a auditoria" on public.audit_log
  for select to authenticated using (public.is_admin());
-- Ninguém grava, altera ou apaga pela API: só o gatilho abaixo escreve aqui.
revoke all on public.audit_log from anon;
revoke insert, update, delete, truncate on public.audit_log from authenticated;

create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_name text;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return null;  -- nada mudou de fato
  end if;
  select full_name into v_name from public.profiles where id = v_actor;
  insert into public.audit_log (table_name, row_id, action, before, after, actor, actor_name)
  values (
    tg_table_name,
    coalesce(v_new, v_old) ->> 'id',
    case tg_op when 'INSERT' then 'criou' when 'UPDATE' then 'alterou' else 'apagou' end,
    v_old,
    v_new,
    v_actor,
    coalesce(v_name, case when v_actor is null then 'Sistema' else 'Usuário' end));
  return null;
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;
create trigger commission_rules_audit
  after insert or update or delete on public.commission_rules
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------------------------
-- 4. Qual regra vale para um profissional e um serviço numa data
-- ---------------------------------------------------------------------------------------------
create or replace function public.commission_rule_for(p_professional uuid, p_service uuid, p_at timestamptz default now())
returns table (rule_id uuid, rule_name text, percent numeric, max_amount numeric)
language sql stable security definer set search_path = public as $$
  with alvo as (
    select s.category_id, c.vertical
      from public.services s
      join public.categories c on c.id = s.category_id
     where s.id = p_service
  )
  select r.id, r.name, r.percent, r.max_amount
    from public.commission_rules r, alvo a
   where r.active
     and (r.starts_at is null or r.starts_at <= p_at)
     and (r.ends_at is null or r.ends_at > p_at)
     and (   r.scope = 'global'
          or (r.scope = 'vertical'  and r.vertical = a.vertical)
          or (r.scope = 'categoria' and r.category_id = a.category_id)
          or (r.scope = 'parceiro'  and r.professional_id = p_professional))
   order by (r.kind = 'campanha') desc,
            case r.scope when 'parceiro' then 4 when 'categoria' then 3 when 'vertical' then 2 else 1 end desc,
            case when r.kind = 'campanha' then r.percent end asc,
            r.starts_at desc nulls last,
            r.created_at desc
   limit 1;
$$;
revoke execute on function public.commission_rule_for(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Simulador do painel: "quanto valeria a comissão deste profissional neste serviço nesta data?"
create or replace function public.commission_preview(p_professional uuid, p_service uuid, p_at timestamptz default now())
returns table (rule_id uuid, rule_name text, percent numeric, max_amount numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  return query select * from public.commission_rule_for(p_professional, p_service, p_at);
end $$;
revoke execute on function public.commission_preview(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.commission_preview(uuid, uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Comissão gravada no agendamento
-- ---------------------------------------------------------------------------------------------
-- Sem chave estrangeira na regra: o agendamento guarda id e nome mesmo se a regra for apagada.
alter table public.bookings
  add column commission_rule_id uuid,
  add column commission_rule_name text,
  add column commission_percent numeric(5, 2),
  add column commission_cap numeric(10, 2),
  add column commission_amount numeric(10, 2) generated always as (
    round(case
            when commission_cap is null then coalesce(price, 0) * commission_percent / 100
            else least(coalesce(price, 0) * commission_percent / 100, commission_cap)
          end, 2)) stored;

-- Roda depois de bookings_fill_price e bookings_guard_insert (ordem alfabética), quando
-- origem e preço já foram decididos pelo servidor.
create or replace function public.set_booking_commission()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  new.commission_rule_id   := null;
  new.commission_rule_name := null;
  new.commission_percent   := null;
  new.commission_cap       := null;
  if new.source is distinct from 'app' then
    return new;
  end if;
  select * into r from public.commission_rule_for(new.professional_id, new.service_id, now());
  if found then
    new.commission_rule_id   := r.rule_id;
    new.commission_rule_name := r.rule_name;
    new.commission_percent   := r.percent;
    new.commission_cap       := r.max_amount;
  else
    new.commission_rule_name := 'Sem regra cadastrada';
    new.commission_percent   := 0;
  end if;
  return new;
end $$;
revoke execute on function public.set_booking_commission() from public, anon, authenticated;
create trigger bookings_set_commission
  before insert on public.bookings
  for each row execute function public.set_booking_commission();

-- Depois da reserva, ninguém muda a comissão pela API (nem o admin): só tarefas internas.
create or replace function public.guard_booking_commission()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if (new.commission_rule_id, new.commission_rule_name, new.commission_percent, new.commission_cap)
     is distinct from (old.commission_rule_id, old.commission_rule_name, old.commission_percent, old.commission_cap) then
    raise exception 'A comissão fica gravada na reserva e não pode ser alterada';
  end if;
  return new;
end $$;
revoke execute on function public.guard_booking_commission() from public, anon, authenticated;
create trigger bookings_guard_commission
  before update on public.bookings
  for each row execute function public.guard_booking_commission();

-- ---------------------------------------------------------------------------------------------
-- 6. Ajuste na trava de alteração da 0017
-- ---------------------------------------------------------------------------------------------
-- A trava compara a linha inteira para garantir que o cliente só mude o status. Colunas
-- calculadas (commission_amount) chegam vazias no gatilho e fariam todo cancelamento falhar.
create or replace function public.guard_booking_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro uuid;
begin
  if auth.uid() is null or public.is_admin() or pg_trigger_depth() > 1 then
    return new;
  end if;

  v_pro := public.my_professional_id();
  if v_pro is not null and old.professional_id = v_pro then
    if new.user_id is distinct from old.user_id
       or new.professional_id is distinct from old.professional_id
       or new.source is distinct from old.source
       or new.created_at is distinct from old.created_at
       or (old.source = 'app' and (new.price is distinct from old.price
                                   or new.service_id is distinct from old.service_id)) then
      raise exception 'Este campo do agendamento não pode ser alterado';
    end if;
    if new.status = 'concluido' and old.status is distinct from 'concluido'
       and (new.starts_at at time zone 'America/Sao_Paulo')::date
           > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'Só dá para concluir no dia do atendimento ou depois';
    end if;
    return new;
  end if;

  -- Cliente: somente confirmado -> cancelado, sem tocar em nenhum outro campo.
  -- commission_amount é calculada pelo banco e ainda vem vazia aqui; fica fora da comparação.
  if (to_jsonb(new) - 'status' - 'commission_amount') is distinct from (to_jsonb(old) - 'status' - 'commission_amount')
     or not (old.status = 'confirmado' and new.status = 'cancelado') then
    raise exception 'Você só pode cancelar um agendamento confirmado';
  end if;
  return new;
end $$;


-- ======== 0020_pagamento_servicos.sql ========
-- Fase 1 · Pagamento dos serviços pelo app, com divisão automática no Mercado Pago (docs/PRD.md,
-- "Modelo de negócio").
--
-- Como funciona:
--   * O admin cadastra no painel (tela Pagamentos) as credenciais do Mercado Pago da plataforma:
--     Access Token (loja), Client ID e Client Secret (conexão dos parceiros). Elas ficam
--     criptografadas no Vault do Supabase. Ninguém lê de volta pela API, nem o admin: o painel só
--     mostra o começo e o fim do token. Só as Edge Functions (service role) leem.
--   * Cada profissional conecta a própria conta do Mercado Pago no app Pro (OAuth). O pagamento do
--     cliente é criado em nome do profissional, com a comissão da reserva como "marketplace_fee":
--     o Mercado Pago entrega a parte do profissional a ele e a comissão à Tesourinha.
--   * O agendamento guarda a forma e a situação do pagamento. Só o Mercado Pago (pela Edge
--     Function mp-webhook, depois de conferir o pagamento na API) muda a situação.

-- ---------------------------------------------------------------------------------------------
-- 1. Cofre: segredos criptografados no Vault, lidos e gravados só por funções do servidor
-- ---------------------------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;

create or replace function private.secret_get(p_name text)
returns text language plpgsql stable set search_path = public as $$
declare
  v text;
begin
  select decrypted_secret into v from vault.decrypted_secrets where name = p_name limit 1;
  return nullif(v, '');
end $$;

-- Valor vazio apaga o conteúdo do segredo (o registro fica, vazio).
create or replace function private.secret_put(p_name text, p_value text)
returns void language plpgsql set search_path = public as $$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = p_name limit 1;
  if v_id is null then
    if coalesce(p_value, '') = '' then
      return;
    end if;
    perform vault.create_secret(p_value, p_name, 'Tesourinha · Mercado Pago');
  else
    perform vault.update_secret(v_id, coalesce(p_value, ''));
  end if;
end $$;
revoke all on function private.secret_get(text) from public;
revoke all on function private.secret_put(text, text) from public;

-- ---------------------------------------------------------------------------------------------
-- 2. Configuração de pagamentos (uma linha). Sem segredos: só dicas para conferência.
-- ---------------------------------------------------------------------------------------------
create table public.payment_settings (
  id smallint primary key default 1 check (id = 1),
  allow_pay_local boolean not null default true,   -- cliente pode escolher pagar no local
  mp_client_id text,                               -- número público do aplicativo no Mercado Pago
  mp_token_hint text,                              -- ex.: APP_USR-…1a2b
  mp_token_live boolean,                           -- true = produção, false = teste
  mp_token_set_at timestamptz,
  mp_client_secret_set_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.payment_settings (id) values (1);

alter table public.payment_settings enable row level security;
create policy "admin lê a configuração de pagamentos" on public.payment_settings
  for select to authenticated using (public.is_admin());
revoke all on public.payment_settings from anon;
revoke insert, update, delete, truncate on public.payment_settings from authenticated;

create trigger payment_settings_audit
  after update on public.payment_settings
  for each row execute function public.audit_row();

-- Painel: grava as credenciais. null = mantém; texto vazio = remove; outro valor = substitui.
create or replace function public.admin_save_payment_settings(
  p_allow_pay_local boolean default null,
  p_client_id text default null,
  p_access_token text default null,
  p_client_secret text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_token text := trim(p_access_token);
  v_id text := trim(p_client_id);
  v_secret text := trim(p_client_secret);
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  if v_token <> '' and v_token !~ '^(APP_USR|TEST)-[A-Za-z0-9-]{20,250}$' then
    raise exception 'Access Token inválido: ele começa com APP_USR- (produção) ou TEST- (teste).';
  end if;
  if v_id <> '' and v_id !~ '^[0-9]{4,30}$' then
    raise exception 'Client ID inválido: ele tem só números.';
  end if;
  if v_secret <> '' and v_secret !~ '^[A-Za-z0-9_-]{16,128}$' then
    raise exception 'Client Secret inválido: confira se copiou o valor inteiro.';
  end if;

  if v_token is not null then
    perform private.secret_put('mp_access_token', v_token);
    update public.payment_settings
       set mp_token_hint   = case when v_token = '' then null else split_part(v_token, '-', 1) || '-…' || right(v_token, 4) end,
           mp_token_live   = case when v_token = '' then null else v_token like 'APP_USR-%' end,
           mp_token_set_at = case when v_token = '' then null else now() end
     where id = 1;
  end if;
  if v_secret is not null then
    perform private.secret_put('mp_client_secret', v_secret);
    update public.payment_settings
       set mp_client_secret_set_at = case when v_secret = '' then null else now() end
     where id = 1;
  end if;
  if v_id is not null then
    update public.payment_settings set mp_client_id = nullif(v_id, '') where id = 1;
  end if;
  if p_allow_pay_local is not null then
    update public.payment_settings set allow_pay_local = p_allow_pay_local where id = 1;
  end if;
  update public.payment_settings set updated_at = now() where id = 1;
end $$;
revoke execute on function public.admin_save_payment_settings(boolean, text, text, text) from public, anon;
grant execute on function public.admin_save_payment_settings(boolean, text, text, text) to authenticated;

-- Edge Functions: credenciais da plataforma (só service role).
create or replace function public.mp_platform_credentials()
returns table (access_token text, client_id text, client_secret text)
language sql stable security definer set search_path = public as $$
  select private.secret_get('mp_access_token'),
         (select mp_client_id from public.payment_settings where id = 1),
         private.secret_get('mp_client_secret');
$$;
revoke execute on function public.mp_platform_credentials() from public, anon, authenticated;
grant execute on function public.mp_platform_credentials() to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Conta do Mercado Pago de cada profissional (tokens no Vault)
-- ---------------------------------------------------------------------------------------------
create table public.mp_accounts (
  professional_id uuid primary key references public.professionals (id) on delete cascade,
  mp_user_id text not null,
  nickname text,
  live boolean not null default true,
  expires_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.mp_accounts enable row level security;
create policy "profissional vê a própria conta; admin vê todas" on public.mp_accounts
  for select to authenticated using (professional_id = public.my_professional_id() or public.is_admin());
revoke all on public.mp_accounts from anon;
revoke insert, update, delete, truncate on public.mp_accounts from authenticated;

create or replace function public.mp_account_forget()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform private.secret_put('mp_pro_access:' || old.professional_id, '');
  perform private.secret_put('mp_pro_refresh:' || old.professional_id, '');
  return old;
end $$;
revoke execute on function public.mp_account_forget() from public, anon, authenticated;
create trigger mp_accounts_forget
  after delete on public.mp_accounts
  for each row execute function public.mp_account_forget();

-- Pedidos de conexão em andamento (o "state" do OAuth), válidos por 20 minutos.
create table private.mp_oauth_states (
  state text primary key,
  professional_id uuid not null references public.professionals (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.mp_oauth_state_new(p_professional uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from private.mp_oauth_states where created_at < now() - interval '1 hour';
  insert into private.mp_oauth_states (state, professional_id) values (v, p_professional);
  return v;
end $$;

create or replace function public.mp_oauth_state_take(p_state text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v uuid;
begin
  delete from private.mp_oauth_states
   where state = p_state and created_at > now() - interval '20 minutes'
  returning professional_id into v;
  return v;
end $$;

create or replace function public.mp_account_save(
  p_professional uuid, p_mp_user_id text, p_nickname text, p_live boolean,
  p_access_token text, p_refresh_token text, p_expires_in int)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.mp_accounts as a (professional_id, mp_user_id, nickname, live, expires_at)
  values (p_professional, p_mp_user_id, p_nickname, coalesce(p_live, true),
          case when p_expires_in > 0 then now() + make_interval(secs => p_expires_in) end)
  on conflict (professional_id) do update
     set mp_user_id = excluded.mp_user_id,
         nickname   = coalesce(excluded.nickname, a.nickname),
         live       = excluded.live,
         expires_at = excluded.expires_at,
         updated_at = now();
  perform private.secret_put('mp_pro_access:' || p_professional, p_access_token);
  if p_refresh_token is not null then
    perform private.secret_put('mp_pro_refresh:' || p_professional, p_refresh_token);
  end if;
end $$;

create or replace function public.mp_pro_credentials(p_professional uuid)
returns table (access_token text, refresh_token text, expires_at timestamptz, mp_user_id text, nickname text, live boolean)
language sql stable security definer set search_path = public as $$
  select private.secret_get('mp_pro_access:' || a.professional_id),
         private.secret_get('mp_pro_refresh:' || a.professional_id),
         a.expires_at, a.mp_user_id, a.nickname, a.live
    from public.mp_accounts a
   where a.professional_id = p_professional;
$$;

revoke execute on function public.mp_oauth_state_new(uuid) from public, anon, authenticated;
revoke execute on function public.mp_oauth_state_take(text) from public, anon, authenticated;
revoke execute on function public.mp_account_save(uuid, text, text, boolean, text, text, int) from public, anon, authenticated;
revoke execute on function public.mp_pro_credentials(uuid) from public, anon, authenticated;
grant execute on function public.mp_oauth_state_new(uuid) to service_role;
grant execute on function public.mp_oauth_state_take(text) to service_role;
grant execute on function public.mp_account_save(uuid, text, text, boolean, text, text, int) to service_role;
grant execute on function public.mp_pro_credentials(uuid) to service_role;

-- App Pro: o profissional desconecta a própria conta (os tokens são apagados do cofre).
create or replace function public.mp_disconnect_me()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pro uuid := public.my_professional_id();
begin
  if v_pro is null then
    raise exception 'Somente profissionais';
  end if;
  delete from public.mp_accounts where professional_id = v_pro;
end $$;
revoke execute on function public.mp_disconnect_me() from public, anon;
grant execute on function public.mp_disconnect_me() to authenticated;

-- App do cliente: como este profissional pode receber.
create or replace function public.booking_payment_options(p_professional uuid)
returns table (online boolean, pay_local boolean)
language sql stable security definer set search_path = public as $$
  with o as (select exists (select 1 from public.mp_accounts a where a.professional_id = p_professional) as online)
  select o.online,
         (not o.online) or coalesce((select s.allow_pay_local from public.payment_settings s where s.id = 1), true)
    from o;
$$;
revoke execute on function public.booking_payment_options(uuid) from public;
grant execute on function public.booking_payment_options(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Pagamento gravado no agendamento
-- ---------------------------------------------------------------------------------------------
alter table public.bookings
  add column payment_method text not null default 'local' check (payment_method in ('local', 'mercadopago')),
  add column payment_status text not null default 'pendente' check (payment_status in ('pendente', 'aprovado', 'recusado', 'estornado')),
  add column payment_ref text,
  add column payment_url text,
  add column paid_at timestamptz,
  add column paid_amount numeric(10, 2);

-- Roda depois de bookings_set_commission (ordem alfabética), com preço e origem já decididos.
create or replace function public.set_booking_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o record;
begin
  new.payment_status := 'pendente';
  new.payment_ref    := null;
  new.payment_url    := null;
  new.paid_at        := null;
  new.paid_amount    := null;
  if new.source is distinct from 'app' then
    new.payment_method := 'local';
    return new;
  end if;

  new.payment_method := coalesce(new.payment_method, 'local');
  if coalesce(new.price, 0) <= 0 then
    new.payment_method := 'local';   -- nada a pagar pelo app
    return new;
  end if;
  select * into o from public.booking_payment_options(new.professional_id);
  if new.payment_method = 'mercadopago' and not o.online then
    raise exception 'Este profissional ainda não recebe pelo app. Escolha pagar no local.';
  end if;
  if new.payment_method = 'local' and not o.pay_local then
    raise exception 'Este profissional recebe pelo app. Escolha pagar agora com Pix ou cartão.';
  end if;
  return new;
end $$;
revoke execute on function public.set_booking_payment() from public, anon, authenticated;
create trigger bookings_set_payment
  before insert on public.bookings
  for each row execute function public.set_booking_payment();

-- Ninguém muda o pagamento pela API: só o Mercado Pago (via mp-webhook) e as funções abaixo.
-- Cliente não cancela sozinho um horário já pago (a devolução depende do profissional).
create or replace function public.guard_booking_payment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or current_setting('tesourinha.pagamento', true) = 'on' then
    return new;
  end if;
  if (new.payment_method, new.payment_status, new.payment_ref, new.payment_url, new.paid_at, new.paid_amount)
     is distinct from (old.payment_method, old.payment_status, old.payment_ref, old.payment_url, old.paid_at, old.paid_amount) then
    raise exception 'O pagamento é confirmado pelo Mercado Pago e não pode ser alterado';
  end if;
  if old.payment_status = 'aprovado' and new.status = 'cancelado' and old.status is distinct from 'cancelado'
     and not public.is_admin() and public.my_professional_id() is distinct from old.professional_id then
    raise exception 'Este horário já foi pago pelo app. Para cancelar, fale com o profissional.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_booking_payment() from public, anon, authenticated;
create trigger bookings_guard_payment
  before update on public.bookings
  for each row execute function public.guard_booking_payment();

-- Chamada só pela Edge Function mp-webhook, depois de consultar o pagamento na API do Mercado Pago
-- com o token do profissional. Aprovado só se o valor pago cobrir o preço da reserva.
create or replace function public.mp_booking_payment_update(p_booking uuid, p_status text, p_payment_id text, p_amount numeric)
returns text language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found then
    return 'agendamento não encontrado';
  end if;
  if b.payment_method <> 'mercadopago' then
    return 'agendamento sem pagamento pelo app';
  end if;
  perform set_config('tesourinha.pagamento', 'on', true);
  if p_status = 'approved' then
    if coalesce(p_amount, 0) + 0.01 < coalesce(b.price, 0) then
      return 'valor pago menor que o preço';
    end if;
    update public.bookings
       set payment_status = 'aprovado', payment_ref = p_payment_id, paid_at = coalesce(paid_at, now()), paid_amount = p_amount
     where id = p_booking;
    return 'aprovado';
  elsif p_status in ('rejected', 'cancelled') and b.payment_status = 'pendente' then
    update public.bookings set payment_status = 'recusado', payment_ref = p_payment_id where id = p_booking;
    return 'recusado';
  elsif p_status in ('refunded', 'charged_back') then
    update public.bookings set payment_status = 'estornado', payment_ref = p_payment_id where id = p_booking;
    return 'estornado';
  end if;
  return 'sem mudança';
end $$;
revoke execute on function public.mp_booking_payment_update(uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.mp_booking_payment_update(uuid, text, text, numeric) to service_role;

-- Pagamento recusado: o cliente tenta de novo (um novo link é criado).
create or replace function public.retry_my_booking_payment(p_booking uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('tesourinha.pagamento', 'on', true);
  update public.bookings
     set payment_status = 'pendente', payment_url = null
   where id = p_booking and user_id = auth.uid() and payment_method = 'mercadopago'
     and payment_status = 'recusado' and status = 'confirmado';
end $$;
revoke execute on function public.retry_my_booking_payment(uuid) from public, anon;
grant execute on function public.retry_my_booking_payment(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Trava de alteração (0017/0019): deixa passar as funções de pagamento acima
-- ---------------------------------------------------------------------------------------------
create or replace function public.guard_booking_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro uuid;
begin
  if auth.uid() is null or public.is_admin() or pg_trigger_depth() > 1
     or current_setting('tesourinha.pagamento', true) = 'on' then
    return new;
  end if;

  v_pro := public.my_professional_id();
  if v_pro is not null and old.professional_id = v_pro then
    if new.user_id is distinct from old.user_id
       or new.professional_id is distinct from old.professional_id
       or new.source is distinct from old.source
       or new.created_at is distinct from old.created_at
       or (old.source = 'app' and (new.price is distinct from old.price
                                   or new.service_id is distinct from old.service_id)) then
      raise exception 'Este campo do agendamento não pode ser alterado';
    end if;
    if new.status = 'concluido' and old.status is distinct from 'concluido'
       and (new.starts_at at time zone 'America/Sao_Paulo')::date
           > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'Só dá para concluir no dia do atendimento ou depois';
    end if;
    return new;
  end if;

  -- Cliente: somente confirmado -> cancelado, sem tocar em nenhum outro campo.
  -- commission_amount é calculada pelo banco e ainda vem vazia aqui; fica fora da comparação.
  if (to_jsonb(new) - 'status' - 'commission_amount') is distinct from (to_jsonb(old) - 'status' - 'commission_amount')
     or not (old.status = 'confirmado' and new.status = 'cancelado') then
    raise exception 'Você só pode cancelar um agendamento confirmado';
  end if;
  return new;
end $$;


-- ======== 0021_sinal_cancelamento.sql ========
-- Fase 1 · Sinal, cancelamento e falta (docs/PRD.md, "Sinal configurável e regra de cancelamento e falta").
--
-- Regras:
--   * O admin define no painel (tela Pagamentos) o sinal mínimo e máximo (%), o prazo de
--     cancelamento grátis (horas antes do horário) e o tempo para o cliente concluir o pagamento.
--   * Cada profissional que recebe pelo app escolhe no app Pro: sem sinal, sinal de X% (dentro dos
--     limites) ou pagamento total na reserva. O sinal nunca fica abaixo da comissão da reserva.
--   * Valores, prazo e comissão ficam gravados no agendamento: mudanças depois só valem para
--     reservas novas.
--   * Cancelou pelo profissional, pelo admin ou dentro do prazo: devolve tudo o que foi pago.
--     Cancelou fora do prazo ou não compareceu: o profissional fica com o sinal e o resto volta.
--   * O banco decide quanto devolver; a Edge Function mp-devolver só executa a devolução decidida.

-- ---------------------------------------------------------------------------------------------
-- 1. Endereço das Edge Functions (sem endereço fixo de um projeto antigo)
-- ---------------------------------------------------------------------------------------------
-- O segredo "project_url" no Vault vale mais que o padrão (projeto de São Paulo).
create or replace function private.functions_url()
returns text language sql stable set search_path = public as $$
  select rtrim(coalesce(private.secret_get('project_url'), 'https://yjpbeufvnddnxaqrwjpe.supabase.co'), '/') || '/functions/v1'
$$;
revoke all on function private.functions_url() from public;

-- Push dos avisos (0009) passa a usar o endereço acima.
create or replace function public.on_notification_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.push_tokens t where t.user_id = new.user_id and t.app = new.app) then
    perform net.http_post(
      url := private.functions_url() || '/enviar-push',
      body := jsonb_build_object('id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return new;
end $$;
revoke execute on function public.on_notification_push() from public, anon, authenticated;

create or replace function public.fmt_brl(v numeric)
returns text language sql immutable set search_path = public as $$
  select 'R$ ' || replace(to_char(coalesce(v, 0), 'FM999999990.00'), '.', ',')
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Regras do admin
-- ---------------------------------------------------------------------------------------------
alter table public.payment_settings
  add column deposit_min_percent numeric(5, 2) not null default 20,
  add column deposit_max_percent numeric(5, 2) not null default 50,
  add column free_cancel_hours int not null default 24,
  add column payment_window_minutes int not null default 30,
  add constraint payment_settings_deposit_range
    check (deposit_min_percent >= 0 and deposit_min_percent <= deposit_max_percent and deposit_max_percent <= 100),
  add constraint payment_settings_free_cancel check (free_cancel_hours between 0 and 168),
  add constraint payment_settings_window check (payment_window_minutes between 10 and 1440);

create or replace function public.admin_save_booking_rules(
  p_deposit_min numeric default null,
  p_deposit_max numeric default null,
  p_free_cancel_hours int default null,
  p_payment_window_minutes int default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.payment_settings;
  v_min numeric;
  v_max numeric;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  select * into s from public.payment_settings where id = 1 for update;
  v_min := coalesce(p_deposit_min, s.deposit_min_percent);
  v_max := coalesce(p_deposit_max, s.deposit_max_percent);
  if v_min < 0 or v_max > 100 or v_min > v_max then
    raise exception 'O sinal mínimo precisa ficar entre 0%% e o máximo, e o máximo até 100%%.';
  end if;
  if p_free_cancel_hours is not null and p_free_cancel_hours not between 0 and 168 then
    raise exception 'O prazo de cancelamento grátis vai de 0 a 168 horas (7 dias).';
  end if;
  if p_payment_window_minutes is not null and p_payment_window_minutes not between 10 and 1440 then
    raise exception 'O tempo para pagar vai de 10 minutos a 24 horas.';
  end if;
  update public.payment_settings
     set deposit_min_percent    = v_min,
         deposit_max_percent    = v_max,
         free_cancel_hours      = coalesce(p_free_cancel_hours, free_cancel_hours),
         payment_window_minutes = coalesce(p_payment_window_minutes, payment_window_minutes),
         updated_at             = now()
   where id = 1;
end $$;
revoke execute on function public.admin_save_booking_rules(numeric, numeric, int, int) from public, anon;
grant execute on function public.admin_save_booking_rules(numeric, numeric, int, int) to authenticated;

-- Apps: limites e prazos em vigor (sem as credenciais).
create or replace function public.booking_rules()
returns table (deposit_min_percent numeric, deposit_max_percent numeric, free_cancel_hours int, payment_window_minutes int)
language sql stable security definer set search_path = public as $$
  select s.deposit_min_percent, s.deposit_max_percent, s.free_cancel_hours, s.payment_window_minutes
    from public.payment_settings s where s.id = 1
$$;
revoke execute on function public.booking_rules() from public;
grant execute on function public.booking_rules() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Escolha do profissional
-- ---------------------------------------------------------------------------------------------
alter table public.professionals
  add column prepay_mode text not null default 'nenhum' check (prepay_mode in ('nenhum', 'sinal', 'total')),
  add column deposit_percent numeric(5, 2) check (deposit_percent between 0 and 100);

-- O profissional edita o próprio cadastro direto pela API: o % precisa respeitar os limites.
create or replace function public.check_professional_prepay()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s public.payment_settings;
begin
  if tg_op = 'UPDATE' and new.deposit_percent is not distinct from old.deposit_percent then
    return new;
  end if;
  if new.deposit_percent is null then
    return new;
  end if;
  select * into s from public.payment_settings where id = 1;
  if new.deposit_percent < s.deposit_min_percent or new.deposit_percent > s.deposit_max_percent then
    raise exception '%', format('O sinal precisa ficar entre %s%% e %s%%.', s.deposit_min_percent::float, s.deposit_max_percent::float);
  end if;
  return new;
end $$;
revoke execute on function public.check_professional_prepay() from public, anon, authenticated;
create trigger professionals_check_prepay
  before insert or update of deposit_percent on public.professionals
  for each row execute function public.check_professional_prepay();

-- % do sinal em vigor: o escolhido pelo profissional, preso aos limites atuais do admin.
create or replace function public.deposit_percent_for(p_professional uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select greatest(s.deposit_min_percent, least(s.deposit_max_percent, coalesce(p.deposit_percent, s.deposit_min_percent)))
    from public.payment_settings s
    left join public.professionals p on p.id = p_professional
   where s.id = 1
$$;
revoke execute on function public.deposit_percent_for(uuid) from public, anon, authenticated;

-- App do cliente: como este profissional recebe (substitui a versão da 0020, com mais colunas).
drop function public.booking_payment_options(uuid);
create function public.booking_payment_options(p_professional uuid)
returns table (online boolean, pay_local boolean, prepay_mode text, deposit_percent numeric, free_cancel_hours int)
language sql stable security definer set search_path = public as $$
  with o as (
    select exists (select 1 from public.mp_accounts a where a.professional_id = p_professional) as online,
           coalesce((select p.prepay_mode from public.professionals p where p.id = p_professional), 'nenhum') as mode,
           s.allow_pay_local, s.free_cancel_hours
      from public.payment_settings s where s.id = 1
  )
  select o.online,
         (not o.online) or (o.mode = 'nenhum' and o.allow_pay_local),
         case when o.online then o.mode else 'nenhum' end,
         public.deposit_percent_for(p_professional),
         o.free_cancel_hours
    from o;
$$;
revoke execute on function public.booking_payment_options(uuid) from public;
grant execute on function public.booking_payment_options(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Sinal, prazo e devolução gravados no agendamento
-- ---------------------------------------------------------------------------------------------
alter table public.bookings
  add column payment_plan text check (payment_plan in ('sinal', 'total')),
  add column deposit_amount numeric(10, 2),        -- fica com o profissional em cancelamento tardio ou falta
  add column charge_amount numeric(10, 2),         -- valor cobrado pelo app na reserva
  add column free_cancel_until timestamptz,        -- até quando o cliente cancela sem perder nada
  add column cancelled_by text check (cancelled_by in ('cliente', 'profissional', 'admin', 'sistema')),
  add column cancelled_at timestamptz,
  add column retained_amount numeric(10, 2),       -- quanto do valor pago ficou com o profissional
  add column refund_amount numeric(10, 2),
  add column refund_status text check (refund_status in ('pendente', 'feito', 'falhou')),
  add column refund_ref text,
  add column refund_error text,
  add column refund_attempts int not null default 0,
  add column refunded_at timestamptz;

create index bookings_refund_pending_idx on public.bookings (refund_status) where refund_status in ('pendente', 'falhou');
create index bookings_unpaid_idx on public.bookings (created_at)
  where payment_method = 'mercadopago' and payment_status in ('pendente', 'recusado') and status = 'confirmado';

-- Substitui a versão da 0020: decide também o plano, o sinal, o valor cobrado e o prazo.
create or replace function public.set_booking_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o record;
  v_plan text := new.payment_plan;
  v_comm numeric;
  v_pct numeric;
  v_hours int;
begin
  new.payment_status    := 'pendente';
  new.payment_ref       := null;
  new.payment_url       := null;
  new.paid_at           := null;
  new.paid_amount       := null;
  new.payment_plan      := null;
  new.deposit_amount    := null;
  new.charge_amount     := null;
  new.free_cancel_until := null;
  new.cancelled_by      := null;
  new.cancelled_at      := null;
  new.retained_amount   := null;
  new.refund_amount     := null;
  new.refund_status     := null;
  new.refund_ref        := null;
  new.refund_error      := null;
  new.refund_attempts   := 0;
  new.refunded_at       := null;
  if new.source is distinct from 'app' then
    new.payment_method := 'local';
    return new;
  end if;

  select free_cancel_hours into v_hours from public.payment_settings where id = 1;
  new.free_cancel_until := new.starts_at - make_interval(hours => coalesce(v_hours, 24));

  new.payment_method := coalesce(new.payment_method, 'local');
  if coalesce(new.price, 0) <= 0 then
    new.payment_method := 'local';   -- nada a pagar pelo app
    return new;
  end if;
  select * into o from public.booking_payment_options(new.professional_id);
  if new.payment_method = 'mercadopago' and not o.online then
    raise exception 'Este profissional ainda não recebe pelo app. Escolha pagar no local.';
  end if;
  if new.payment_method = 'local' and not o.pay_local then
    if o.prepay_mode = 'nenhum' then
      raise exception 'Este profissional recebe pelo app. Escolha pagar agora com Pix ou cartão.';
    end if;
    raise exception 'Este profissional pede pagamento na reserva. Escolha pagar pelo app.';
  end if;
  if new.payment_method = 'local' then
    return new;
  end if;

  v_plan := coalesce(v_plan, 'total');
  if v_plan = 'sinal' and o.prepay_mode <> 'sinal' then
    raise exception 'Este profissional não trabalha com sinal. Escolha pagar o valor total.';
  end if;

  -- commission_amount é coluna calculada e ainda vem vazia aqui: mesma conta da 0019.
  v_comm := round(case when new.commission_cap is null then new.price * coalesce(new.commission_percent, 0) / 100
                       else least(new.price * coalesce(new.commission_percent, 0) / 100, new.commission_cap) end, 2);
  v_pct := coalesce(o.deposit_percent, 0);
  new.payment_plan   := v_plan;
  new.deposit_amount := least(new.price, greatest(round(new.price * v_pct / 100, 2), v_comm));
  new.charge_amount  := case when v_plan = 'sinal' then new.deposit_amount else new.price end;
  return new;
end $$;
revoke execute on function public.set_booking_payment() from public, anon, authenticated;

-- Substitui a versão da 0020: protege os campos novos e deixa o cliente cancelar horário pago
-- (a devolução é calculada pelo banco, logo abaixo).
create or replace function public.guard_booking_payment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or current_setting('tesourinha.pagamento', true) = 'on' then
    return new;
  end if;
  if (new.payment_method, new.payment_status, new.payment_ref, new.payment_url, new.paid_at, new.paid_amount,
      new.payment_plan, new.deposit_amount, new.charge_amount, new.free_cancel_until)
     is distinct from (old.payment_method, old.payment_status, old.payment_ref, old.payment_url, old.paid_at, old.paid_amount,
      old.payment_plan, old.deposit_amount, old.charge_amount, old.free_cancel_until)
     or (new.cancelled_by, new.cancelled_at, new.retained_amount, new.refund_amount, new.refund_status,
         new.refund_ref, new.refund_error, new.refund_attempts, new.refunded_at)
     is distinct from (old.cancelled_by, old.cancelled_at, old.retained_amount, old.refund_amount, old.refund_status,
         old.refund_ref, old.refund_error, old.refund_attempts, old.refunded_at) then
    raise exception 'O pagamento é confirmado pelo Mercado Pago e não pode ser alterado';
  end if;
  return new;
end $$;
revoke execute on function public.guard_booking_payment() from public, anon, authenticated;

-- Roda depois das travas (ordem alfabética: guard_* < settle_*), com a mudança já autorizada.
create or replace function public.settle_booking_cancel()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_paid numeric;
  v_keep numeric := 0;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.refund_status is not null then
    raise exception 'Este agendamento já teve devolução pelo app e não pode ser reaberto';
  end if;
  if new.status not in ('cancelado', 'nao_compareceu') then
    if old.status in ('cancelado', 'nao_compareceu') then
      new.cancelled_by := null;
      new.cancelled_at := null;
      new.retained_amount := null;
    end if;
    return new;
  end if;

  if new.status = 'nao_compareceu' and now() < old.starts_at and auth.uid() is not null and not public.is_admin() then
    raise exception 'Só dá para marcar falta depois do horário marcado';
  end if;

  new.cancelled_at := now();
  new.cancelled_by := case
    when auth.uid() is null then 'sistema'
    when public.is_admin() then 'admin'
    when public.my_professional_id() is not distinct from old.professional_id then 'profissional'
    else 'cliente' end;

  if old.payment_method = 'mercadopago' and old.payment_status = 'aprovado' then
    v_paid := coalesce(old.paid_amount, 0);
    if new.status = 'nao_compareceu' then
      v_keep := least(coalesce(old.deposit_amount, 0), v_paid);
    elsif new.cancelled_by = 'cliente' and now() > coalesce(old.free_cancel_until, old.starts_at) then
      v_keep := least(coalesce(old.deposit_amount, 0), v_paid);
    end if;
    new.retained_amount := v_keep;
    if round(v_paid - v_keep, 2) > 0 then
      new.refund_amount := round(v_paid - v_keep, 2);
      new.refund_status := 'pendente';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.settle_booking_cancel() from public, anon, authenticated;
create trigger bookings_settle_cancel
  before update of status on public.bookings
  for each row execute function public.settle_booking_cancel();

-- Devolução marcada: chama a Edge Function, que consulta o banco e devolve no Mercado Pago.
-- pg_net só envia depois do commit; se a transação falhar, nada é chamado.
create or replace function public.call_booking_refund()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.refund_status = 'pendente' and old.refund_status is distinct from 'pendente' then
    perform net.http_post(
      url := private.functions_url() || '/mp-devolver',
      body := jsonb_build_object('booking_id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return new;
end $$;
revoke execute on function public.call_booking_refund() from public, anon, authenticated;
create trigger bookings_call_refund
  after update of status, refund_status on public.bookings
  for each row execute function public.call_booking_refund();

-- ---------------------------------------------------------------------------------------------
-- 5. Mercado Pago: pagamento e devolução
-- ---------------------------------------------------------------------------------------------
-- Substitui a versão da 0020: confere o valor cobrado (sinal ou total) e, se o pagamento chegar
-- depois do cancelamento (ex.: prazo de pagamento vencido), devolve tudo.
create or replace function public.mp_booking_payment_update(p_booking uuid, p_status text, p_payment_id text, p_amount numeric)
returns text language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found then
    return 'agendamento não encontrado';
  end if;
  if b.payment_method <> 'mercadopago' then
    return 'agendamento sem pagamento pelo app';
  end if;
  perform set_config('tesourinha.pagamento', 'on', true);
  if p_status = 'approved' then
    if coalesce(p_amount, 0) + 0.01 < coalesce(b.charge_amount, b.price, 0) then
      return 'valor pago menor que o cobrado';
    end if;
    if b.payment_status = 'estornado' then
      return 'sem mudança';
    end if;
    update public.bookings
       set payment_status = 'aprovado', payment_ref = p_payment_id, paid_at = coalesce(paid_at, now()), paid_amount = p_amount
     where id = p_booking;
    if b.status in ('cancelado', 'nao_compareceu') and b.payment_status <> 'aprovado' and b.refund_status is null then
      update public.bookings
         set refund_amount = p_amount, retained_amount = 0, refund_status = 'pendente'
       where id = p_booking;
      return 'aprovado depois do cancelamento: devolução pedida';
    end if;
    return 'aprovado';
  elsif p_status in ('rejected', 'cancelled') and b.payment_status = 'pendente' then
    update public.bookings set payment_status = 'recusado', payment_ref = p_payment_id where id = p_booking;
    return 'recusado';
  elsif p_status in ('refunded', 'charged_back') then
    update public.bookings set payment_status = 'estornado', payment_ref = p_payment_id where id = p_booking;
    return 'estornado';
  end if;
  return 'sem mudança';
end $$;
revoke execute on function public.mp_booking_payment_update(uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.mp_booking_payment_update(uuid, text, text, numeric) to service_role;

-- Edge Function mp-devolver: o que devolver (só devoluções já decididas pelo banco).
create or replace function public.mp_refund_job(p_booking uuid)
returns table (professional_id uuid, payment_ref text, refund_amount numeric, attempts int)
language sql stable security definer set search_path = public as $$
  select b.professional_id, b.payment_ref, b.refund_amount, b.refund_attempts
    from public.bookings b
   where b.id = p_booking and b.refund_status in ('pendente', 'falhou')
     and b.payment_method = 'mercadopago' and b.payment_ref is not null and b.refund_amount > 0
$$;
revoke execute on function public.mp_refund_job(uuid) from public, anon, authenticated;
grant execute on function public.mp_refund_job(uuid) to service_role;

-- Edge Function mp-devolver: resultado da devolução.
create or replace function public.mp_refund_done(p_booking uuid, p_ok boolean, p_refund_id text, p_error text)
returns text language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found or b.refund_status not in ('pendente', 'falhou') then
    return 'nada a fazer';
  end if;
  perform set_config('tesourinha.pagamento', 'on', true);
  if p_ok then
    update public.bookings
       set refund_status = 'feito', refund_ref = p_refund_id, refund_error = null, refunded_at = now(),
           payment_status = case when b.refund_amount + 0.01 >= coalesce(b.paid_amount, 0) then 'estornado' else payment_status end
     where id = p_booking;
    perform public.notify_user(b.user_id, 'cliente', 'aviso', 'Devolução feita',
      format('Devolvemos %s pelo Mercado Pago. O prazo para aparecer depende do seu banco ou cartão.', public.fmt_brl(b.refund_amount)),
      '/bookings');
    return 'feito';
  end if;
  update public.bookings
     set refund_status = 'falhou', refund_error = left(p_error, 300), refund_attempts = refund_attempts + 1
   where id = p_booking;
  return 'falhou';
end $$;
revoke execute on function public.mp_refund_done(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.mp_refund_done(uuid, boolean, text, text) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. Tarefas automáticas
-- ---------------------------------------------------------------------------------------------
-- Libera o horário de quem escolheu pagar pelo app e não pagou dentro do prazo.
create or replace function public.expire_unpaid_bookings()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_min int;
  n int;
begin
  select payment_window_minutes into v_min from public.payment_settings where id = 1;
  update public.bookings
     set status = 'cancelado'
   where payment_method = 'mercadopago' and payment_status in ('pendente', 'recusado') and status = 'confirmado'
     and created_at < now() - make_interval(mins => coalesce(v_min, 30));
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.expire_unpaid_bookings() from public, anon, authenticated;

-- Tenta de novo as devoluções que falharam (até 6 vezes) ou ficaram sem resposta.
create or replace function public.retry_pending_refunds()
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id from public.bookings
     where (refund_status = 'falhou' and refund_attempts < 6)
        or (refund_status = 'pendente' and cancelled_at < now() - interval '10 minutes')
     limit 50
  loop
    perform net.http_post(
      url := private.functions_url() || '/mp-devolver',
      body := jsonb_build_object('booking_id', r.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.retry_pending_refunds() from public, anon, authenticated;

select cron.schedule('expirar-pagamentos', '*/5 * * * *', $$select public.expire_unpaid_bookings()$$);
select cron.schedule('devolucoes-pendentes', '*/15 * * * *', $$select public.retry_pending_refunds()$$);

-- ---------------------------------------------------------------------------------------------
-- 7. Avisos de cancelamento e falta com o que acontece com o dinheiro (substitui a 0009)
-- ---------------------------------------------------------------------------------------------
create or replace function public.on_booking_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro record;
  v_service text;
  v_client text;
  v_when text := public.fmt_br(new.starts_at);
  v_money text := '';
begin
  select p.id, p.name, p.profile_id into v_pro from public.professionals p where p.id = new.professional_id;
  select s.name into v_service from public.services s where s.id = new.service_id;
  select coalesce(pr.full_name, new.client_name, 'Cliente') into v_client
    from (select 1) x left join public.profiles pr on pr.id = new.user_id;

  if tg_op = 'INSERT' then
    -- Encaixe é lançado pelo próprio profissional: não precisa avisar ninguém.
    if new.source = 'app' then
      perform public.notify_user(v_pro.profile_id, 'pro', 'novo_agendamento', 'Novo agendamento',
        format('%s marcou %s para %s.', v_client, v_service, v_when), '/appointment/' || new.id);
      perform public.notify_user(new.user_id, 'cliente', 'confirmado', 'Agendamento confirmado',
        format('%s com %s, %s.', v_service, v_pro.name, v_when), '/bookings');
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status in ('cancelado', 'nao_compareceu') then
      if coalesce(new.retained_amount, 0) > 0 then
        v_money := format(' O sinal de %s fica com o profissional.', public.fmt_brl(new.retained_amount));
      end if;
      if coalesce(new.refund_amount, 0) > 0 then
        v_money := v_money || format(' Vamos devolver %s pelo Mercado Pago.', public.fmt_brl(new.refund_amount));
      end if;
    end if;

    if new.status = 'cancelado' then
      if new.cancelled_by = 'sistema' and new.payment_status in ('pendente', 'recusado') then
        perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Reserva não concluída',
          format('%s com %s, %s, foi liberado porque o pagamento não foi concluído a tempo.', v_service, v_pro.name, v_when), '/bookings');
        perform public.notify_user(v_pro.profile_id, 'pro', 'cancelado', 'Horário liberado',
          format('%s não concluiu o pagamento de %s de %s. O horário voltou a ficar livre.', v_client, v_service, v_when), '/appointment/' || new.id);
      elsif new.cancelled_by = 'cliente' then
        perform public.notify_user(v_pro.profile_id, 'pro', 'cancelado', 'Agendamento cancelado',
          format('%s cancelou %s de %s.%s', v_client, v_service, v_when,
                 case when coalesce(new.retained_amount, 0) > 0
                      then format(' Você fica com o sinal de %s.', public.fmt_brl(new.retained_amount)) else '' end),
          '/appointment/' || new.id);
        if v_money <> '' then
          perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Cancelamento registrado',
            format('%s com %s, %s, foi cancelado.%s', v_service, v_pro.name, v_when, v_money), '/bookings');
        end if;
      else
        perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Agendamento cancelado',
          format('%s com %s, %s, foi cancelado.%s Que tal escolher outro horário?', v_service, v_pro.name, v_when, v_money), '/bookings');
      end if;
    elsif new.status = 'nao_compareceu' then
      perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Falta registrada',
        format('%s marcou falta em %s de %s.%s', v_pro.name, v_service, v_when, v_money), '/bookings');
    elsif new.status = 'concluido' then
      perform public.notify_user(new.user_id, 'cliente', 'concluido', 'Como foi seu atendimento?',
        format('Conte como foi %s com %s. Sua avaliação ajuda outros clientes.', v_service, v_pro.name), '/bookings');
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.on_booking_notify() from public, anon, authenticated;


-- ======== 0022_extrato_parceiro.sql ========
-- Fase 1 · Extrato do parceiro (docs/PRD.md, "Extrato do parceiro: bruto, comissão, taxa, líquido
-- e data do repasse").
--
-- O Mercado Pago informa, em cada pagamento, a comissão retida (application_fee), a taxa do meio de
-- pagamento cobrada do profissional, o valor líquido e a data em que o dinheiro fica disponível na
-- conta dele. A Edge Function mp-webhook grava esses números no agendamento a cada aviso
-- (aprovação, devolução). O extrato é calculado aqui no banco, uma regra só para o app Pro e o
-- painel.

-- ---------------------------------------------------------------------------------------------
-- 1. Números do Mercado Pago gravados no agendamento
-- ---------------------------------------------------------------------------------------------
alter table public.bookings
  add column mp_app_fee_amount numeric(10, 2),     -- comissão retida pelo Mercado Pago para a Tesourinha
  add column mp_fee_amount numeric(10, 2),         -- taxa do meio de pagamento paga pelo profissional
  add column mp_net_amount numeric(10, 2),         -- líquido informado pelo Mercado Pago
  add column money_release_date timestamptz,       -- quando o dinheiro fica disponível na conta do profissional
  add column money_release_status text;            -- released, pending...

-- Roda depois de bookings_set_payment (ordem alfabética): reserva nasce sem esses números.
create or replace function public.reset_booking_payment_fees()
returns trigger language plpgsql set search_path = public as $$
begin
  new.mp_app_fee_amount    := null;
  new.mp_fee_amount        := null;
  new.mp_net_amount        := null;
  new.money_release_date   := null;
  new.money_release_status := null;
  return new;
end $$;
revoke execute on function public.reset_booking_payment_fees() from public, anon, authenticated;
create trigger bookings_set_payment_fees
  before insert on public.bookings
  for each row execute function public.reset_booking_payment_fees();

-- Ninguém muda esses números pela API (nem o admin): só o mp-webhook.
create or replace function public.guard_booking_payment_fees()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or current_setting('tesourinha.pagamento', true) = 'on' then
    return new;
  end if;
  if (new.mp_app_fee_amount, new.mp_fee_amount, new.mp_net_amount, new.money_release_date, new.money_release_status)
     is distinct from (old.mp_app_fee_amount, old.mp_fee_amount, old.mp_net_amount, old.money_release_date, old.money_release_status) then
    raise exception 'Os valores do repasse vêm do Mercado Pago e não podem ser alterados';
  end if;
  return new;
end $$;
revoke execute on function public.guard_booking_payment_fees() from public, anon, authenticated;
create trigger bookings_guard_payment_fees
  before update on public.bookings
  for each row execute function public.guard_booking_payment_fees();

-- Chamada só pela Edge Function mp-webhook, com os números lidos na API do Mercado Pago.
create or replace function public.mp_booking_payment_fees(
  p_booking uuid, p_app_fee numeric, p_fee numeric, p_net numeric, p_release_date timestamptz, p_release_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('tesourinha.pagamento', 'on', true);
  update public.bookings
     set mp_app_fee_amount    = round(greatest(p_app_fee, 0), 2),
         mp_fee_amount        = round(greatest(p_fee, 0), 2),
         mp_net_amount        = round(p_net, 2),
         money_release_date   = p_release_date,
         money_release_status = left(p_release_status, 40)
   where id = p_booking and payment_method = 'mercadopago';
end $$;
revoke execute on function public.mp_booking_payment_fees(uuid, numeric, numeric, numeric, timestamptz, text) from public, anon, authenticated;
grant execute on function public.mp_booking_payment_fees(uuid, numeric, numeric, numeric, timestamptz, text) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Extrato: uma linha por atendimento com dinheiro envolvido
-- ---------------------------------------------------------------------------------------------
-- Entra: reservas pelo app concluídas, e canceladas ou com falta que tiveram pagamento pelo app.
-- Encaixes ficam fora (não passam pela Tesourinha).
--
--   bruto          valor do serviço (concluído) ou valor que ficou com o profissional (cancelamento/falta)
--   pago_app       quanto o cliente pagou pelo app
--   pago_local     quanto o cliente pagou no local (concluído: preço menos o que foi pago pelo app)
--   devolvido      quanto voltou ao cliente (devolução feita ou em andamento)
--   comissao       comissão descontada pelo app (a do Mercado Pago, se já informada)
--   comissao_local comissão da reserva em atendimento pago no local (não descontada pelo app)
--   taxa           taxa do meio de pagamento (Pix ou cartão) cobrada do profissional
--   liquido_app    quanto fica na conta do Mercado Pago do profissional
--   estimado       true quando o Mercado Pago ainda não informou os números (ou houve devolução parcial)
create or replace function public.partner_statement(p_professional uuid, p_from timestamptz, p_to timestamptz)
returns table (
  booking_id uuid, starts_at timestamptz, status text, service_id uuid, user_id uuid,
  payment_method text, payment_plan text, payment_status text,
  bruto numeric, pago_app numeric, pago_local numeric, devolvido numeric,
  comissao numeric, comissao_local numeric, taxa numeric, liquido_app numeric,
  repasse_em timestamptz, repasse_status text, estimado boolean)
language plpgsql stable set search_path = public as $$
begin
  if not public.is_admin() and p_professional is distinct from public.my_professional_id() then
    raise exception 'Você só vê o extrato do seu próprio cadastro';
  end if;
  return query
  with b as (
    select bk.*,
           case when bk.payment_method = 'mercadopago' and bk.payment_status in ('aprovado', 'estornado')
                then coalesce(bk.paid_amount, 0) else 0 end as v_paid,
           case when bk.refund_status in ('feito', 'pendente') then coalesce(bk.refund_amount, 0) else 0 end as v_refund
      from public.bookings bk
     where bk.professional_id = p_professional
       and bk.source = 'app'
       and bk.starts_at >= p_from and bk.starts_at < p_to
       and (bk.status = 'concluido'
            or (bk.status in ('cancelado', 'nao_compareceu') and bk.payment_method = 'mercadopago'
                and bk.payment_status in ('aprovado', 'estornado')))
  ), c as (
    select b.*,
           greatest(b.v_paid - b.v_refund, 0) as v_kept,
           -- Comissão descontada pelo app: a informada pelo Mercado Pago; sem ela, a da reserva
           -- (proporcional ao que ficou, em devolução parcial). Devolução total: nada.
           case when b.v_paid = 0 or b.v_paid - b.v_refund <= 0.009 then 0
                when b.mp_app_fee_amount is not null and b.v_refund = 0 then b.mp_app_fee_amount
                else round(least(coalesce(b.commission_amount, 0), b.v_paid)
                           * (b.v_paid - b.v_refund) / nullif(b.v_paid, 0), 2) end as v_comm
      from b
  )
  select c.id, c.starts_at, c.status::text, c.service_id, c.user_id,
         c.payment_method, c.payment_plan, c.payment_status,
         case when c.status = 'concluido' then coalesce(c.price, 0) else c.v_kept end,
         c.v_paid,
         case when c.status = 'concluido' then greatest(coalesce(c.price, 0) - c.v_paid, 0) else 0 end,
         c.v_refund,
         c.v_comm,
         case when c.v_paid = 0 then coalesce(c.commission_amount, 0) else 0 end,
         case when c.v_kept > 0 then coalesce(c.mp_fee_amount, 0) else 0 end,
         case when c.v_kept > 0 then c.v_kept - c.v_comm - coalesce(c.mp_fee_amount, 0) else 0 end,
         c.money_release_date,
         case when c.v_paid = 0 then null
              when c.v_kept <= 0 then 'devolvido'
              when c.money_release_date is null then 'aguardando'
              when c.money_release_date <= now() then 'liberado'
              else 'a_liberar' end,
         c.v_paid > 0 and (c.mp_app_fee_amount is null or c.mp_fee_amount is null or (c.v_refund > 0 and c.v_kept > 0))
    from c
   order by c.starts_at;
end $$;
revoke execute on function public.partner_statement(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.partner_statement(uuid, timestamptz, timestamptz) to authenticated;

-- Painel: totais por parceiro no período (só admin).
create or replace function public.admin_partner_statements(p_from timestamptz, p_to timestamptz)
returns table (
  professional_id uuid, atendimentos int, bruto numeric, pago_app numeric, pago_local numeric,
  devolvido numeric, comissao numeric, comissao_local numeric, taxa numeric, liquido_app numeric,
  a_liberar numeric, estimado boolean)
language plpgsql stable set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  return query
  select p.id, count(*)::int, sum(s.bruto), sum(s.pago_app), sum(s.pago_local), sum(s.devolvido),
         sum(s.comissao), sum(s.comissao_local), sum(s.taxa), sum(s.liquido_app),
         coalesce(sum(s.liquido_app) filter (where s.repasse_status in ('a_liberar', 'aguardando')), 0),
         bool_or(s.estimado)
    from public.professionals p
    cross join lateral public.partner_statement(p.id, p_from, p_to) s
   group by p.id;
end $$;
revoke execute on function public.admin_partner_statements(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_partner_statements(timestamptz, timestamptz) to authenticated;


-- ======== 0023_aviso_comissao.sql ========
-- Fase 1 · Aviso antecipado de mudança na comissão (docs/PRD.md, "Aumento de comissão tem aviso
-- prévio aos parceiros").
--
-- Toda mudança nas regras de comissão (criar, editar, desativar ou excluir uma regra ou campanha)
-- é comparada com as regras de antes, profissional por profissional e serviço por serviço. Quem
-- tiver a taxa alterada recebe um aviso no app Pro (com push) dizendo de quanto para quanto e a
-- partir de quando; aumentos ganham um lembrete 7 dias antes de valer.
--
-- Prazo: o admin define no painel quantos dias de antecedência um aumento precisa ter (padrão 30).
-- Decisão do cliente (28/12/2026): o sistema só alerta o admin quando o prazo não é respeitado;
-- não bloqueia. O aviso fica marcado como "em cima da hora" no painel.
--
-- E-mail: ainda não há servidor de e-mail configurado. Os avisos ficam gravados em
-- commission_notices; quando o e-mail entrar, sai da mesma tabela.

-- ---------------------------------------------------------------------------------------------
-- 1. Prazo do aviso
-- ---------------------------------------------------------------------------------------------
alter table public.payment_settings
  add column commission_notice_days int not null default 30 check (commission_notice_days between 0 and 180);

create or replace function public.admin_save_commission_notice(p_days int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  if p_days is null or p_days not between 0 and 180 then
    raise exception 'O prazo do aviso vai de 0 a 180 dias.';
  end if;
  update public.payment_settings set commission_notice_days = p_days, updated_at = now() where id = 1;
end $$;
revoke execute on function public.admin_save_commission_notice(int) from public, anon;
grant execute on function public.admin_save_commission_notice(int) to authenticated;

create or replace function public.commission_notice_days()
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select commission_notice_days from public.payment_settings where id = 1), 30)
$$;
revoke execute on function public.commission_notice_days() from public, anon;
grant execute on function public.commission_notice_days() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Qual regra vale, também para um conjunto de regras "e se"
-- ---------------------------------------------------------------------------------------------
-- Mesma ordem da 0019, num lugar só. p_skip tira uma regra da conta e p_extra põe outra no lugar
-- (a versão antiga ou a nova de uma regra), para comparar antes e depois de uma mudança.
create or replace function private.commission_pick(
  p_professional uuid, p_service uuid, p_at timestamptz, p_skip uuid, p_extra jsonb)
returns table (rule_id uuid, rule_name text, rule_kind text, percent numeric, max_amount numeric, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with alvo as (
    select s.category_id, c.vertical
      from public.services s
      join public.categories c on c.id = s.category_id
     where s.id = p_service
  ), regras as (
    select r.* from public.commission_rules r where p_skip is null or r.id <> p_skip
    union all
    select x.* from jsonb_populate_record(null::public.commission_rules, p_extra) x where p_extra is not null
  )
  select r.id, r.name, r.kind, r.percent, r.max_amount, r.ends_at
    from regras r, alvo a
   where r.active
     and (r.starts_at is null or r.starts_at <= p_at)
     and (r.ends_at is null or r.ends_at > p_at)
     and (   r.scope = 'global'
          or (r.scope = 'vertical'  and r.vertical = a.vertical)
          or (r.scope = 'categoria' and r.category_id = a.category_id)
          or (r.scope = 'parceiro'  and r.professional_id = p_professional))
   order by (r.kind = 'campanha') desc,
            case r.scope when 'parceiro' then 4 when 'categoria' then 3 when 'vertical' then 2 else 1 end desc,
            case when r.kind = 'campanha' then r.percent end asc,
            r.starts_at desc nulls last,
            r.created_at desc
   limit 1;
$$;
revoke execute on function private.commission_pick(uuid, uuid, timestamptz, uuid, jsonb) from public, anon, authenticated;

-- A regra da reserva passa a usar a mesma função (sem mudança de comportamento).
create or replace function public.commission_rule_for(p_professional uuid, p_service uuid, p_at timestamptz default now())
returns table (rule_id uuid, rule_name text, percent numeric, max_amount numeric)
language sql stable security definer set search_path = public as $$
  select k.rule_id, k.rule_name, k.percent, k.max_amount
    from private.commission_pick(p_professional, p_service, p_at, null, null) k
$$;
revoke execute on function public.commission_rule_for(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Quem é afetado por uma mudança
-- ---------------------------------------------------------------------------------------------
-- Compara a taxa de cada serviço de cada profissional ativo com a regra p_id na versão p_before
-- e na versão p_after (null = a regra não existe). Confere agora e em cada data futura em que
-- alguma regra começa ou termina, porque uma mudança pode só aparecer depois (ex.: quando uma
-- campanha acaba).
create or replace function private.commission_impact(p_id uuid, p_before jsonb, p_after jsonb)
returns table (
  professional_id uuid, service_id uuid, effective_at timestamptz, price numeric,
  old_percent numeric, old_cap numeric, old_amount numeric,
  new_percent numeric, new_cap numeric, new_amount numeric,
  new_rule_name text, new_rule_kind text, new_ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with pontos as (
    select now() as at
    union
    select t
      from (select unnest(array[(p_before ->> 'starts_at')::timestamptz, (p_before ->> 'ends_at')::timestamptz,
                                (p_after  ->> 'starts_at')::timestamptz, (p_after  ->> 'ends_at')::timestamptz]) as t
            union
            select unnest(array[r.starts_at, r.ends_at]) from public.commission_rules r where r.active) s
     where t > now()
  ), alvos as (
    select ps.professional_id, ps.service_id, coalesce(ps.price, s.price_from) as price
      from public.professional_services ps
      join public.services s on s.id = ps.service_id and s.active
      join public.professionals p on p.id = ps.professional_id and p.active
  ), comparado as (
    select a.professional_id, a.service_id, t.at, a.price,
           coalesce(o.percent, 0) as old_percent, o.max_amount as old_cap,
           coalesce(n.percent, 0) as new_percent, n.max_amount as new_cap,
           n.rule_name as new_rule_name, n.rule_kind as new_rule_kind, n.ends_at as new_ends_at
      from alvos a
      cross join pontos t
      left join lateral private.commission_pick(a.professional_id, a.service_id, t.at, p_id, p_before) o on true
      left join lateral private.commission_pick(a.professional_id, a.service_id, t.at, p_id, p_after) n on true
  )
  select c.professional_id, c.service_id, c.at, c.price,
         c.old_percent, c.old_cap, round(least(c.price * c.old_percent / 100, coalesce(c.old_cap, c.price * c.old_percent / 100)), 2),
         c.new_percent, c.new_cap, round(least(c.price * c.new_percent / 100, coalesce(c.new_cap, c.price * c.new_percent / 100)), 2),
         c.new_rule_name, c.new_rule_kind, c.new_ends_at
    from comparado c
   where (c.old_percent, c.old_cap) is distinct from (c.new_percent, c.new_cap);
$$;
revoke execute on function private.commission_impact(uuid, jsonb, jsonb) from public, anon, authenticated;

-- Uma linha por profissional: a primeira data em que a taxa dele muda. Se nessa data algum
-- serviço fica mais caro, é aumento (e o exemplo mostrado é o serviço que mais sobe).
create or replace function private.commission_impact_summary(p_id uuid, p_before jsonb, p_after jsonb)
returns table (
  professional_id uuid, kind text, effective_at timestamptz,
  old_percent numeric, new_percent numeric, old_cap numeric, new_cap numeric,
  services int, total_services int, new_rule_name text, new_rule_kind text, new_ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with d as (
    select i.*,
           case when i.new_amount > i.old_amount then 1
                when i.new_amount < i.old_amount then -1
                else sign(i.new_percent - i.old_percent)::int end as dir
      from private.commission_impact(p_id, p_before, p_after) i
  ), f as (
    select d.*, min(d.effective_at) over (partition by d.professional_id) as first_at
      from d where d.dir <> 0
  ), g as (
    select f.*, max(f.dir) over (partition by f.professional_id) as pro_dir
      from f where f.effective_at = f.first_at
  ), h as (
    select g.*, count(*) over (partition by g.professional_id) as n
      from g where g.dir = g.pro_dir
  )
  select distinct on (h.professional_id)
         h.professional_id, case when h.pro_dir > 0 then 'aumento' else 'reducao' end, h.effective_at,
         h.old_percent, h.new_percent, h.old_cap, h.new_cap, h.n::int,
         (select count(*)::int from public.professional_services ps
            join public.services s on s.id = ps.service_id and s.active
           where ps.professional_id = h.professional_id),
         h.new_rule_name, h.new_rule_kind, h.new_ends_at
    from h
   order by h.professional_id, (h.new_amount - h.old_amount) * h.dir desc, h.new_percent * h.dir desc;
$$;
revoke execute on function private.commission_impact_summary(uuid, jsonb, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Avisos enviados
-- ---------------------------------------------------------------------------------------------
create table public.commission_notices (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid,                                   -- regra mudada (sem chave: pode ter sido excluída)
  rule_name text not null,
  professional_id uuid not null references public.professionals (id) on delete cascade,
  kind text not null check (kind in ('aumento', 'reducao')),
  old_percent numeric(5, 2) not null,
  new_percent numeric(5, 2) not null,
  old_cap numeric(10, 2),
  new_cap numeric(10, 2),
  services int not null default 1,                -- quantos serviços do profissional mudam
  total_services int not null default 1,
  effective_at timestamptz not null,              -- a partir de quando vale (data da reserva)
  ends_at timestamptz,                            -- campanha: até quando vale a taxa nova
  notice_days int not null,                       -- prazo exigido quando a mudança foi feita
  short_notice boolean not null default false,    -- aumento com menos antecedência que o prazo
  created_by uuid,
  created_at timestamptz not null default now(),
  reminded_at timestamptz,
  superseded_at timestamptz                       -- a regra mudou de novo antes de valer
);
create index commission_notices_professional_idx on public.commission_notices (professional_id, created_at desc);
create index commission_notices_rule_idx on public.commission_notices (rule_id);

alter table public.commission_notices enable row level security;
create policy "admin vê os avisos de comissão" on public.commission_notices
  for select to authenticated using (public.is_admin());
create policy "profissional vê os próprios avisos" on public.commission_notices
  for select to authenticated using (professional_id = public.my_professional_id());
-- Só o banco grava avisos.
revoke all on public.commission_notices from anon;
revoke insert, update, delete, truncate on public.commission_notices from authenticated;

create or replace function public.fmt_pct(v numeric)
returns text language sql immutable set search_path = public as $$
  select replace(trim_scale(round(coalesce(v, 0), 2))::text, '.', ',') || '%'
$$;

-- Texto do aviso: "a comissão ... passa de 10% para 12%" ou, quando só o teto muda,
-- "o teto da comissão ... muda de R$ 20,00 para sem teto".
create or replace function private.commission_change_text(n public.commission_notices, p_alvo text)
returns text language sql immutable set search_path = public as $$
  select case
    when n.old_percent = n.new_percent then
      format('o teto da comissão Tesourinha sobre %s muda de %s para %s', p_alvo,
             case when n.old_cap is null then 'sem teto' else public.fmt_brl(n.old_cap) end,
             case when n.new_cap is null then 'sem teto' else public.fmt_brl(n.new_cap) end)
    else
      format('a comissão Tesourinha sobre %s passa de %s para %s%s', p_alvo,
             public.fmt_pct(n.old_percent), public.fmt_pct(n.new_percent),
             case when n.new_cap is not null then format(' (até %s por atendimento)', public.fmt_brl(n.new_cap)) else '' end)
  end
$$;
revoke execute on function private.commission_change_text(public.commission_notices, text) from public, anon, authenticated;

create or replace function private.commission_notice_message(n public.commission_notices, p_reminder boolean)
returns table (title text, body text)
language sql stable set search_path = public as $$
  with x as (
    select to_char(n.effective_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') as dia,
           to_char(n.ends_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') as fim,
           case when n.services >= n.total_services then 'seus serviços'
                when n.services = 1 then '1 dos seus serviços'
                else n.services || ' dos seus serviços' end as alvo,
           n.effective_at <= now() + interval '1 minute' as ja
  )
  select
    case when p_reminder then 'Lembrete: comissão muda em ' || x.dia
         when n.kind = 'aumento' then 'Mudança na comissão'
         else 'Comissão menor' end,
    format('%s, %s.%s',
           case when x.ja and n.ends_at is not null and n.kind = 'reducao' then 'Até ' || x.fim
                when n.ends_at is not null and n.kind = 'reducao' then format('De %s a %s', x.dia, x.fim)
                when x.ja then 'A partir de agora'
                else 'A partir de ' || x.dia end,
           private.commission_change_text(n, x.alvo),
           case when n.kind = 'aumento' then ' Reservas já feitas mantêm a taxa de quando foram marcadas.' else '' end)
    from x
$$;
revoke execute on function private.commission_notice_message(public.commission_notices, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Aviso automático a cada mudança nas regras
-- ---------------------------------------------------------------------------------------------
create or replace function public.announce_commission_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := case when tg_op = 'DELETE' then old.id else new.id end;
  v_before jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_after jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_days int := public.commission_notice_days();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  s record;
  n public.commission_notices;
  m record;
  v_profile uuid;
begin
  -- Nome e observação não mudam a taxa.
  if tg_op = 'UPDATE' and (v_before - 'updated_at' - 'name' - 'notes') = (v_after - 'updated_at' - 'name' - 'notes') then
    return null;
  end if;

  -- Avisos dessa regra que ainda não valeram são substituídos pelos novos.
  update public.commission_notices
     set superseded_at = now()
   where rule_id = v_id and superseded_at is null and effective_at > now();

  for s in select * from private.commission_impact_summary(v_id, v_before, v_after) loop
    insert into public.commission_notices (
      rule_id, rule_name, professional_id, kind, old_percent, new_percent, old_cap, new_cap,
      services, total_services, effective_at, ends_at, notice_days, short_notice, created_by)
    values (
      v_id, coalesce(v_after ->> 'name', v_before ->> 'name'), s.professional_id, s.kind,
      s.old_percent, s.new_percent, s.old_cap, s.new_cap, s.services, greatest(s.total_services, s.services),
      s.effective_at, case when s.new_rule_kind = 'campanha' then s.new_ends_at end, v_days,
      s.kind = 'aumento' and (s.effective_at at time zone 'America/Sao_Paulo')::date < v_today + v_days,
      auth.uid())
    returning * into n;

    select p.profile_id into v_profile from public.professionals p where p.id = s.professional_id;
    if v_profile is not null then
      select * into m from private.commission_notice_message(n, false);
      -- Substitui um aviso dado antes (o admin mudou ou desfez a mudança anunciada).
      if exists (select 1 from public.commission_notices c
                  where c.rule_id = v_id and c.professional_id = s.professional_id and c.superseded_at = now()) then
        m.title := 'Aviso de comissão atualizado';
      end if;
      insert into public.notifications (user_id, kind, title, body, link, app)
      values (v_profile, 'comissao', m.title, m.body, '/commission', 'pro');
    end if;
  end loop;
  return null;
end $$;
revoke execute on function public.announce_commission_change() from public, anon, authenticated;
create trigger commission_rules_announce
  after insert or update or delete on public.commission_rules
  for each row execute function public.announce_commission_change();

-- Lembrete 7 dias antes de um aumento valer (só se o primeiro aviso veio antes disso).
create or replace function public.remind_commission_increases()
returns int language plpgsql security definer set search_path = public as $$
declare
  n public.commission_notices;
  m record;
  v_profile uuid;
  v_count int := 0;
begin
  for n in
    select * from public.commission_notices c
     where c.kind = 'aumento' and c.superseded_at is null and c.reminded_at is null
       and c.effective_at > now() and c.effective_at <= now() + interval '7 days'
       and c.created_at < c.effective_at - interval '8 days'
     for update skip locked
  loop
    select p.profile_id into v_profile from public.professionals p where p.id = n.professional_id;
    if v_profile is not null then
      select * into m from private.commission_notice_message(n, true);
      insert into public.notifications (user_id, kind, title, body, link, app)
      values (v_profile, 'comissao', m.title, m.body, '/commission', 'pro');
      v_count := v_count + 1;
    end if;
    update public.commission_notices set reminded_at = now() where id = n.id;
  end loop;
  return v_count;
end $$;
revoke execute on function public.remind_commission_increases() from public, anon, authenticated;

select cron.schedule('lembrete-comissao', '0 12 * * *', $$select public.remind_commission_increases()$$);

-- ---------------------------------------------------------------------------------------------
-- 6. Painel: quem será afetado antes de salvar
-- ---------------------------------------------------------------------------------------------
-- p_rule: a regra como o painel vai gravar (com "id" quando é edição). p_delete: exclusão.
create or replace function public.admin_commission_impact(p_rule jsonb, p_delete boolean default false)
returns table (
  professional_id uuid, professional_name text, kind text, effective_at timestamptz,
  old_percent numeric, new_percent numeric, old_cap numeric, new_cap numeric,
  services int, total_services int, short_notice boolean, notice_days int)
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := nullif(p_rule ->> 'id', '')::uuid;
  v_before jsonb;
  v_after jsonb;
  v_days int := public.commission_notice_days();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  if v_id is not null then
    select to_jsonb(r) into v_before from public.commission_rules r where r.id = v_id;
  end if;
  if not coalesce(p_delete, false) then
    v_after := jsonb_build_object('active', true, 'kind', 'regra')
               || coalesce(v_before, '{}'::jsonb)
               || (coalesce(p_rule, '{}'::jsonb) - 'id' - 'created_at' - 'created_by' - 'updated_at')
               || jsonb_build_object('id', coalesce(v_id, gen_random_uuid()),
                                     'created_at', coalesce(v_before ->> 'created_at', now()::text));
  end if;
  return query
  select s.professional_id, p.name, s.kind, s.effective_at, s.old_percent, s.new_percent, s.old_cap, s.new_cap,
         s.services, greatest(s.total_services, s.services),
         s.kind = 'aumento' and (s.effective_at at time zone 'America/Sao_Paulo')::date < v_today + v_days,
         v_days
    from private.commission_impact_summary(v_id, v_before, v_after) s
    join public.professionals p on p.id = s.professional_id
   order by s.kind, p.name;
end $$;
revoke execute on function public.admin_commission_impact(jsonb, boolean) from public, anon;
grant execute on function public.admin_commission_impact(jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. App Pro: a taxa de cada serviço hoje
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_commission()
returns table (service_id uuid, price numeric, rule_name text, rule_kind text, percent numeric, max_amount numeric, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select ps.service_id, coalesce(ps.price, s.price_from), k.rule_name, k.rule_kind,
         coalesce(k.percent, 0), k.max_amount, k.ends_at
    from public.professional_services ps
    join public.services s on s.id = ps.service_id and s.active
    left join lateral private.commission_pick(ps.professional_id, ps.service_id, now(), null, null) k on true
   where ps.professional_id = public.my_professional_id()
   order by s.name
$$;
revoke execute on function public.my_commission() from public, anon;
grant execute on function public.my_commission() to authenticated;


-- ======== 0024_beneficios_comissao.sql ========
-- Fase 1 · Campanhas por cidade, desconto para formados e boas-vindas (docs/PRD.md, "Como reduzir
-- a barreira de entrada").
--
--   * Cidade: novo alcance de regras e campanhas. Ordem: parceiro > categoria > cidade > vertical > global.
--   * Benefícios (kind = 'beneficio'): taxa menor automática para "formados" (selo Tesourinha) e para
--     "novos" (parceiros aprovados há até welcome_days dias). Um benefício só vale quando deixa a
--     comissão menor do que a regra ou campanha que valeria sem ele: nunca encarece.
--   * Nenhum benefício vem ligado: o admin cria no painel (tela Comissões › Benefícios).
--
-- Como o selo e a cidade passam a mexer na comissão, quem os decide é a equipe:
--   * no cadastro, "fiz curso na Tesourinha" vira só uma declaração (alumni_claimed). O selo entra
--     sozinho para quem tem curso concluído no sistema, ou quando o admin confirma no painel;
--   * a cidade é informada no cadastro e, depois da aprovação, só o admin altera.

-- ---------------------------------------------------------------------------------------------
-- 1. Cadastro do profissional: cidade, declaração de formado e data da aprovação
-- ---------------------------------------------------------------------------------------------
alter table public.professionals
  add column city text check (length(trim(city)) between 2 and 80),
  add column state text check (state ~ '^[A-Z]{2}$'),
  add column alumni_claimed boolean not null default false,  -- declarou no cadastro; a equipe confere
  add column approved_at timestamptz,                        -- 1ª aprovação: conta o prazo de boas-vindas
  add constraint professionals_cidade_uf check ((city is null) = (state is null));

-- "São Paulo" e "sao paulo " são a mesma cidade; cidades de mesmo nome em outro estado, não.
create or replace function public.city_key(p_city text, p_state text)
returns text language sql immutable set search_path = public as $$
  select translate(lower(regexp_replace(trim(p_city), '\s+', ' ', 'g')),
                   'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') || '|' || upper(trim(p_state))
$$;

-- Os cadastros de demonstração trazem "Bairro, SP" e são todos da capital. Os demais ficam sem
-- cidade até a equipe preencher no painel.
update public.professionals set approved_at = created_at where status = 'aprovado';
update public.professionals set city = 'São Paulo', state = 'SP' where slug is not null and neighborhood like '%, SP';

-- Cadastro novo: o servidor decide selo, nota, avaliações e data de aprovação.
create or replace function public.on_professional_alumni()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.city  := nullif(trim(new.city), '');
  new.state := nullif(upper(trim(new.state)), '');
  if auth.uid() is not null and not public.is_admin() then
    new.alumni_claimed    := coalesce(new.tesourinha_alumni, false) or coalesce(new.alumni_claimed, false);
    new.tesourinha_alumni := false;
    new.approved_at       := null;
    new.rating            := 5.0;
    new.reviews_count     := 0;
    new.slug              := null;
  end if;
  if new.status = 'aprovado' then
    new.approved_at := coalesce(new.approved_at, now());
  end if;
  if exists (select 1 from public.enrollments e where e.user_id = new.profile_id and e.status = 'concluído') then
    new.tesourinha_alumni := true;
  end if;
  return new;
end $$;
revoke execute on function public.on_professional_alumni() from public, anon, authenticated;

-- Como na 0003, não barra outros gatilhos (nota, curso concluído) nem o SQL Editor.
create or replace function public.protect_professional_fields()
returns trigger language plpgsql set search_path = public as $$
begin
  new.city  := nullif(trim(new.city), '');
  new.state := nullif(upper(trim(new.state)), '');
  if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin() then
    if new.status is distinct from old.status
       or new.rating is distinct from old.rating
       or new.reviews_count is distinct from old.reviews_count
       or new.tesourinha_alumni is distinct from old.tesourinha_alumni
       or new.alumni_claimed is distinct from old.alumni_claimed
       or new.approved_at is distinct from old.approved_at
       or new.profile_id is distinct from old.profile_id then
      raise exception 'Somente administradores podem alterar estes campos do profissional';
    end if;
    if old.approved_at is not null and (new.city, new.state) is distinct from (old.city, old.state) then
      raise exception 'Depois da aprovação, só a equipe Tesourinha altera a cidade';
    end if;
  end if;
  if new.status = 'aprovado' and new.approved_at is null then
    new.approved_at := now();
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Regras: alcance por cidade e benefícios
-- ---------------------------------------------------------------------------------------------
alter table public.commission_rules
  add column city text check (length(trim(city)) between 2 and 80),
  add column state text check (state ~ '^[A-Z]{2}$'),
  add column welcome_days int check (welcome_days between 1 and 365),
  drop constraint commission_rules_kind_check,
  drop constraint commission_rules_scope_check,
  drop constraint commission_rules_alvo,
  drop constraint commission_rules_campanha;

alter table public.commission_rules
  add constraint commission_rules_kind_check check (kind in ('regra', 'campanha', 'beneficio')),
  add constraint commission_rules_scope_check check (scope in ('global', 'vertical', 'cidade', 'categoria', 'parceiro', 'formados', 'novos')),
  add constraint commission_rules_alvo check (
        (vertical is not null)        = (scope = 'vertical')
    and (category_id is not null)     = (scope = 'categoria')
    and (professional_id is not null) = (scope = 'parceiro')
    and (city is not null)            = (scope = 'cidade')
    and (state is not null)           = (scope = 'cidade')
    and (welcome_days is not null)    = (scope = 'novos')),
  add constraint commission_rules_beneficio check ((kind = 'beneficio') = (scope in ('formados', 'novos'))),
  add constraint commission_rules_campanha check (kind <> 'campanha' or (starts_at is not null and ends_at is not null));

-- ---------------------------------------------------------------------------------------------
-- 3. Qual regra vale
-- ---------------------------------------------------------------------------------------------
-- p_skip e p_extra: "e se" a regra fosse outra (0023). p_pro: "e se" o cadastro do profissional
-- fosse outro (a linha antiga, para comparar antes e depois de mudar cidade ou selo).
create or replace function private.commission_pick(
  p_professional uuid, p_service uuid, p_at timestamptz, p_skip uuid, p_extra jsonb, p_pro jsonb)
returns table (rule_id uuid, rule_name text, rule_kind text, percent numeric, max_amount numeric, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with pro as (
    select p.id, public.city_key(p.city, p.state) as cidade, p.tesourinha_alumni, p.approved_at
      from public.professionals p where p.id = p_professional and p_pro is null
    union all
    select x.id, public.city_key(x.city, x.state), x.tesourinha_alumni, x.approved_at
      from jsonb_populate_record(null::public.professionals, p_pro) x where p_pro is not null
  ), alvo as (
    select s.category_id, c.vertical, coalesce(ps.price, s.price_from) as price,
           pro.cidade, pro.tesourinha_alumni, pro.approved_at
      from public.services s
      join public.categories c on c.id = s.category_id
      left join public.professional_services ps on ps.service_id = s.id and ps.professional_id = p_professional
      left join pro on true
     where s.id = p_service
  ), regras as (
    select r.* from public.commission_rules r where p_skip is null or r.id <> p_skip
    union all
    select x.* from jsonb_populate_record(null::public.commission_rules, p_extra) x where p_extra is not null
  ), validas as (
    select r.id, r.name, r.kind, r.scope, r.percent, r.max_amount, r.starts_at, r.created_at,
           -- Boas-vindas termina na data de cada parceiro. least() ignora vazios.
           case when r.scope = 'novos' then least(r.ends_at, a.approved_at + make_interval(days => r.welcome_days))
                else r.ends_at end as ends_at,
           least(a.price * r.percent / 100, r.max_amount) as valor
      from regras r, alvo a
     where r.active
       and (r.starts_at is null or r.starts_at <= p_at)
       and (r.ends_at is null or r.ends_at > p_at)
       and (   r.scope = 'global'
            or (r.scope = 'vertical'  and r.vertical = a.vertical)
            or (r.scope = 'cidade'    and public.city_key(r.city, r.state) = a.cidade)
            or (r.scope = 'categoria' and r.category_id = a.category_id)
            or (r.scope = 'parceiro'  and r.professional_id = p_professional)
            or (r.scope = 'formados'  and a.tesourinha_alumni)
            or (r.scope = 'novos'     and p_at < a.approved_at + make_interval(days => r.welcome_days)))
  ), base as (
    select v.* from validas v
     where v.kind <> 'beneficio'
     order by (v.kind = 'campanha') desc,
              case v.scope when 'parceiro' then 5 when 'categoria' then 4 when 'cidade' then 3 when 'vertical' then 2 else 1 end desc,
              case when v.kind = 'campanha' then v.percent end asc,
              v.starts_at desc nulls last,
              v.created_at desc
     limit 1
  ), beneficio as (
    select v.* from validas v, base b
     where v.kind = 'beneficio' and v.valor < b.valor
     order by v.valor, v.ends_at desc nulls first, v.created_at
     limit 1
  )
  select u.id, u.name, u.kind, u.percent, u.max_amount, u.ends_at
    from (select 1 as ordem, * from beneficio union all select 2, * from base) u
   order by u.ordem
   limit 1;
$$;
revoke execute on function private.commission_pick(uuid, uuid, timestamptz, uuid, jsonb, jsonb) from public, anon, authenticated;

-- A versão da 0023 (usada pela reserva, pelo simulador e pelo app Pro) passa a chamar a nova.
create or replace function private.commission_pick(
  p_professional uuid, p_service uuid, p_at timestamptz, p_skip uuid, p_extra jsonb)
returns table (rule_id uuid, rule_name text, rule_kind text, percent numeric, max_amount numeric, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select * from private.commission_pick(p_professional, p_service, p_at, p_skip, p_extra, null)
$$;
revoke execute on function private.commission_pick(uuid, uuid, timestamptz, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Impacto de uma mudança: inclui o fim das boas-vindas de cada parceiro
-- ---------------------------------------------------------------------------------------------
create or replace function private.commission_impact(p_id uuid, p_before jsonb, p_after jsonb)
returns table (
  professional_id uuid, service_id uuid, effective_at timestamptz, price numeric,
  old_percent numeric, old_cap numeric, old_amount numeric,
  new_percent numeric, new_cap numeric, new_amount numeric,
  new_rule_name text, new_rule_kind text, new_ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with prazos as (
    select (p_before ->> 'welcome_days')::int as dias
    union select (p_after ->> 'welcome_days')::int
    union select r.welcome_days from public.commission_rules r where r.active
  ), pontos as (
    select null::uuid as pro, now() as at
    union
    select null, t
      from (select unnest(array[(p_before ->> 'starts_at')::timestamptz, (p_before ->> 'ends_at')::timestamptz,
                                (p_after  ->> 'starts_at')::timestamptz, (p_after  ->> 'ends_at')::timestamptz]) as t
            union
            select unnest(array[r.starts_at, r.ends_at]) from public.commission_rules r where r.active) s
     where t > now()
    union
    select p.id, p.approved_at + make_interval(days => z.dias)
      from public.professionals p, prazos z
     where p.active and z.dias is not null and p.approved_at + make_interval(days => z.dias) > now()
  ), alvos as (
    select ps.professional_id, ps.service_id, coalesce(ps.price, s.price_from) as price
      from public.professional_services ps
      join public.services s on s.id = ps.service_id and s.active
      join public.professionals p on p.id = ps.professional_id and p.active
  ), comparado as (
    select a.professional_id, a.service_id, t.at, a.price,
           coalesce(o.percent, 0) as old_percent, o.max_amount as old_cap,
           coalesce(n.percent, 0) as new_percent, n.max_amount as new_cap,
           n.rule_name as new_rule_name, n.rule_kind as new_rule_kind, n.ends_at as new_ends_at
      from alvos a
      join pontos t on t.pro is null or t.pro = a.professional_id
      left join lateral private.commission_pick(a.professional_id, a.service_id, t.at, p_id, p_before) o on true
      left join lateral private.commission_pick(a.professional_id, a.service_id, t.at, p_id, p_after) n on true
  )
  select c.professional_id, c.service_id, c.at, c.price,
         c.old_percent, c.old_cap, round(least(c.price * c.old_percent / 100, coalesce(c.old_cap, c.price * c.old_percent / 100)), 2),
         c.new_percent, c.new_cap, round(least(c.price * c.new_percent / 100, coalesce(c.new_cap, c.price * c.new_percent / 100)), 2),
         c.new_rule_name, c.new_rule_kind, c.new_ends_at
    from comparado c
   where (c.old_percent, c.old_cap) is distinct from (c.new_percent, c.new_cap);
$$;
revoke execute on function private.commission_impact(uuid, jsonb, jsonb) from public, anon, authenticated;

-- Igual à 0023; muda só a data de fim, que agora vale também para benefícios.
create or replace function public.announce_commission_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := case when tg_op = 'DELETE' then old.id else new.id end;
  v_before jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_after jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_days int := public.commission_notice_days();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  s record;
  n public.commission_notices;
  m record;
  v_profile uuid;
begin
  -- Nome e observação não mudam a taxa.
  if tg_op = 'UPDATE' and (v_before - 'updated_at' - 'name' - 'notes') = (v_after - 'updated_at' - 'name' - 'notes') then
    return null;
  end if;

  -- Avisos dessa regra que ainda não valeram são substituídos pelos novos.
  update public.commission_notices
     set superseded_at = now()
   where rule_id = v_id and superseded_at is null and effective_at > now();

  for s in select * from private.commission_impact_summary(v_id, v_before, v_after) loop
    insert into public.commission_notices (
      rule_id, rule_name, professional_id, kind, old_percent, new_percent, old_cap, new_cap,
      services, total_services, effective_at, ends_at, notice_days, short_notice, created_by)
    values (
      v_id, coalesce(v_after ->> 'name', v_before ->> 'name'), s.professional_id, s.kind,
      s.old_percent, s.new_percent, s.old_cap, s.new_cap, s.services, greatest(s.total_services, s.services),
      s.effective_at, case when s.new_rule_kind in ('campanha', 'beneficio') then s.new_ends_at end, v_days,
      s.kind = 'aumento' and (s.effective_at at time zone 'America/Sao_Paulo')::date < v_today + v_days,
      auth.uid())
    returning * into n;

    select p.profile_id into v_profile from public.professionals p where p.id = s.professional_id;
    if v_profile is not null then
      select * into m from private.commission_notice_message(n, false);
      -- Substitui um aviso dado antes (o admin mudou ou desfez a mudança anunciada).
      if exists (select 1 from public.commission_notices c
                  where c.rule_id = v_id and c.professional_id = s.professional_id and c.superseded_at = now()) then
        m.title := 'Aviso de comissão atualizado';
      end if;
      insert into public.notifications (user_id, kind, title, body, link, app)
      values (v_profile, 'comissao', m.title, m.body, '/commission', 'pro');
    end if;
  end loop;
  return null;
end $$;
revoke execute on function public.announce_commission_change() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Avisos quando o que muda é o cadastro (aprovação, selo ou cidade)
-- ---------------------------------------------------------------------------------------------
create or replace function public.announce_professional_commission()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  w record;
  s record;
  n public.commission_notices;
  m record;
  v_days int := public.commission_notice_days();
begin
  if new.status <> 'aprovado' or not new.active then
    return null;
  end if;

  -- Primeira aprovação: conta as boas-vindas e até quando valem.
  if old.approved_at is null then
    select r.percent, least(r.ends_at, new.approved_at + make_interval(days => r.welcome_days)) as fim into w
      from public.commission_rules r
     where r.active and r.scope = 'novos'
       and (r.starts_at is null or r.starts_at <= now()) and (r.ends_at is null or r.ends_at > now())
     order by r.percent, r.created_at limit 1;
    if found and new.profile_id is not null then
      insert into public.notifications (user_id, kind, title, body, link, app)
      values (new.profile_id, 'comissao', 'Boas-vindas à Tesourinha',
              format('Nas reservas feitas até %s, sua comissão Tesourinha é de %s%s.',
                     to_char(w.fim at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
                     case when w.percent = 0 then '' else 'no máximo ' end, public.fmt_pct(w.percent)),
              '/commission', 'pro');
    end if;
    return null;
  end if;

  if (new.city, new.state, new.tesourinha_alumni) is not distinct from (old.city, old.state, old.tesourinha_alumni) then
    return null;
  end if;

  -- O serviço que mais muda representa o conjunto; se algum fica mais caro, é aumento.
  with d as (
    select coalesce(o.percent, 0) as old_percent, o.max_amount as old_cap,
           coalesce(k.percent, 0) as new_percent, k.max_amount as new_cap, k.rule_id, k.rule_name, k.rule_kind, k.ends_at,
           round(least(x.price * coalesce(k.percent, 0) / 100, k.max_amount), 2)
             - round(least(x.price * coalesce(o.percent, 0) / 100, o.max_amount), 2) as dif
      from (select ps.service_id, coalesce(ps.price, sv.price_from) as price
              from public.professional_services ps
              join public.services sv on sv.id = ps.service_id and sv.active
             where ps.professional_id = new.id) x
      left join lateral private.commission_pick(new.id, x.service_id, now(), null, null, to_jsonb(old)) o on true
      left join lateral private.commission_pick(new.id, x.service_id, now(), null, null, to_jsonb(new)) k on true
  )
  select d.*, (select count(*)::int from d) as total,
         (select count(*)::int from d e where sign(e.dif) = sign(d.dif)) as afetados
    into s from d where d.dif <> 0
   order by d.dif > 0 desc, abs(d.dif) desc limit 1;
  if not found then
    return null;
  end if;

  insert into public.commission_notices (
    rule_id, rule_name, professional_id, kind, old_percent, new_percent, old_cap, new_cap,
    services, total_services, effective_at, ends_at, notice_days, short_notice, created_by)
  values (
    null, 'Mudança no cadastro · ' || coalesce(s.rule_name, 'sem regra'), new.id,
    case when s.dif > 0 then 'aumento' else 'reducao' end,
    s.old_percent, s.new_percent, s.old_cap, s.new_cap, s.afetados, s.total,
    now(), case when s.rule_kind in ('campanha', 'beneficio') then s.ends_at end, v_days,
    s.dif > 0 and v_days > 0, auth.uid())
  returning * into n;
  if new.profile_id is not null then
    select * into m from private.commission_notice_message(n, false);
    insert into public.notifications (user_id, kind, title, body, link, app)
    values (new.profile_id, 'comissao', m.title, m.body, '/commission', 'pro');
  end if;
  return null;
end $$;
revoke execute on function public.announce_professional_commission() from public, anon, authenticated;
create trigger professionals_commission_notice
  after update of status, city, state, tesourinha_alumni on public.professionals
  for each row execute function public.announce_professional_commission();

-- ---------------------------------------------------------------------------------------------
-- 6. Lembrete diário: aumentos anunciados (0023) e fim dos benefícios
-- ---------------------------------------------------------------------------------------------
create or replace function public.remind_commission_increases()
returns int language plpgsql security definer set search_path = public as $$
declare
  n public.commission_notices;
  f record;
  m record;
  v_profile uuid;
  v_count int := 0;
begin
  for n in
    select * from public.commission_notices c
     where c.kind = 'aumento' and c.superseded_at is null and c.reminded_at is null
       and c.effective_at > now() and c.effective_at <= now() + interval '7 days'
       and c.created_at < c.effective_at - interval '8 days'
     for update skip locked
  loop
    select p.profile_id into v_profile from public.professionals p where p.id = n.professional_id;
    if v_profile is not null then
      select * into m from private.commission_notice_message(n, true);
      insert into public.notifications (user_id, kind, title, body, link, app)
      values (v_profile, 'comissao', m.title, m.body, '/commission', 'pro');
      v_count := v_count + 1;
    end if;
    update public.commission_notices set reminded_at = now() where id = n.id;
  end loop;

  -- Boas-vindas (e benefícios com fim) que terminam em até 7 dias: avisa para quanto vai a taxa.
  for f in
    with d as (
      select p.id as pro, p.profile_id, k.rule_id, k.rule_name, k.ends_at,
             k.percent as old_percent, k.max_amount as old_cap,
             coalesce(x.percent, 0) as new_percent, x.max_amount as new_cap,
             least(v.price * coalesce(x.percent, 0) / 100, x.max_amount) - least(v.price * k.percent / 100, k.max_amount) as dif,
             count(*) over (partition by p.id) as total
        from public.professionals p
        join public.professional_services ps on ps.professional_id = p.id
        join public.services s on s.id = ps.service_id and s.active
        cross join lateral (select coalesce(ps.price, s.price_from) as price) v
        cross join lateral private.commission_pick(p.id, s.id, now(), null, null) k
        left join lateral private.commission_pick(p.id, s.id, k.ends_at, null, null) x on true
       where p.active and p.status = 'aprovado'
         and k.rule_kind = 'beneficio' and k.ends_at <= now() + interval '7 days'
    )
    select distinct on (d.pro) d.*, count(*) over (partition by d.pro) as afetados
      from d
     where d.dif > 0
       and not exists (select 1 from public.commission_notices c
                        where c.professional_id = d.pro and c.rule_id = d.rule_id and c.kind = 'aumento'
                          and c.effective_at = d.ends_at and c.superseded_at is null)
     order by d.pro, d.dif desc
  loop
    insert into public.commission_notices (
      rule_id, rule_name, professional_id, kind, old_percent, new_percent, old_cap, new_cap,
      services, total_services, effective_at, notice_days, reminded_at)
    values (f.rule_id, 'Fim do benefício · ' || f.rule_name, f.pro, 'aumento', f.old_percent, f.new_percent, f.old_cap, f.new_cap,
            f.afetados, greatest(f.total, f.afetados), f.ends_at, public.commission_notice_days(), now())
    returning * into n;
    if f.profile_id is not null then
      select * into m from private.commission_notice_message(n, true);
      insert into public.notifications (user_id, kind, title, body, link, app)
      values (f.profile_id, 'comissao', m.title, m.body, '/commission', 'pro');
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;
revoke execute on function public.remind_commission_increases() from public, anon, authenticated;


-- ======== 0025_seguranca_funcoes.sql ========
-- Pacote de segurança antes do lançamento (docs/PRD.md, "Falhas de segurança").
--
--   1. As Edge Functions chamadas pelo próprio banco (enviar-push e mp-devolver) passam a exigir um
--      segredo, sorteado aqui e guardado no cofre. Ninguém de fora consegue mais acioná-las.
--   2. Assinatura dos avisos do Mercado Pago: a chave secreta é salva pelo admin no painel e a função
--      mp-webhook recusa avisos sem assinatura válida. Sem chave salva, nada muda.
--   3. Pontos: visitante sem login conseguia ler o saldo de qualquer pessoa pelo id.
--   4. As 4 views públicas deixam de ignorar as regras de acesso por conta própria.

-- ---------------------------------------------------------------------------------------------
-- 1. Segredo entre o banco e as Edge Functions
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if private.secret_get('functions_secret') is null then
    perform private.secret_put('functions_secret', encode(extensions.gen_random_bytes(32), 'hex'));
  end if;
end $$;

-- Só o banco chama: põe o segredo no cabeçalho. O pg_net envia depois do commit.
create or replace function private.call_function(p_name text, p_body jsonb)
returns void language plpgsql set search_path = public as $$
begin
  perform net.http_post(
    url := private.functions_url() || '/' || p_name,
    body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-tesourinha-secret', private.secret_get('functions_secret'))
  );
end $$;
revoke all on function private.call_function(text, jsonb) from public;

-- A Edge Function pergunta se o segredo recebido confere (só service role).
create or replace function public.check_function_secret(p_secret text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(length(p_secret) >= 32 and p_secret = private.secret_get('functions_secret'), false)
$$;
revoke execute on function public.check_function_secret(text) from public, anon, authenticated;
grant execute on function public.check_function_secret(text) to service_role;

create or replace function public.on_notification_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.push_tokens t where t.user_id = new.user_id and t.app = new.app) then
    perform private.call_function('enviar-push', jsonb_build_object('id', new.id));
  end if;
  return new;
end $$;
revoke execute on function public.on_notification_push() from public, anon, authenticated;

create or replace function public.call_booking_refund()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.refund_status = 'pendente' and old.refund_status is distinct from 'pendente' then
    perform private.call_function('mp-devolver', jsonb_build_object('booking_id', new.id));
  end if;
  return new;
end $$;
revoke execute on function public.call_booking_refund() from public, anon, authenticated;

create or replace function public.retry_pending_refunds()
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id from public.bookings
     where (refund_status = 'falhou' and refund_attempts < 6)
        or (refund_status = 'pendente' and cancelled_at < now() - interval '10 minutes')
     limit 50
  loop
    perform private.call_function('mp-devolver', jsonb_build_object('booking_id', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.retry_pending_refunds() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Assinatura dos avisos do Mercado Pago
-- ---------------------------------------------------------------------------------------------
alter table public.payment_settings add column mp_webhook_secret_set_at timestamptz;

-- Texto vazio remove a chave (volta a aceitar avisos sem assinatura).
create or replace function public.admin_save_webhook_secret(p_secret text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v text := trim(coalesce(p_secret, ''));
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  if v <> '' and v !~ '^[A-Za-z0-9_-]{32,128}$' then
    raise exception 'Assinatura secreta inválida: confira se copiou o valor inteiro.';
  end if;
  perform private.secret_put('mp_webhook_secret', v);
  update public.payment_settings
     set mp_webhook_secret_set_at = case when v = '' then null else now() end, updated_at = now()
   where id = 1;
end $$;
revoke execute on function public.admin_save_webhook_secret(text) from public, anon;
grant execute on function public.admin_save_webhook_secret(text) to authenticated;

create or replace function public.mp_webhook_secret()
returns text language sql stable security definer set search_path = public as $$
  select private.secret_get('mp_webhook_secret')
$$;
revoke execute on function public.mp_webhook_secret() from public, anon, authenticated;
grant execute on function public.mp_webhook_secret() to service_role;

-- Último aviso aceito e último recusado, para o admin perceber uma chave errada.
create table private.mp_webhook_log (
  id smallint primary key default 1 check (id = 1),
  accepted_at timestamptz,
  rejected_at timestamptz
);
insert into private.mp_webhook_log (id) values (1);

create or replace function public.mp_webhook_seen(p_ok boolean)
returns void language sql security definer set search_path = public as $$
  update private.mp_webhook_log
     set accepted_at = case when p_ok then now() else accepted_at end,
         rejected_at = case when p_ok then rejected_at else now() end
   where id = 1
$$;
revoke execute on function public.mp_webhook_seen(boolean) from public, anon, authenticated;
grant execute on function public.mp_webhook_seen(boolean) to service_role;

create or replace function public.admin_webhook_status()
returns table (accepted_at timestamptz, rejected_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  return query select l.accepted_at, l.rejected_at from private.mp_webhook_log l where l.id = 1;
end $$;
revoke execute on function public.admin_webhook_status() from public, anon;
grant execute on function public.admin_webhook_status() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Pontos: a comparação com auth.uid() vazio não barrava quem não tem login
-- ---------------------------------------------------------------------------------------------
create or replace function public.points_summary(p_user uuid default auth.uid())
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_spent int;
  v_balance int := 0;
  v_year int;
  v_expiring int := 0;
  r record;
  v_use int;
  v_left int;
  v_level text;
  v_next int;
begin
  if p_user is null or (p_user is distinct from auth.uid() and not public.is_admin()) then
    raise exception 'Sem acesso';
  end if;
  select coalesce(-sum(delta), 0) into v_spent from public.points_ledger where user_id = p_user and delta < 0;
  for r in select delta, expires_at from public.points_ledger where user_id = p_user and delta > 0 order by created_at loop
    v_use := least(r.delta, v_spent);
    v_spent := v_spent - v_use;
    v_left := r.delta - v_use;
    if r.expires_at is null or r.expires_at > now() then
      v_balance := v_balance + v_left;
      if r.expires_at is not null and r.expires_at <= now() + interval '30 days' then
        v_expiring := v_expiring + v_left;
      end if;
    end if;
  end loop;
  select coalesce(sum(delta), 0) into v_year from public.points_ledger
   where user_id = p_user and delta > 0 and created_at > now() - interval '12 months';
  v_level := case when v_year >= 1500 then 'Ouro' when v_year >= 500 then 'Prata' else 'Bronze' end;
  v_next := case when v_year >= 1500 then null when v_year >= 500 then 1500 else 500 end;
  return json_build_object('balance', v_balance, 'year_points', v_year, 'level', v_level,
    'next_level_at', v_next, 'expiring_30d', v_expiring);
end $$;
revoke execute on function public.points_summary(uuid) from public, anon;
grant execute on function public.points_summary(uuid) to authenticated;
revoke execute on function public.is_pro_buyer(uuid) from public, anon;
grant execute on function public.is_pro_buyer(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Views com as regras de acesso de quem consulta
-- ---------------------------------------------------------------------------------------------
-- Os apps continuam lendo as mesmas views, com as mesmas colunas. O dado que precisa atravessar as
-- regras de acesso (horário ocupado, sem dizer de quem) sai de funções no schema "leitura", que não
-- é publicado na API. Aproveita para não expor profissional não aprovado nem curso não publicado.
create schema leitura;
revoke all on schema leitura from public;
grant usage on schema leitura to anon, authenticated, service_role;

create function leitura.horarios_ocupados()
returns table (professional_id uuid, starts_at timestamptz, duration_min int)
language sql stable security definer set search_path = public as $$
  select b.professional_id, b.starts_at, coalesce(b.duration_min, s.duration_min)
    from public.bookings b
    join public.services s on s.id = b.service_id
    join public.professionals p on p.id = b.professional_id
   where b.status = 'confirmado' and b.starts_at >= now() - interval '1 day'
     and ((p.active and p.status = 'aprovado') or p.profile_id = auth.uid() or public.is_admin())
$$;

create function leitura.folgas()
returns table (professional_id uuid, day date)
language sql stable security definer set search_path = public as $$
  select t.professional_id, t.day
    from public.time_off t
    join public.professionals p on p.id = t.professional_id
   where t.day >= current_date
     and ((p.active and p.status = 'aprovado') or p.profile_id = auth.uid() or public.is_admin())
$$;

create function leitura.vagas_ocupadas()
returns table (course_id uuid, taken int)
language sql stable security definer set search_path = public as $$
  select c.id, count(e.id) filter (where e.status in ('inscrito', 'concluído'))::int
    from public.courses c
    left join public.enrollments e on e.course_id = c.id
   where c.published or public.is_admin()
   group by c.id
$$;

-- Aulas do aluno logado, sem o código da chamada.
create function leitura.minhas_aulas()
returns table (id uuid, course_id uuid, title text, starts_at timestamptz, ends_at timestamptz, room text, teacher text, present boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.course_id, c.title, c.starts_at, c.ends_at, c.room, c.teacher,
         exists (select 1 from public.attendance a where a.class_id = c.id and a.user_id = auth.uid())
    from public.course_classes c
   where exists (
     select 1 from public.enrollments e
      where e.course_id = c.course_id and e.user_id = auth.uid() and e.status in ('inscrito', 'concluído'))
$$;

revoke execute on all functions in schema leitura from public, anon;
grant execute on all functions in schema leitura to authenticated, service_role;
grant execute on function leitura.horarios_ocupados(), leitura.folgas(), leitura.vagas_ocupadas() to anon;

create or replace view public.professional_busy_slots with (security_invoker = true) as
  select professional_id, starts_at, duration_min from leitura.horarios_ocupados();
create or replace view public.professional_days_off with (security_invoker = true) as
  select professional_id, day from leitura.folgas();
create or replace view public.course_enrollment_counts with (security_invoker = true) as
  select course_id, taken from leitura.vagas_ocupadas();
create or replace view public.my_course_classes with (security_invoker = true) as
  select id, course_id, title, starts_at, ends_at, room, teacher, present from leitura.minhas_aulas();


-- ======== 0026_domicilio.sql ========
-- Atendimento a domicílio (Fase 2).
--  1. Cada serviço diz onde acontece: no local, a domicílio ou os dois.
--  2. O profissional define ponto de partida, raio, taxa de deslocamento (fixa ou por km) e tempo de trajeto.
--  3. O cliente guarda endereços; a posição no mapa vem do CEP, consultado pelo servidor (função "cep").
--  4. Na reserva, o banco confere o raio, calcula a taxa e bloqueia o trajeto antes e depois.
--  5. O profissional só vê o endereço completo com a reserva garantida, e só até 2 dias depois.
--  6. A comissão não vale sobre a taxa de deslocamento, a menos que o admin ligue a opção.
-- A taxa de deslocamento entra no preço do agendamento: sinal, devolução e extrato seguem a mesma
-- conta de sempre, e bookings.travel_fee mostra quanto do preço é deslocamento.

-- ---------------------------------------------------------------------------------------------
-- 1. CEPs já consultados (posição no mapa decidida pelo servidor, nunca pelo app)
-- ---------------------------------------------------------------------------------------------
create table private.ceps (
  cep text primary key check (cep ~ '^\d{8}$'),
  street text,
  neighborhood text,
  city text not null,
  state text not null check (state ~ '^[A-Z]{2}$'),
  lat double precision not null check (lat between -34 and 6),
  lng double precision not null check (lng between -75 and -28),
  created_at timestamptz not null default now()
);

create function public.cep_get(p_cep text)
returns table (cep text, street text, neighborhood text, city text, state text)
language sql stable security definer set search_path = public as $$
  select c.cep, c.street, c.neighborhood, c.city, c.state from private.ceps c where c.cep = p_cep
$$;

create function public.cep_save(p_cep text, p_street text, p_neighborhood text, p_city text, p_state text,
                                p_lat double precision, p_lng double precision)
returns void language sql security definer set search_path = public as $$
  insert into private.ceps (cep, street, neighborhood, city, state, lat, lng)
  values (p_cep, nullif(trim(p_street), ''), nullif(trim(p_neighborhood), ''), trim(p_city), upper(trim(p_state)), p_lat, p_lng)
  on conflict (cep) do nothing
$$;
revoke execute on function public.cep_get(text) from public, anon, authenticated;
revoke execute on function public.cep_save(text, text, text, text, text, double precision, double precision) from public, anon, authenticated;
grant execute on function public.cep_get(text) to service_role;
grant execute on function public.cep_save(text, text, text, text, text, double precision, double precision) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Onde o serviço acontece e configuração do profissional
-- ---------------------------------------------------------------------------------------------
alter table public.professional_services
  add column place text not null default 'local' check (place in ('local', 'domicilio', 'ambos'));

-- Visível no catálogo: o app só oferece domicílio de quem ligou a opção.
alter table public.professionals add column home_service boolean not null default false;

-- Fora de public.professionals porque aquela tabela é pública e o ponto de partida pode ser a casa dele.
create table public.home_service_settings (
  professional_id uuid primary key references public.professionals (id) on delete cascade,
  cep text not null,
  area text not null,
  lat double precision not null,
  lng double precision not null,
  radius_km int not null check (radius_km between 1 and 100),
  fee_mode text not null check (fee_mode in ('fixa', 'km')),
  fee numeric(10, 2) not null check (fee >= 0 and fee <= case when fee_mode = 'km' then 20 else 200 end),
  travel_min int not null check (travel_min between 0 and 180),
  updated_at timestamptz not null default now()
);
alter table public.home_service_settings enable row level security;
create policy "profissional vê o próprio domicílio; admin vê todos" on public.home_service_settings for select
  using (professional_id = (select public.my_professional_id()) or (select public.is_admin()));
revoke insert, update, delete on public.home_service_settings from anon, authenticated;

create function public.save_home_service(p_enabled boolean, p_cep text, p_radius_km int, p_fee_mode text, p_fee numeric, p_travel_min int)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pro uuid := public.my_professional_id();
  c record;
begin
  if v_pro is null then
    raise exception 'Só profissionais configuram o atendimento a domicílio';
  end if;
  if not coalesce(p_enabled, false) then
    update public.professionals set home_service = false where id = v_pro;
    return;
  end if;
  select * into c from private.ceps where cep = regexp_replace(coalesce(p_cep, ''), '\D', '', 'g');
  if not found then
    raise exception 'Busque o CEP do seu ponto de partida antes de salvar';
  end if;
  if p_radius_km is null or p_radius_km not between 1 and 100 then
    raise exception 'Escolha um raio entre 1 e 100 km';
  end if;
  if p_fee_mode is null or p_fee_mode not in ('fixa', 'km') then
    raise exception 'Escolha taxa fixa ou por km';
  end if;
  if p_fee is null or p_fee < 0 or p_fee > (case when p_fee_mode = 'km' then 20 else 200 end) then
    raise exception 'A taxa vai até R$ 200 (fixa) ou R$ 20 por km';
  end if;
  if p_travel_min is null or p_travel_min not between 0 and 180 then
    raise exception 'O tempo de trajeto vai de 0 a 180 minutos';
  end if;
  insert into public.home_service_settings (professional_id, cep, area, lat, lng, radius_km, fee_mode, fee, travel_min)
  values (v_pro, c.cep, concat_ws(', ', c.neighborhood, c.city), c.lat, c.lng, p_radius_km, p_fee_mode, round(p_fee, 2), p_travel_min)
  on conflict (professional_id) do update
    set cep = excluded.cep, area = excluded.area, lat = excluded.lat, lng = excluded.lng, radius_km = excluded.radius_km,
        fee_mode = excluded.fee_mode, fee = excluded.fee, travel_min = excluded.travel_min, updated_at = now();
  update public.professionals set home_service = true where id = v_pro;
end $$;
revoke execute on function public.save_home_service(boolean, text, int, text, numeric, int) from public, anon;
grant execute on function public.save_home_service(boolean, text, int, text, numeric, int) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Endereços do cliente
-- ---------------------------------------------------------------------------------------------
create table public.client_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null default 'Casa',
  cep text not null,
  street text not null,
  number text not null,
  complement text,
  neighborhood text not null default '',
  city text not null,
  state text not null,
  reference text,
  lat double precision not null,
  lng double precision not null,
  created_at timestamptz not null default now()
);
create index client_addresses_user_idx on public.client_addresses (user_id);
alter table public.client_addresses enable row level security;
create policy "ver meus endereços" on public.client_addresses for select using (user_id = (select auth.uid()));
create policy "apagar meus endereços" on public.client_addresses for delete using (user_id = (select auth.uid()));
revoke insert, update on public.client_addresses from anon, authenticated;

-- Rua e bairro digitados só valem em CEP geral (cidade com um CEP só); nos demais, vale o que veio do CEP.
create function public.save_my_address(p_label text, p_cep text, p_street text, p_number text, p_complement text,
                                       p_neighborhood text, p_reference text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_street text;
  c record;
begin
  if v_uid is null then
    raise exception 'Entre na sua conta';
  end if;
  select * into c from private.ceps where cep = regexp_replace(coalesce(p_cep, ''), '\D', '', 'g');
  if not found then
    raise exception 'Busque o CEP antes de salvar o endereço';
  end if;
  v_street := coalesce(c.street, nullif(trim(p_street), ''));
  if v_street is null then
    raise exception 'Informe a rua';
  end if;
  if nullif(trim(p_number), '') is null then
    raise exception 'Informe o número (ou "s/n")';
  end if;
  if greatest(length(p_label), length(p_number)) > 40
     or greatest(length(p_street), length(p_complement), length(p_neighborhood), length(p_reference)) > 200 then
    raise exception 'Endereço longo demais';
  end if;
  if (select count(*) from public.client_addresses where user_id = v_uid) >= 10 then
    raise exception 'Você já tem 10 endereços. Apague um para cadastrar outro.';
  end if;
  insert into public.client_addresses (user_id, label, cep, street, number, complement, neighborhood, city, state, reference, lat, lng)
  values (v_uid, coalesce(nullif(trim(p_label), ''), 'Casa'), c.cep, v_street, trim(p_number), nullif(trim(p_complement), ''),
          coalesce(c.neighborhood, nullif(trim(p_neighborhood), ''), ''), c.city, c.state, nullif(trim(p_reference), ''), c.lat, c.lng)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.save_my_address(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_my_address(text, text, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Raio e taxa
-- ---------------------------------------------------------------------------------------------
-- Linha reta entre os dois CEPs, arredondada para cima (mínimo 1 km): conta simples de explicar
-- e que não entrega ao cliente a posição exata do ponto de partida.
create function private.home_quote(p_professional uuid, p_lat double precision, p_lng double precision)
returns table (distance_km int, radius_km int, fee numeric, travel_min int)
language sql stable security definer set search_path = public as $$
  select d.km, s.radius_km, case when s.fee_mode = 'km' then round(s.fee * d.km, 2) else s.fee end, s.travel_min
    from public.home_service_settings s
    join public.professionals p on p.id = s.professional_id and p.home_service and p.active and p.status = 'aprovado'
    cross join lateral (
      select greatest(1, ceil(2 * 6371 * asin(least(1, sqrt(
               power(sin(radians(p_lat - s.lat) / 2), 2)
               + cos(radians(s.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - s.lng) / 2), 2))))))::int as km
    ) d
   where s.professional_id = p_professional
$$;
revoke execute on function private.home_quote(uuid, double precision, double precision) from public, anon, authenticated;

-- App do cliente: este profissional vai até este endereço meu? Por quanto?
create function public.home_service_quote(p_professional uuid, p_address uuid)
returns table (available boolean, distance_km int, fee numeric, travel_min int)
language sql stable security definer set search_path = public as $$
  select q.distance_km <= q.radius_km, q.distance_km, q.fee, q.travel_min
    from public.client_addresses a
    cross join lateral private.home_quote(p_professional, a.lat, a.lng) q
   where a.id = p_address and a.user_id = auth.uid()
$$;
revoke execute on function public.home_service_quote(uuid, uuid) from public, anon;
grant execute on function public.home_service_quote(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Reserva
-- ---------------------------------------------------------------------------------------------
alter table public.bookings
  add column place text not null default 'local' check (place in ('local', 'domicilio')),
  add column address_id uuid,                              -- sem chave estrangeira: o cliente pode apagar o endereço depois
  add column travel_fee numeric(10, 2),                    -- parte do preço que é deslocamento
  add column travel_min int not null default 0 check (travel_min between 0 and 180),
  add column distance_km int,
  add column home_area text;                               -- bairro e cidade, visíveis ao profissional desde a reserva

-- Cópia do endereço no momento da reserva.
create table public.booking_addresses (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  cep text not null,
  street text not null,
  number text not null,
  complement text,
  neighborhood text not null,
  city text not null,
  state text not null,
  reference text
);
alter table public.booking_addresses enable row level security;
create policy "endereço do atendimento" on public.booking_addresses for select using (
  (select public.is_admin())
  or exists (
    select 1 from public.bookings b
     where b.id = booking_id
       and (b.user_id = (select auth.uid())
            or (b.professional_id = (select public.my_professional_id())
                and b.status in ('confirmado', 'concluido')
                and (b.payment_method = 'local' or b.payment_status = 'aprovado')
                and b.starts_at > now() - interval '2 days')))
);
revoke insert, update, delete on public.booking_addresses from anon, authenticated;

-- Substitui a versão da 0017: confere onde é o atendimento, soma o deslocamento e bloqueia o trajeto.
create or replace function public.guard_booking_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_price numeric;
  v_dur int;
  v_place text;
  a record;
  q record;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.source = 'encaixe' and new.professional_id = public.my_professional_id() then
    new.place := 'local';
    new.address_id := null;
    new.travel_fee := null;
    new.travel_min := 0;
    new.distance_km := null;
    new.home_area := null;
    return new;
  end if;

  if not exists (
    select 1 from public.professionals p
     where p.id = new.professional_id and p.active and p.status = 'aprovado'
  ) then
    raise exception 'Profissional indisponível';
  end if;

  select coalesce(ps.price, s.price_from), coalesce(ps.duration_min, s.duration_min), coalesce(ps.place, 'local')
    into v_price, v_dur, v_place
    from public.services s
    left join public.professional_services ps
      on ps.service_id = s.id and ps.professional_id = new.professional_id
   where s.id = new.service_id and s.active;
  if v_dur is null then
    raise exception 'Serviço indisponível';
  end if;

  if new.starts_at <= now() then
    raise exception 'Escolha um horário futuro';
  end if;

  new.place       := coalesce(new.place, 'local');
  new.travel_fee  := null;
  new.travel_min  := 0;
  new.distance_km := null;
  new.home_area   := null;
  if new.place = 'domicilio' then
    if v_place = 'local' then
      raise exception 'Este serviço não é feito a domicílio';
    end if;
    select * into a from public.client_addresses where id = new.address_id and user_id = auth.uid();
    if not found then
      raise exception 'Escolha o endereço do atendimento';
    end if;
    select * into q from private.home_quote(new.professional_id, a.lat, a.lng);
    if not found then
      raise exception 'Este profissional não está atendendo a domicílio';
    end if;
    if q.distance_km > q.radius_km then
      raise exception 'Este endereço fica fora da área atendida por este profissional';
    end if;
    new.travel_fee  := q.fee;
    new.travel_min  := q.travel_min;
    new.distance_km := q.distance_km;
    new.home_area   := concat_ws(', ', nullif(a.neighborhood, ''), a.city);
    v_price := v_price + q.fee;
  else
    if v_place = 'domicilio' then
      raise exception 'Este serviço é feito só a domicílio';
    end if;
    new.address_id := null;
  end if;

  new.user_id          := auth.uid();
  new.source           := 'app';
  new.status           := 'confirmado';
  new.price            := v_price;
  new.duration_min     := v_dur;
  new.client_name      := null;
  new.client_phone     := null;
  new.reminder_sent_at := null;
  new.created_at       := now();

  -- Trava curta por profissional: dois clientes não pegam o mesmo intervalo ao mesmo tempo.
  perform pg_advisory_xact_lock(hashtext('booking:' || new.professional_id::text));
  if exists (
    select 1
      from public.bookings b
      left join public.services s on s.id = b.service_id
     where b.professional_id = new.professional_id
       and b.status = 'confirmado'
       and tstzrange(b.starts_at - make_interval(mins => b.travel_min),
                     b.starts_at + make_interval(mins => coalesce(b.duration_min, s.duration_min, 0) + b.travel_min))
           && tstzrange(new.starts_at - make_interval(mins => new.travel_min),
                        new.starts_at + make_interval(mins => v_dur + new.travel_min))
  ) then
    -- Mesmo código do índice bookings_no_double_booking: o app já mostra a mensagem certa.
    raise exception 'Este horário acabou de ser reservado. Escolha outro.' using errcode = '23505';
  end if;

  return new;
end $$;
revoke execute on function public.guard_booking_insert() from public, anon, authenticated;

create function public.copy_booking_address()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.booking_addresses (booking_id, cep, street, number, complement, neighborhood, city, state, reference)
  select new.id, a.cep, a.street, a.number, a.complement, a.neighborhood, a.city, a.state, a.reference
    from public.client_addresses a
   where a.id = new.address_id and a.user_id = new.user_id;
  return new;
end $$;
revoke execute on function public.copy_booking_address() from public, anon, authenticated;
create trigger bookings_copy_address
  after insert on public.bookings
  for each row when (new.place = 'domicilio' and new.address_id is not null)
  execute function public.copy_booking_address();

-- Depois da reserva, local e deslocamento não mudam pela API (nem pelo profissional, nem pelo admin).
create function public.guard_booking_place()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and (new.place, new.address_id, new.travel_fee, new.travel_min, new.distance_km, new.home_area, new.commission_on_travel)
         is distinct from (old.place, old.address_id, old.travel_fee, old.travel_min, old.distance_km, old.home_area, old.commission_on_travel) then
    raise exception 'O local do atendimento fica gravado na reserva e não pode ser alterado';
  end if;
  return new;
end $$;
revoke execute on function public.guard_booking_place() from public, anon, authenticated;
create trigger bookings_guard_place
  before update on public.bookings
  for each row execute function public.guard_booking_place();

-- Agenda ocupada (0025): o trajeto conta como ocupado, sem dizer que é um atendimento a domicílio.
create or replace function leitura.horarios_ocupados()
returns table (professional_id uuid, starts_at timestamptz, duration_min int)
language sql stable security definer set search_path = public as $$
  select b.professional_id, b.starts_at - make_interval(mins => b.travel_min),
         coalesce(b.duration_min, s.duration_min) + 2 * b.travel_min
    from public.bookings b
    join public.services s on s.id = b.service_id
    join public.professionals p on p.id = b.professional_id
   where b.status = 'confirmado' and b.starts_at >= now() - interval '1 day'
     and ((p.active and p.status = 'aprovado') or p.profile_id = auth.uid() or public.is_admin())
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Exclusão de conta (0010): apaga também o ponto de partida do profissional
-- ---------------------------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Entre na sua conta para excluí-la';
  end if;
  delete from public.home_service_settings
   where professional_id in (select id from public.professionals where profile_id = v_uid);
  update public.professionals
     set active = false, home_service = false, phone = null, avatar_url = null, bio = ''
   where profile_id = v_uid;
  delete from auth.users where id = v_uid;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. Avisos (0021): dizem quando o atendimento é a domicílio
-- ---------------------------------------------------------------------------------------------
create or replace function public.on_booking_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro record;
  v_service text;
  v_client text;
  v_when text := public.fmt_br(new.starts_at);
  v_money text := '';
begin
  select p.id, p.name, p.profile_id into v_pro from public.professionals p where p.id = new.professional_id;
  select s.name into v_service from public.services s where s.id = new.service_id;
  if new.place = 'domicilio' then
    v_service := v_service || ' a domicílio';
  end if;
  select coalesce(pr.full_name, new.client_name, 'Cliente') into v_client
    from (select 1) x left join public.profiles pr on pr.id = new.user_id;

  if tg_op = 'INSERT' then
    -- Encaixe é lançado pelo próprio profissional: não precisa avisar ninguém.
    if new.source = 'app' then
      perform public.notify_user(v_pro.profile_id, 'pro', 'novo_agendamento', 'Novo agendamento',
        format('%s marcou %s para %s.', v_client, v_service, v_when), '/appointment/' || new.id);
      perform public.notify_user(new.user_id, 'cliente', 'confirmado', 'Agendamento confirmado',
        format('%s com %s, %s.', v_service, v_pro.name, v_when), '/bookings');
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status in ('cancelado', 'nao_compareceu') then
      if coalesce(new.retained_amount, 0) > 0 then
        v_money := format(' O sinal de %s fica com o profissional.', public.fmt_brl(new.retained_amount));
      end if;
      if coalesce(new.refund_amount, 0) > 0 then
        v_money := v_money || format(' Vamos devolver %s pelo Mercado Pago.', public.fmt_brl(new.refund_amount));
      end if;
    end if;

    if new.status = 'cancelado' then
      if new.cancelled_by = 'sistema' and new.payment_status in ('pendente', 'recusado') then
        perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Reserva não concluída',
          format('%s com %s, %s, foi liberado porque o pagamento não foi concluído a tempo.', v_service, v_pro.name, v_when), '/bookings');
        perform public.notify_user(v_pro.profile_id, 'pro', 'cancelado', 'Horário liberado',
          format('%s não concluiu o pagamento de %s de %s. O horário voltou a ficar livre.', v_client, v_service, v_when), '/appointment/' || new.id);
      elsif new.cancelled_by = 'cliente' then
        perform public.notify_user(v_pro.profile_id, 'pro', 'cancelado', 'Agendamento cancelado',
          format('%s cancelou %s de %s.%s', v_client, v_service, v_when,
                 case when coalesce(new.retained_amount, 0) > 0
                      then format(' Você fica com o sinal de %s.', public.fmt_brl(new.retained_amount)) else '' end),
          '/appointment/' || new.id);
        if v_money <> '' then
          perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Cancelamento registrado',
            format('%s com %s, %s, foi cancelado.%s', v_service, v_pro.name, v_when, v_money), '/bookings');
        end if;
      else
        perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Agendamento cancelado',
          format('%s com %s, %s, foi cancelado.%s Que tal escolher outro horário?', v_service, v_pro.name, v_when, v_money), '/bookings');
      end if;
    elsif new.status = 'nao_compareceu' then
      perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Falta registrada',
        format('%s marcou falta em %s de %s.%s', v_pro.name, v_service, v_when, v_money), '/bookings');
    elsif new.status = 'concluido' then
      perform public.notify_user(new.user_id, 'cliente', 'concluido', 'Como foi seu atendimento?',
        format('Conte como foi %s com %s. Sua avaliação ajuda outros clientes.', v_service, v_pro.name), '/bookings');
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.on_booking_notify() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 8. Comissão sobre o deslocamento: desligada por padrão, o admin liga em Comissões
-- ---------------------------------------------------------------------------------------------
alter table public.payment_settings add column commission_on_travel boolean not null default false;

create function public.commission_on_travel()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select s.commission_on_travel from public.payment_settings s where s.id = 1), false)
$$;
revoke execute on function public.commission_on_travel() from public, anon;
grant execute on function public.commission_on_travel() to authenticated;

-- Quem atende a domicílio é avisado na hora; a mudança só vale para reservas novas.
create function public.admin_save_commission_on_travel(p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  p record;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  if p_on is null then
    raise exception 'Escolha ligar ou desligar';
  end if;
  if p_on = public.commission_on_travel() then
    return;
  end if;
  update public.payment_settings set commission_on_travel = p_on, updated_at = now() where id = 1;
  for p in select profile_id from public.professionals
            where home_service and active and status = 'aprovado' and profile_id is not null loop
    perform public.notify_user(p.profile_id, 'pro', 'comissao', 'Comissão no atendimento a domicílio',
      case when p_on then 'Nas novas reservas a domicílio, a comissão Tesourinha passa a valer também sobre a taxa de deslocamento.'
           else 'Nas novas reservas a domicílio, a taxa de deslocamento fica inteira com você, sem comissão Tesourinha.' end
      || ' Reservas já feitas não mudam.', '/commission');
  end loop;
end $$;
revoke execute on function public.admin_save_commission_on_travel(boolean) from public, anon;
grant execute on function public.admin_save_commission_on_travel(boolean) to authenticated;

-- Gravado na reserva, como o percentual: mudar a opção não mexe em agendamentos já feitos.
alter table public.bookings add column commission_on_travel boolean not null default false;
alter table public.bookings alter column commission_amount set expression as (
  round(case
          when commission_cap is null
            then (coalesce(price, 0) - case when commission_on_travel then 0 else coalesce(travel_fee, 0) end) * commission_percent / 100
          else least((coalesce(price, 0) - case when commission_on_travel then 0 else coalesce(travel_fee, 0) end) * commission_percent / 100, commission_cap)
        end, 2));

-- Substitui a versão da 0019.
create or replace function public.set_booking_commission()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  new.commission_rule_id   := null;
  new.commission_rule_name := null;
  new.commission_percent   := null;
  new.commission_cap       := null;
  new.commission_on_travel := new.place = 'domicilio' and public.commission_on_travel();
  if new.source is distinct from 'app' then
    return new;
  end if;
  select * into r from public.commission_rule_for(new.professional_id, new.service_id, now());
  if found then
    new.commission_rule_id   := r.rule_id;
    new.commission_rule_name := r.rule_name;
    new.commission_percent   := r.percent;
    new.commission_cap       := r.max_amount;
  else
    new.commission_rule_name := 'Sem regra cadastrada';
    new.commission_percent   := 0;
  end if;
  return new;
end $$;
revoke execute on function public.set_booking_commission() from public, anon, authenticated;

-- Substitui a versão da 0021: o sinal mínimo cobre a comissão, com a mesma base.
create or replace function public.set_booking_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o record;
  v_plan text := new.payment_plan;
  v_comm numeric;
  v_base numeric;
  v_pct numeric;
  v_hours int;
begin
  new.payment_status    := 'pendente';
  new.payment_ref       := null;
  new.payment_url       := null;
  new.paid_at           := null;
  new.paid_amount       := null;
  new.payment_plan      := null;
  new.deposit_amount    := null;
  new.charge_amount     := null;
  new.free_cancel_until := null;
  new.cancelled_by      := null;
  new.cancelled_at      := null;
  new.retained_amount   := null;
  new.refund_amount     := null;
  new.refund_status     := null;
  new.refund_ref        := null;
  new.refund_error      := null;
  new.refund_attempts   := 0;
  new.refunded_at       := null;
  if new.source is distinct from 'app' then
    new.payment_method := 'local';
    return new;
  end if;

  select free_cancel_hours into v_hours from public.payment_settings where id = 1;
  new.free_cancel_until := new.starts_at - make_interval(hours => coalesce(v_hours, 24));

  new.payment_method := coalesce(new.payment_method, 'local');
  if coalesce(new.price, 0) <= 0 then
    new.payment_method := 'local';   -- nada a pagar pelo app
    return new;
  end if;
  select * into o from public.booking_payment_options(new.professional_id);
  if new.payment_method = 'mercadopago' and not o.online then
    raise exception 'Este profissional ainda não recebe pelo app. Escolha pagar no local.';
  end if;
  if new.payment_method = 'local' and not o.pay_local then
    if o.prepay_mode = 'nenhum' then
      raise exception 'Este profissional recebe pelo app. Escolha pagar agora com Pix ou cartão.';
    end if;
    raise exception 'Este profissional pede pagamento na reserva. Escolha pagar pelo app.';
  end if;
  if new.payment_method = 'local' then
    return new;
  end if;

  v_plan := coalesce(v_plan, 'total');
  if v_plan = 'sinal' and o.prepay_mode <> 'sinal' then
    raise exception 'Este profissional não trabalha com sinal. Escolha pagar o valor total.';
  end if;

  -- commission_amount é coluna calculada e ainda vem vazia aqui: mesma conta da coluna.
  v_base := new.price - case when new.commission_on_travel then 0 else coalesce(new.travel_fee, 0) end;
  v_comm := round(case when new.commission_cap is null then v_base * coalesce(new.commission_percent, 0) / 100
                       else least(v_base * coalesce(new.commission_percent, 0) / 100, new.commission_cap) end, 2);
  v_pct := coalesce(o.deposit_percent, 0);
  new.payment_plan   := v_plan;
  new.deposit_amount := least(new.price, greatest(round(new.price * v_pct / 100, 2), v_comm));
  new.charge_amount  := case when v_plan = 'sinal' then new.deposit_amount else new.price end;
  return new;
end $$;
revoke execute on function public.set_booking_payment() from public, anon, authenticated;


-- ======== 0027_ajustes_pet_show.sql ========
-- Ajustes do app e Pet Show (Fase 4).
--  1. app_settings: opções que o admin muda na tela Ajustes (áreas ligadas, contatos, termos, critérios).
--  2. Pet Show usa o mesmo agendamento, com a ficha do pet: preço e duração por porte e pelagem.
--  3. Na reserva, o banco confere dono do pet, termo aceito, porte atendido e vacinas, e soma o preço.
--  4. Leva e traz: o profissional busca e devolve o pet, com o mesmo raio e a mesma taxa do domicílio.
--  5. No dia: etapas do atendimento, correção de porte aprovada pelo tutor e boletim com fotos.
--  6. Lembretes de vacina e de banho.

-- ---------------------------------------------------------------------------------------------
-- 1. Ajustes
-- ---------------------------------------------------------------------------------------------
create table public.app_settings (
  id int primary key default 1 check (id = 1),
  pet_area text not null default 'ligada' check (pet_area in ('ligada', 'em_breve', 'desligada')),
  prive_area text not null default 'ligada' check (prive_area in ('ligada', 'em_breve', 'desligada')),
  support_whatsapp text check (support_whatsapp ~ '^\d{10,11}$'),
  support_email text check (support_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Pet Show
  pet_term text not null check (length(trim(pet_term)) between 50 and 8000),
  pet_term_version int not null default 1,
  pet_vaccine_reminder_days int not null default 15 check (pet_vaccine_reminder_days between 1 and 90),
  -- Tesourinha Privé (usados pela 0028)
  concierge_whatsapp text check (concierge_whatsapp ~ '^\d{10,11}$'),
  concierge_hours text check (length(concierge_hours) <= 120),
  prive_open_booking boolean not null default false,
  prive_pro_min_rating numeric(2, 1) not null default 4.8 check (prive_pro_min_rating between 1 and 5),
  prive_pro_min_bookings int not null default 30 check (prive_pro_min_bookings between 0 and 1000),
  prive_pro_max_cancel numeric(4, 1) not null default 5 check (prive_pro_max_cancel between 0 and 100),
  prive_grace_days int not null default 30 check (prive_grace_days between 1 and 180),
  prive_client_min_spent numeric(10, 2) default 3000 check (prive_client_min_spent > 0), -- vazio: não vale
  prive_client_top_level boolean not null default true,
  prive_invites_per_member int not null default 3 check (prive_invites_per_member between 0 and 50),
  prive_guarantee_days int not null default 7 check (prive_guarantee_days between 0 and 60),
  prive_nda text not null check (length(trim(prive_nda)) between 50 and 8000),
  prive_nda_version int not null default 1,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id, pet_term, prive_nda) values (1,
'1. As informações da ficha do pet (saúde, alergias, temperamento e vacinas) são verdadeiras e estão atualizadas.
2. Vou avisar o profissional sobre doenças, cirurgias recentes, gestação, uso de remédios, idade avançada ou comportamento agressivo.
3. Sei que alguns pets se estressam no banho e na tosa. O profissional pode parar o atendimento para proteger o animal, e cobra só o que foi feito.
4. Nós, pulgas ou problemas de pele encontrados no atendimento podem exigir outro cuidado. Qualquer mudança de preço precisa da minha aprovação no app.
5. Em emergência, autorizo levar o pet ao veterinário mais próximo. O profissional me avisa na hora, pelo telefone do meu cadastro.
6. O profissional responde pelos danos que causar ao pet durante o atendimento, como prevê o Código de Defesa do Consumidor.',
'1. Não divulgo quem são os clientes Privé que atendo, nem onde moram, o que conversam ou quais serviços fazem.
2. Não publico fotos, vídeos ou comentários sobre um cliente Privé sem autorização dele por escrito.
3. Uso telefone e endereço só para o atendimento marcado e não os guardo depois.
4. Oriento quem me acompanha no atendimento a seguir as mesmas regras.
5. Sei que descumprir este termo pode tirar meu selo Privé e meu cadastro da plataforma, além da responsabilidade prevista em lei.');

alter table public.app_settings enable row level security;
create policy "admin lê os ajustes" on public.app_settings for select to authenticated using ((select public.is_admin()));
create policy "admin muda os ajustes" on public.app_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.app_settings from anon;
revoke insert, delete, truncate on public.app_settings from authenticated;

-- Mudou o texto de um termo: versão nova, e todos precisam aceitar de novo.
create function public.app_settings_versions()
returns trigger language plpgsql set search_path = public as $$
begin
  new.pet_term_version  := old.pet_term_version  + (new.pet_term  is distinct from old.pet_term)::int;
  new.prive_nda_version := old.prive_nda_version + (new.prive_nda is distinct from old.prive_nda)::int;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.app_settings_versions() from public, anon, authenticated;
create trigger app_settings_versions before update on public.app_settings
  for each row execute function public.app_settings_versions();
create trigger app_settings_audit after update on public.app_settings
  for each row execute function public.audit_row();

-- O que os apps podem saber sem ser admin. O WhatsApp do concierge fica de fora: é só para membros.
create function leitura.config_app()
returns table (pet_area text, prive_area text, support_whatsapp text, support_email text, pet_term text, pet_term_version int,
               prive_open_booking boolean, prive_client_min_spent numeric, prive_client_top_level boolean, prive_guarantee_days int)
language sql stable security definer set search_path = public as $$
  select s.pet_area, s.prive_area, s.support_whatsapp, s.support_email, s.pet_term, s.pet_term_version,
         s.prive_open_booking, s.prive_client_min_spent, s.prive_client_top_level, s.prive_guarantee_days
    from public.app_settings s where s.id = 1
$$;
revoke execute on function leitura.config_app() from public;
grant execute on function leitura.config_app() to anon, authenticated, service_role;
create view public.app_config with (security_invoker = true) as select * from leitura.config_app();
revoke all on public.app_config from anon, authenticated;
grant select on public.app_config to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Catálogo do Pet Show
-- ---------------------------------------------------------------------------------------------
insert into public.categories (id, name, icon, sort_order, vertical) values ('pet', 'Pet Show', 'paw-outline', 20, 'pet');
insert into public.services (slug, category_id, name, description, duration_min, price_from, icon) values
  ('s-pet-banho', 'pet', 'Banho', 'Banho com produtos próprios para pets, secagem e perfume.', 60, 60, 'water-outline'),
  ('s-pet-higienica', 'pet', 'Banho e tosa higiênica', 'Banho completo e tosa das patas, barriga e partes íntimas.', 90, 85, 'cut-outline'),
  ('s-pet-tesoura', 'pet', 'Tosa na tesoura', 'Acabamento todo na tesoura, com banho incluído.', 150, 140, 'cut-outline'),
  ('s-pet-raca', 'pet', 'Tosa da raça', 'Corte no padrão da raça, com banho incluído.', 150, 130, 'ribbon-outline'),
  ('s-pet-hidratacao', 'pet', 'Hidratação', 'Máscara de tratamento para pelos macios e sem nós.', 45, 50, 'flask-outline'),
  ('s-pet-unhas', 'pet', 'Corte de unhas', 'Corte e lixa das unhas, com cuidado para não machucar.', 20, 25, 'hand-left-outline'),
  ('s-pet-ouvidos', 'pet', 'Limpeza de ouvidos', 'Limpeza externa dos ouvidos com produto próprio.', 20, 25, 'happy-outline'),
  ('s-pet-dentes', 'pet', 'Escovação dental', 'Escovação com pasta própria para pets.', 20, 25, 'sparkles-outline'),
  ('s-pet-spa', 'pet', 'Spa pet', 'Banho relaxante com ofurô, massagem e hidratação.', 120, 160, 'leaf-outline');

-- Tabela do parceiro: {"species": ["cao"], "sizes": {"P": {"price": 60, "min": 60}}, "coats": {"longa": {"price": 20, "min": 30}}}
-- Porte ou espécie fora da tabela não é atendido. Pelagem soma preço e tempo.
create function public.pet_table_ok(t jsonb)
returns boolean language sql immutable set search_path = public as $$
  select t is null or coalesce(
    jsonb_typeof(t) = 'object' and jsonb_typeof(t -> 'species') = 'array' and jsonb_typeof(t -> 'sizes') = 'object'
    and jsonb_typeof(coalesce(t -> 'coats', '{}')) = 'object'
    and (t - 'species' - 'sizes' - 'coats') = '{}'::jsonb
    and jsonb_array_length(t -> 'species') > 0 and t -> 'species' <@ '["cao", "gato"]'::jsonb
    and t -> 'sizes' <> '{}'::jsonb and ((t -> 'sizes') - array['P', 'M', 'G', 'GG']) = '{}'::jsonb
    and (coalesce(t -> 'coats', '{}') - array['media', 'longa']) = '{}'::jsonb
    and not exists (select 1 from jsonb_each(t -> 'sizes') e
                     where jsonb_typeof(e.value -> 'price') is distinct from 'number' or jsonb_typeof(e.value -> 'min') is distinct from 'number'
                        or not ((e.value ->> 'price') ~ '^\d{1,4}(\.\d{1,2})?$' and (e.value ->> 'min') ~ '^\d{1,3}$')
                        or (e.value ->> 'price')::numeric <= 0 or (e.value ->> 'min')::numeric not between 5 and 600)
    and not exists (select 1 from jsonb_each(coalesce(t -> 'coats', '{}')) e
                     where jsonb_typeof(e.value -> 'price') is distinct from 'number' or jsonb_typeof(e.value -> 'min') is distinct from 'number'
                        or not ((e.value ->> 'price') ~ '^\d{1,4}(\.\d{1,2})?$' and (e.value ->> 'min') ~ '^\d{1,3}$')
                        or (e.value ->> 'min')::numeric > 240), false)
$$;
alter table public.professional_services
  add column pet_table jsonb check (public.pet_table_ok(pet_table)),
  add column pickup boolean not null default false;          -- oferece leva e traz
alter table public.professionals
  add column pet_vaccines_required boolean not null default false;  -- só atende com raiva e múltipla em dia

-- ---------------------------------------------------------------------------------------------
-- 3. Pets, vacinas e termo
-- ---------------------------------------------------------------------------------------------
create table public.pets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  species text not null check (species in ('cao', 'gato')),
  breed text check (length(breed) <= 60),
  size text not null check (size in ('P', 'M', 'G', 'GG')),
  coat text not null check (coat in ('curta', 'media', 'longa')),
  birth_date date check (birth_date > date '1990-01-01'),
  weight_kg numeric(5, 1) check (weight_kg > 0 and weight_kg < 150),
  temperament text not null default 'docil' check (temperament in ('docil', 'ansioso', 'reativo')),
  allergies text check (length(allergies) <= 300),
  notes text check (length(notes) <= 500),
  vet_name text check (length(vet_name) <= 80),
  vet_phone text check (length(vet_phone) <= 20),
  photo_url text check (length(photo_url) <= 500),
  bath_every_days int check (bath_every_days between 7 and 120),  -- lembrete de banho; vazio: sem lembrete
  bath_reminded_at timestamptz,
  created_at timestamptz not null default now()
);
create index pets_user_idx on public.pets (user_id);
alter table public.pets enable row level security;
create policy "meus pets" on public.pets for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "admin vê os pets" on public.pets for select to authenticated using ((select public.is_admin()));
revoke all on public.pets from anon;

create function public.pets_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.pets where user_id = new.user_id) >= 20 then
    raise exception 'Você já tem 20 pets cadastrados';
  end if;
  return new;
end $$;
revoke execute on function public.pets_limit() from public, anon, authenticated;
create trigger pets_limit before insert on public.pets for each row execute function public.pets_limit();

create table public.pet_vaccines (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  kind text not null check (kind in ('raiva', 'multipla', 'gripe', 'giardia', 'outra')),
  name text check (length(name) <= 60),
  applied_on date,
  expires_on date not null,
  photo_path text check (length(photo_path) <= 300),   -- arquivo no bucket privado "pets"
  reminded_at timestamptz,
  created_at timestamptz not null default now()
);
create index pet_vaccines_pet_idx on public.pet_vaccines (pet_id);
alter table public.pet_vaccines enable row level security;

create table public.pet_term_acceptances (
  user_id uuid not null references public.profiles (id) on delete cascade,
  version int not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);
alter table public.pet_term_acceptances enable row level security;
create policy "meus termos do Pet Show" on public.pet_term_acceptances for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
revoke all on public.pet_term_acceptances from anon;
revoke insert, update, delete on public.pet_term_acceptances from authenticated;

create function public.accept_pet_term(p_version int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta';
  end if;
  if p_version is distinct from (select pet_term_version from public.app_settings where id = 1) then
    raise exception 'O termo foi atualizado. Abra e leia de novo.';
  end if;
  insert into public.pet_term_acceptances (user_id, version) values (auth.uid(), p_version) on conflict do nothing;
end $$;
revoke execute on function public.accept_pet_term(int) from public, anon;
grant execute on function public.accept_pet_term(int) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Reserva com pets
-- ---------------------------------------------------------------------------------------------
alter table public.bookings
  add column pet_ids uuid[],     -- sem chave estrangeira: a ficha copiada em booking_pets é a que vale
  add column pet_stage text check (pet_stage in ('a_caminho', 'recebido', 'em_atendimento', 'pronto', 'entregando', 'entregue')),
  drop constraint bookings_place_check,
  add constraint bookings_place_check check (place in ('local', 'domicilio', 'leva_traz'));

-- Ficha de cada pet no momento da reserva.
create table public.booking_pets (
  booking_id uuid not null references public.bookings (id) on delete cascade,
  pet_id uuid not null,
  name text not null, species text not null, breed text, size text not null, coat text not null,
  birth_date date, weight_kg numeric(5, 1), temperament text not null, allergies text, notes text,
  vet_name text, vet_phone text, photo_url text,
  price numeric(10, 2) not null,
  duration_min int not null,
  -- Porte corrigido na chegada, à espera do tutor.
  proposal text check (proposal in ('pendente', 'aceita', 'recusada')),
  proposed_size text, proposed_coat text, proposed_price numeric(10, 2),
  primary key (booking_id, pet_id)
);
create index booking_pets_pet_idx on public.booking_pets (pet_id);
alter table public.booking_pets enable row level security;
create policy "pets do atendimento" on public.booking_pets for select to authenticated using (
  (select public.is_admin())
  or exists (select 1 from public.bookings b
              where b.id = booking_id
                and (b.user_id = (select auth.uid())
                     or (b.professional_id = (select public.my_professional_id()) and b.status in ('confirmado', 'concluido')))));
revoke all on public.booking_pets from anon;
revoke insert, update, delete on public.booking_pets from authenticated;

-- Pets com horário marcado comigo (ou atendidos nos últimos 30 dias).
create function leitura.pets_que_atendo()
returns setof uuid language sql stable security definer set search_path = public as $$
  select bp.pet_id
    from public.booking_pets bp
    join public.bookings b on b.id = bp.booking_id
   where b.professional_id = public.my_professional_id()
     and (b.status = 'confirmado' or (b.status = 'concluido' and b.starts_at > now() - interval '30 days'))
$$;
revoke execute on function leitura.pets_que_atendo() from public, anon;
grant execute on function leitura.pets_que_atendo() to authenticated, service_role;

create policy "ver vacinas" on public.pet_vaccines for select to authenticated using (
  exists (select 1 from public.pets p where p.id = pet_id and p.user_id = (select auth.uid()))
  or pet_id in (select leitura.pets_que_atendo())
  or (select public.is_admin()));
create policy "incluir vacinas" on public.pet_vaccines for insert to authenticated with check (
  exists (select 1 from public.pets p where p.id = pet_id and p.user_id = (select auth.uid()))
  and (photo_path is null or photo_path like (select auth.uid())::text || '/%'));
create policy "apagar vacinas" on public.pet_vaccines for delete to authenticated using (
  exists (select 1 from public.pets p where p.id = pet_id and p.user_id = (select auth.uid())));
revoke all on public.pet_vaccines from anon;
revoke update on public.pet_vaccines from authenticated;   -- vacina errada: apaga e cadastra de novo

-- Preço e duração deste pet com este profissional. Sem linha: porte ou espécie não atendidos.
create function private.pet_quote(p_professional uuid, p_service uuid, p_species text, p_size text, p_coat text)
returns table (price numeric, duration_min int)
language sql stable security definer set search_path = public as $$
  select case when ps.pet_table is null then coalesce(ps.price, s.price_from)
              else (ps.pet_table #>> array['sizes', p_size, 'price'])::numeric
                   + coalesce((ps.pet_table #>> array['coats', p_coat, 'price'])::numeric, 0) end,
         case when ps.pet_table is null then coalesce(ps.duration_min, s.duration_min)
              else (ps.pet_table #>> array['sizes', p_size, 'min'])::int
                   + coalesce((ps.pet_table #>> array['coats', p_coat, 'min'])::int, 0) end
    from public.professional_services ps
    join public.services s on s.id = ps.service_id
   where ps.professional_id = p_professional and ps.service_id = p_service
     and (ps.pet_table is null or (ps.pet_table -> 'sizes' ? p_size and ps.pet_table -> 'species' ? p_species))
$$;
revoke execute on function private.pet_quote(uuid, uuid, text, text, text) from public, anon, authenticated;

-- Substitui a versão da 0026: inclui pets e leva e traz.
create or replace function public.guard_booking_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_price numeric;
  v_dur int;
  v_place text;
  v_pet boolean;
  v_pickup boolean;
  v_day date := (new.starts_at at time zone 'America/Sao_Paulo')::date;
  a record;
  q record;
  pt record;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  new.pet_stage := null;
  if new.source = 'encaixe' and new.professional_id = public.my_professional_id() then
    new.place := 'local';
    new.address_id := null;
    new.travel_fee := null;
    new.travel_min := 0;
    new.distance_km := null;
    new.home_area := null;
    new.pet_ids := null;
    return new;
  end if;

  if not exists (
    select 1 from public.professionals p
     where p.id = new.professional_id and p.active and p.status = 'aprovado'
  ) then
    raise exception 'Profissional indisponível';
  end if;

  select coalesce(ps.price, s.price_from), coalesce(ps.duration_min, s.duration_min), coalesce(ps.place, 'local'),
         c.vertical = 'pet', coalesce(ps.pickup, false)
    into v_price, v_dur, v_place, v_pet, v_pickup
    from public.services s
    join public.categories c on c.id = s.category_id
    left join public.professional_services ps
      on ps.service_id = s.id and ps.professional_id = new.professional_id
   where s.id = new.service_id and s.active;
  if v_dur is null then
    raise exception 'Serviço indisponível';
  end if;

  if new.starts_at <= now() then
    raise exception 'Escolha um horário futuro';
  end if;

  if v_pet then
    if (select pet_area from public.app_settings where id = 1) <> 'ligada' then
      raise exception 'O Pet Show ainda não está recebendo reservas';
    end if;
    select array_agg(distinct x) into new.pet_ids from unnest(new.pet_ids) x;
    if coalesce(cardinality(new.pet_ids), 0) = 0
       or (select count(*) from public.pets where id = any (new.pet_ids) and user_id = auth.uid()) <> cardinality(new.pet_ids) then
      raise exception 'Escolha o pet que vai ser atendido';
    end if;
    if cardinality(new.pet_ids) > 4 then
      raise exception 'Marque até 4 pets por horário';
    end if;
    if not exists (select 1 from public.pet_term_acceptances t join public.app_settings s on s.id = 1 and s.pet_term_version = t.version
                    where t.user_id = auth.uid()) then
      raise exception 'Leia e aceite o termo de responsabilidade do Pet Show';
    end if;
    v_price := 0;
    v_dur := 0;
    for pt in select * from public.pets where id = any (new.pet_ids) loop
      select * into q from private.pet_quote(new.professional_id, new.service_id, pt.species, pt.size, pt.coat);
      if not found then
        raise exception 'Este profissional não faz este serviço no porte ou na espécie de %', pt.name;
      end if;
      if (select pet_vaccines_required from public.professionals where id = new.professional_id)
         and (select count(distinct v.kind) from public.pet_vaccines v
               where v.pet_id = pt.id and v.kind in ('raiva', 'multipla') and v.expires_on >= v_day) < 2 then
        raise exception 'Este profissional pede vacina de raiva e múltipla em dia. Atualize a ficha de %.', pt.name;
      end if;
      v_price := v_price + q.price;
      v_dur := v_dur + q.duration_min;
    end loop;
  else
    new.pet_ids := null;
  end if;

  new.place       := coalesce(new.place, 'local');
  new.travel_fee  := null;
  new.travel_min  := 0;
  new.distance_km := null;
  new.home_area   := null;
  if new.place in ('domicilio', 'leva_traz') then
    if new.place = 'domicilio' and v_place = 'local' then
      raise exception 'Este serviço não é feito a domicílio';
    end if;
    if new.place = 'leva_traz' and not (v_pet and v_pickup and v_place <> 'domicilio') then
      raise exception 'Este serviço não tem leva e traz';
    end if;
    select * into a from public.client_addresses where id = new.address_id and user_id = auth.uid();
    if not found then
      raise exception 'Escolha o endereço do atendimento';
    end if;
    select * into q from private.home_quote(new.professional_id, a.lat, a.lng);
    if not found then
      raise exception 'Este profissional não está atendendo a domicílio';
    end if;
    if q.distance_km > q.radius_km then
      raise exception 'Este endereço fica fora da área atendida por este profissional';
    end if;
    new.travel_fee  := q.fee;
    -- Leva e traz: vai e volta antes do serviço, e de novo depois.
    new.travel_min  := case when new.place = 'leva_traz' then least(180, q.travel_min * 2) else q.travel_min end;
    new.distance_km := q.distance_km;
    new.home_area   := concat_ws(', ', nullif(a.neighborhood, ''), a.city);
    v_price := v_price + q.fee;
  else
    if v_place = 'domicilio' then
      raise exception 'Este serviço é feito só a domicílio';
    end if;
    new.address_id := null;
  end if;

  new.user_id          := auth.uid();
  new.source           := 'app';
  new.status           := 'confirmado';
  new.price            := v_price;
  new.duration_min     := v_dur;
  new.client_name      := null;
  new.client_phone     := null;
  new.reminder_sent_at := null;
  new.created_at       := now();

  -- Trava curta por profissional: dois clientes não pegam o mesmo intervalo ao mesmo tempo.
  perform pg_advisory_xact_lock(hashtext('booking:' || new.professional_id::text));
  if exists (
    select 1
      from public.bookings b
      left join public.services s on s.id = b.service_id
     where b.professional_id = new.professional_id
       and b.status = 'confirmado'
       and tstzrange(b.starts_at - make_interval(mins => b.travel_min),
                     b.starts_at + make_interval(mins => coalesce(b.duration_min, s.duration_min, 0) + b.travel_min))
           && tstzrange(new.starts_at - make_interval(mins => new.travel_min),
                        new.starts_at + make_interval(mins => v_dur + new.travel_min))
  ) then
    -- Mesmo código do índice bookings_no_double_booking: o app já mostra a mensagem certa.
    raise exception 'Este horário acabou de ser reservado. Escolha outro.' using errcode = '23505';
  end if;

  return new;
end $$;
revoke execute on function public.guard_booking_insert() from public, anon, authenticated;

drop trigger bookings_copy_address on public.bookings;
create trigger bookings_copy_address
  after insert on public.bookings
  for each row when (new.place <> 'local' and new.address_id is not null)
  execute function public.copy_booking_address();

create function public.copy_booking_pets()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.booking_pets (booking_id, pet_id, name, species, breed, size, coat, birth_date, weight_kg, temperament,
                                   allergies, notes, vet_name, vet_phone, photo_url, price, duration_min)
  select new.id, p.id, p.name, p.species, p.breed, p.size, p.coat, p.birth_date, p.weight_kg, p.temperament,
         p.allergies, p.notes, p.vet_name, p.vet_phone, p.photo_url, q.price, q.duration_min
    from public.pets p
    cross join lateral private.pet_quote(new.professional_id, new.service_id, p.species, p.size, p.coat) q
   where p.id = any (new.pet_ids) and p.user_id = new.user_id;
  return new;
end $$;
revoke execute on function public.copy_booking_pets() from public, anon, authenticated;
create trigger bookings_copy_pets
  after insert on public.bookings
  for each row when (new.pet_ids is not null)
  execute function public.copy_booking_pets();

-- Pets e etapa só mudam pelas funções abaixo, que ligam "tesourinha.ajuste" na própria transação.
create function public.guard_booking_extras()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('tesourinha.ajuste', true), '') <> 'on'
     and (new.pet_ids, new.pet_stage) is distinct from (old.pet_ids, old.pet_stage) then
    raise exception 'Este campo do agendamento não pode ser alterado';
  end if;
  return new;
end $$;
revoke execute on function public.guard_booking_extras() from public, anon, authenticated;
create trigger bookings_guard_extras
  before update on public.bookings
  for each row execute function public.guard_booking_extras();

-- Substitui a versão da 0020: libera também as mudanças feitas pelas funções do Pet Show.
create or replace function public.guard_booking_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro uuid;
begin
  if auth.uid() is null or public.is_admin() or pg_trigger_depth() > 1
     or current_setting('tesourinha.pagamento', true) = 'on'
     or current_setting('tesourinha.ajuste', true) = 'on' then
    return new;
  end if;

  v_pro := public.my_professional_id();
  if v_pro is not null and old.professional_id = v_pro then
    if new.user_id is distinct from old.user_id
       or new.professional_id is distinct from old.professional_id
       or new.source is distinct from old.source
       or new.created_at is distinct from old.created_at
       or (old.source = 'app' and (new.price is distinct from old.price
                                   or new.service_id is distinct from old.service_id)) then
      raise exception 'Este campo do agendamento não pode ser alterado';
    end if;
    if new.status = 'concluido' and old.status is distinct from 'concluido'
       and (new.starts_at at time zone 'America/Sao_Paulo')::date
           > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'Só dá para concluir no dia do atendimento ou depois';
    end if;
    return new;
  end if;

  -- Cliente: somente confirmado -> cancelado, sem tocar em nenhum outro campo.
  -- commission_amount é calculada pelo banco e ainda vem vazia aqui; fica fora da comparação.
  if (to_jsonb(new) - 'status' - 'commission_amount') is distinct from (to_jsonb(old) - 'status' - 'commission_amount')
     or not (old.status = 'confirmado' and new.status = 'cancelado') then
    raise exception 'Você só pode cancelar um agendamento confirmado';
  end if;
  return new;
end $$;
revoke execute on function public.guard_booking_update() from public, anon, authenticated;

-- Substitui a versão da 0026: o deslocamento do leva e traz segue a mesma opção do domicílio.
create or replace function public.set_booking_commission()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  new.commission_rule_id   := null;
  new.commission_rule_name := null;
  new.commission_percent   := null;
  new.commission_cap       := null;
  new.commission_on_travel := new.place <> 'local' and public.commission_on_travel();
  if new.source is distinct from 'app' then
    return new;
  end if;
  select * into r from public.commission_rule_for(new.professional_id, new.service_id, now());
  if found then
    new.commission_rule_id   := r.rule_id;
    new.commission_rule_name := r.rule_name;
    new.commission_percent   := r.percent;
    new.commission_cap       := r.max_amount;
  else
    new.commission_rule_name := 'Sem regra cadastrada';
    new.commission_percent   := 0;
  end if;
  return new;
end $$;
revoke execute on function public.set_booking_commission() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. No dia do atendimento
-- ---------------------------------------------------------------------------------------------
-- Atendimento de pet deste profissional, no dia marcado (ou no seguinte, se passou da meia-noite).
create function private.my_pet_booking(p_booking uuid)
returns public.bookings language plpgsql stable security definer set search_path = public as $$
declare
  b public.bookings;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into b from public.bookings
   where id = p_booking and professional_id = public.my_professional_id() and pet_ids is not null;
  if not found then
    raise exception 'Atendimento não encontrado';
  end if;
  if v_today < (b.starts_at at time zone 'America/Sao_Paulo')::date then
    raise exception 'Disponível só no dia do atendimento';
  end if;
  return b;
end $$;
revoke execute on function private.my_pet_booking(uuid) from public, anon, authenticated;

create function private.pet_names(p_booking uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when count(*) > 1
              then array_to_string((array_agg(name order by name))[1:count(*)::int - 1], ', ') || ' e ' || max(name)
              else max(name) end
    from public.booking_pets where booking_id = p_booking
$$;
revoke execute on function private.pet_names(uuid) from public, anon, authenticated;

create function public.set_pet_stage(p_booking uuid, p_stage text)
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.bookings := private.my_pet_booking(p_booking);
  v_names text := private.pet_names(p_booking);
  v_ok text[] := case b.place when 'leva_traz' then array['a_caminho', 'recebido', 'em_atendimento', 'pronto', 'entregando', 'entregue']
                              when 'domicilio' then array['a_caminho', 'em_atendimento', 'pronto']
                              else array['recebido', 'em_atendimento', 'pronto'] end;
begin
  if b.status <> 'confirmado' then
    raise exception 'Este atendimento já foi encerrado';
  end if;
  if p_stage is null or not p_stage = any (v_ok) then
    raise exception 'Etapa inválida';
  end if;
  if p_stage is not distinct from b.pet_stage then
    return;
  end if;
  perform set_config('tesourinha.ajuste', 'on', true);
  update public.bookings set pet_stage = p_stage where id = p_booking;
  perform set_config('tesourinha.ajuste', '', true);
  perform public.notify_user(b.user_id, 'cliente', 'pet', 'Pet Show',
    case p_stage
      when 'a_caminho' then case when b.place = 'leva_traz' then format('O profissional está a caminho para buscar %s.', v_names)
                                 else format('O profissional está a caminho para cuidar de %s.', v_names) end
      when 'recebido' then format('%s já está com o profissional.', v_names)
      when 'em_atendimento' then format('O atendimento de %s começou.', v_names)
      when 'pronto' then case when b.place = 'local' then format('%s está pronto! Pode vir buscar.', v_names)
                              else format('%s está pronto!', v_names) end
      when 'entregando' then format('%s está voltando para casa.', v_names)
      else format('%s foi entregue. Até a próxima!', v_names) end, '/bookings');
end $$;
revoke execute on function public.set_pet_stage(uuid, text) from public, anon;
grant execute on function public.set_pet_stage(uuid, text) to authenticated;

-- Porte ou pelagem diferentes da ficha: o preço sai da tabela do profissional e só muda se o tutor aceitar.
create function public.propose_pet_size(p_booking uuid, p_pet uuid, p_size text, p_coat text)
returns text language plpgsql security definer set search_path = public as $$
declare
  b public.bookings := private.my_pet_booking(p_booking);
  bp public.booking_pets;
  q record;
begin
  if b.status <> 'confirmado' then
    raise exception 'Este atendimento já foi encerrado';
  end if;
  select * into bp from public.booking_pets where booking_id = p_booking and pet_id = p_pet for update;
  if not found then
    raise exception 'Pet não encontrado neste atendimento';
  end if;
  if p_size is null or p_size not in ('P', 'M', 'G', 'GG') or p_coat is null or p_coat not in ('curta', 'media', 'longa') then
    raise exception 'Escolha o porte e a pelagem';
  end if;
  if (p_size, p_coat) = (bp.size, bp.coat) then
    raise exception 'O porte e a pelagem são os mesmos da ficha';
  end if;
  select * into q from private.pet_quote(b.professional_id, b.service_id, bp.species, p_size, p_coat);
  if not found then
    raise exception 'Sua tabela não tem preço para este porte. Preencha em Serviços.';
  end if;
  if q.price = bp.price then
    update public.booking_pets
       set size = p_size, coat = p_coat, proposal = null, proposed_size = null, proposed_coat = null, proposed_price = null
     where booking_id = p_booking and pet_id = p_pet;
    return 'aceita';
  end if;
  if q.price < bp.price and b.payment_method = 'mercadopago' then
    raise exception 'Este horário é pago pelo app e o valor não pode diminuir por aqui. Fale com a equipe Tesourinha.';
  end if;
  update public.booking_pets
     set proposal = 'pendente', proposed_size = p_size, proposed_coat = p_coat, proposed_price = q.price
   where booking_id = p_booking and pet_id = p_pet;
  perform public.notify_user(b.user_id, 'cliente', 'pet', 'Confirme o novo preço',
    format('O profissional conferiu o porte de %s: o serviço passa de %s para %s. Só muda se você aceitar no app.',
           bp.name, public.fmt_brl(bp.price), public.fmt_brl(q.price)), '/bookings');
  return 'pendente';
end $$;
revoke execute on function public.propose_pet_size(uuid, uuid, text, text) from public, anon;
grant execute on function public.propose_pet_size(uuid, uuid, text, text) to authenticated;

create function public.answer_pet_size(p_booking uuid, p_pet uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  bp public.booking_pets;
begin
  select * into b from public.bookings where id = p_booking and user_id = auth.uid() and status = 'confirmado' for update;
  if not found then
    raise exception 'Agendamento não encontrado';
  end if;
  select * into bp from public.booking_pets where booking_id = p_booking and pet_id = p_pet and proposal = 'pendente' for update;
  if not found then
    raise exception 'Não há mudança de preço para responder';
  end if;
  if p_accept then
    update public.booking_pets
       set size = proposed_size, coat = proposed_coat, price = proposed_price, proposal = 'aceita'
     where booking_id = p_booking and pet_id = p_pet;
    -- A comissão é calculada sobre o preço, com o percentual gravado na reserva.
    perform set_config('tesourinha.ajuste', 'on', true);
    update public.bookings set price = price - bp.price + bp.proposed_price where id = p_booking;
    perform set_config('tesourinha.ajuste', '', true);
  else
    update public.booking_pets set proposal = 'recusada' where booking_id = p_booking and pet_id = p_pet;
  end if;
  perform public.notify_user((select profile_id from public.professionals where id = b.professional_id), 'pro', 'pet',
    case when p_accept then 'Novo preço aceito' else 'Novo preço recusado' end,
    case when p_accept then format('O tutor de %s aceitou %s.', bp.name, public.fmt_brl(bp.proposed_price))
         else format('O tutor de %s não aceitou %s. Combine o atendimento antes de começar.', bp.name, public.fmt_brl(bp.proposed_price)) end,
    '/appointment/' || p_booking);
end $$;
revoke execute on function public.answer_pet_size(uuid, uuid, boolean) from public, anon;
grant execute on function public.answer_pet_size(uuid, uuid, boolean) to authenticated;

-- Boletim do atendimento, por pet.
create table public.pet_reports (
  booking_id uuid not null,
  pet_id uuid not null,
  skin text not null check (skin in ('normal', 'atencao')),
  fleas boolean not null,
  knots boolean not null,
  behavior text not null check (behavior in ('tranquilo', 'agitado', 'dificil')),
  notes text check (length(notes) <= 1000),
  photos text[] not null default '{}' check (cardinality(photos) <= 6),   -- bucket privado "pets"
  created_at timestamptz not null default now(),
  primary key (booking_id, pet_id),
  foreign key (booking_id, pet_id) references public.booking_pets (booking_id, pet_id) on delete cascade
);
alter table public.pet_reports enable row level security;
create policy "boletim do atendimento" on public.pet_reports for select to authenticated using (
  (select public.is_admin())
  or exists (select 1 from public.bookings b
              where b.id = booking_id and (b.user_id = (select auth.uid()) or b.professional_id = (select public.my_professional_id()))));
revoke all on public.pet_reports from anon;
revoke insert, update, delete on public.pet_reports from authenticated;

create function public.save_pet_report(p_booking uuid, p_pet uuid, p_skin text, p_fleas boolean, p_knots boolean,
                                       p_behavior text, p_notes text, p_photos text[])
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.bookings := private.my_pet_booking(p_booking);
  v_name text;
  v_new boolean;
begin
  if b.status not in ('confirmado', 'concluido') or b.starts_at < now() - interval '7 days' then
    raise exception 'O boletim pode ser enviado até 7 dias depois do atendimento';
  end if;
  select name into v_name from public.booking_pets where booking_id = p_booking and pet_id = p_pet;
  if not found then
    raise exception 'Pet não encontrado neste atendimento';
  end if;
  if exists (select 1 from unnest(p_photos) f where f is null or f not like auth.uid()::text || '/%') then
    raise exception 'Foto inválida';
  end if;
  insert into public.pet_reports (booking_id, pet_id, skin, fleas, knots, behavior, notes, photos)
  values (p_booking, p_pet, p_skin, coalesce(p_fleas, false), coalesce(p_knots, false), p_behavior, nullif(trim(p_notes), ''), coalesce(p_photos, '{}'))
  on conflict (booking_id, pet_id) do update
    set skin = excluded.skin, fleas = excluded.fleas, knots = excluded.knots, behavior = excluded.behavior,
        notes = excluded.notes, photos = excluded.photos
  returning xmax = 0 into v_new;
  if v_new then
    perform public.notify_user(b.user_id, 'cliente', 'pet', 'Boletim de ' || v_name,
      format('Veja como foi o atendimento de %s, com fotos e observações.', v_name), '/pet-report/' || p_booking);
  end if;
end $$;
revoke execute on function public.save_pet_report(uuid, uuid, text, boolean, boolean, text, text, text[]) from public, anon;
grant execute on function public.save_pet_report(uuid, uuid, text, boolean, boolean, text, text, text[]) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6. Fotos: carteira de vacinação e boletim num bucket privado, abertos por link temporário
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pets', 'pets', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy "pets_envio_propria_pasta" on storage.objects for insert to authenticated
  with check (bucket_id = 'pets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "pets_remove_propria_pasta" on storage.objects for delete to authenticated
  using (bucket_id = 'pets' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Quem exclui a conta apaga antes as próprias fotos: precisa enxergar a própria pasta.
create policy "fotos_lista_propria_pasta" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- As consultas abaixo passam pelo RLS das tabelas: só acha o arquivo quem pode ver a vacina ou o boletim.
create policy "pets_leitura" on storage.objects for select to authenticated using (
  bucket_id = 'pets' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.pet_vaccines v where v.photo_path = objects.name)
    or exists (select 1 from public.pet_reports r where objects.name = any (r.photos))));

-- ---------------------------------------------------------------------------------------------
-- 7. Avisos do agendamento: dizem o pet e se há leva e traz
-- ---------------------------------------------------------------------------------------------
create function private.booking_label(b public.bookings)
returns text language sql stable security definer set search_path = public as $$
  select (select s.name from public.services s where s.id = b.service_id)
         || case b.place when 'domicilio' then ' a domicílio' when 'leva_traz' then ' com leva e traz' else '' end
         || case when b.pet_ids is not null then coalesce(' para ' || private.pet_names(b.id), '') else '' end
$$;
revoke execute on function private.booking_label(public.bookings) from public, anon, authenticated;

create function private.booking_client(b public.bookings)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select p.full_name from public.profiles p where p.id = b.user_id), b.client_name, 'Cliente')
$$;
revoke execute on function private.booking_client(public.bookings) from public, anon, authenticated;

-- Substitui a versão da 0026.
create or replace function public.on_booking_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro record;
  v_service text;
  v_client text;
  v_when text := public.fmt_br(new.starts_at);
  v_money text := '';
begin
  select p.id, p.name, p.profile_id into v_pro from public.professionals p where p.id = new.professional_id;
  v_service := private.booking_label(new);
  v_client := private.booking_client(new);

  if tg_op = 'INSERT' then
    -- Encaixe é lançado pelo próprio profissional: não precisa avisar ninguém.
    if new.source = 'app' then
      perform public.notify_user(v_pro.profile_id, 'pro', 'novo_agendamento', 'Novo agendamento',
        format('%s marcou %s para %s.', v_client, v_service, v_when), '/appointment/' || new.id);
      perform public.notify_user(new.user_id, 'cliente', 'confirmado', 'Agendamento confirmado',
        format('%s com %s, %s.', v_service, v_pro.name, v_when), '/bookings');
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status in ('cancelado', 'nao_compareceu') then
      if coalesce(new.retained_amount, 0) > 0 then
        v_money := format(' O sinal de %s fica com o profissional.', public.fmt_brl(new.retained_amount));
      end if;
      if coalesce(new.refund_amount, 0) > 0 then
        v_money := v_money || format(' Vamos devolver %s pelo Mercado Pago.', public.fmt_brl(new.refund_amount));
      end if;
    end if;

    if new.status = 'cancelado' then
      if new.cancelled_by = 'sistema' and new.payment_status in ('pendente', 'recusado') then
        perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Reserva não concluída',
          format('%s com %s, %s, foi liberado porque o pagamento não foi concluído a tempo.', v_service, v_pro.name, v_when), '/bookings');
        perform public.notify_user(v_pro.profile_id, 'pro', 'cancelado', 'Horário liberado',
          format('%s não concluiu o pagamento de %s de %s. O horário voltou a ficar livre.', v_client, v_service, v_when), '/appointment/' || new.id);
      elsif new.cancelled_by = 'cliente' then
        perform public.notify_user(v_pro.profile_id, 'pro', 'cancelado', 'Agendamento cancelado',
          format('%s cancelou %s de %s.%s', v_client, v_service, v_when,
                 case when coalesce(new.retained_amount, 0) > 0
                      then format(' Você fica com o sinal de %s.', public.fmt_brl(new.retained_amount)) else '' end),
          '/appointment/' || new.id);
        if v_money <> '' then
          perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Cancelamento registrado',
            format('%s com %s, %s, foi cancelado.%s', v_service, v_pro.name, v_when, v_money), '/bookings');
        end if;
      else
        perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Agendamento cancelado',
          format('%s com %s, %s, foi cancelado.%s Que tal escolher outro horário?', v_service, v_pro.name, v_when, v_money), '/bookings');
      end if;
    elsif new.status = 'nao_compareceu' then
      perform public.notify_user(new.user_id, 'cliente', 'cancelado', 'Falta registrada',
        format('%s marcou falta em %s de %s.%s', v_pro.name, v_service, v_when, v_money), '/bookings');
    elsif new.status = 'concluido' then
      perform public.notify_user(new.user_id, 'cliente', 'concluido', 'Como foi seu atendimento?',
        format('Conte como foi %s com %s. Sua avaliação ajuda outros clientes.', v_service, v_pro.name), '/bookings');
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.on_booking_notify() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 8. Lembretes de vacina e de banho
-- ---------------------------------------------------------------------------------------------
create function public.send_pet_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  s record;
  r record;
  n int := 0;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select pet_area, pet_vaccine_reminder_days into s from public.app_settings where id = 1;
  if s.pet_area <> 'ligada' then
    return 0;
  end if;
  for r in
    select v.id, v.expires_on, p.id as pet_id, p.name, p.user_id,
           case v.kind when 'raiva' then 'de raiva' when 'multipla' then 'múltipla' when 'gripe' then 'de gripe'
                       when 'giardia' then 'de giárdia' else coalesce(v.name, '') end as vaccine
      from public.pet_vaccines v
      join public.pets p on p.id = v.pet_id
      join public.profiles pr on pr.id = p.user_id and pr.notify_reminders
     where v.reminded_at is null and v.expires_on between v_today - 30 and v_today + s.pet_vaccine_reminder_days
       -- já existe uma dose mais nova cadastrada?
       and not exists (select 1 from public.pet_vaccines n where n.pet_id = v.pet_id and n.kind = v.kind
                          and n.expires_on > v.expires_on and v.kind <> 'outra')
  loop
    perform public.notify_user(r.user_id, 'cliente', 'pet', 'Vacina de ' || r.name,
      format(case when r.expires_on < v_today then 'A vacina %s de %s venceu em %s.' else 'A vacina %s de %s vence em %s.' end || ' Atualize a ficha depois da nova dose.',
             r.vaccine, r.name, to_char(r.expires_on, 'DD/MM/YYYY')), '/pets/' || r.pet_id);
    update public.pet_vaccines set reminded_at = now() where id = r.id;
    n := n + 1;
  end loop;
  for r in
    select p.id, p.name, p.user_id
      from public.pets p
      join public.profiles pr on pr.id = p.user_id and pr.notify_reminders
      cross join lateral (
        select max(b.starts_at) filter (where b.status = 'concluido') as last,
               bool_or(b.status = 'confirmado' and b.starts_at > now()) as booked
          from public.booking_pets bp join public.bookings b on b.id = bp.booking_id where bp.pet_id = p.id) h
     where p.bath_every_days is not null and h.last < now() - make_interval(days => p.bath_every_days)
       and not coalesce(h.booked, false) and (p.bath_reminded_at is null or p.bath_reminded_at < h.last)
  loop
    perform public.notify_user(r.user_id, 'cliente', 'pet', 'Hora do banho de ' || r.name,
      format('Já faz um tempo desde o último cuidado de %s. Que tal marcar um horário?', r.name), '/pet');
    update public.pets set bath_reminded_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.send_pet_reminders() from public, anon, authenticated;
select cron.schedule('lembretes-pets', '0 13 * * *', $$select public.send_pet_reminders()$$);  -- 10h em Brasília

-- Extrato (0022): quando o porte corrigido aumenta o preço de um horário já pago pelo app, a comissão da
-- diferença paga no local entra em comissao_local. O resto da função é igual.
create or replace function public.partner_statement(p_professional uuid, p_from timestamptz, p_to timestamptz)
returns table (
  booking_id uuid, starts_at timestamptz, status text, service_id uuid, user_id uuid,
  payment_method text, payment_plan text, payment_status text,
  bruto numeric, pago_app numeric, pago_local numeric, devolvido numeric,
  comissao numeric, comissao_local numeric, taxa numeric, liquido_app numeric,
  repasse_em timestamptz, repasse_status text, estimado boolean)
language plpgsql stable set search_path = public as $$
begin
  if not public.is_admin() and p_professional is distinct from public.my_professional_id() then
    raise exception 'Você só vê o extrato do seu próprio cadastro';
  end if;
  return query
  with b as (
    select bk.*,
           case when bk.payment_method = 'mercadopago' and bk.payment_status in ('aprovado', 'estornado')
                then coalesce(bk.paid_amount, 0) else 0 end as v_paid,
           case when bk.refund_status in ('feito', 'pendente') then coalesce(bk.refund_amount, 0) else 0 end as v_refund
      from public.bookings bk
     where bk.professional_id = p_professional
       and bk.source = 'app'
       and bk.starts_at >= p_from and bk.starts_at < p_to
       and (bk.status = 'concluido'
            or (bk.status in ('cancelado', 'nao_compareceu') and bk.payment_method = 'mercadopago'
                and bk.payment_status in ('aprovado', 'estornado')))
  ), c as (
    select b.*,
           greatest(b.v_paid - b.v_refund, 0) as v_kept,
           -- Comissão descontada pelo app: a informada pelo Mercado Pago; sem ela, a da reserva
           -- (proporcional ao que ficou, em devolução parcial). Devolução total: nada.
           case when b.v_paid = 0 or b.v_paid - b.v_refund <= 0.009 then 0
                when b.mp_app_fee_amount is not null and b.v_refund = 0 then b.mp_app_fee_amount
                else round(least(coalesce(b.commission_amount, 0), b.v_paid)
                           * (b.v_paid - b.v_refund) / nullif(b.v_paid, 0), 2) end as v_comm
      from b
  )
  select c.id, c.starts_at, c.status::text, c.service_id, c.user_id,
         c.payment_method, c.payment_plan, c.payment_status,
         case when c.status = 'concluido' then coalesce(c.price, 0) else c.v_kept end,
         c.v_paid,
         case when c.status = 'concluido' then greatest(coalesce(c.price, 0) - c.v_paid, 0) else 0 end,
         c.v_refund,
         c.v_comm,
         case when c.v_paid = 0 then coalesce(c.commission_amount, 0)
              when c.status = 'concluido' and c.v_refund = 0 then greatest(coalesce(c.commission_amount, 0) - c.v_comm, 0)
              else 0 end,
         case when c.v_kept > 0 then coalesce(c.mp_fee_amount, 0) else 0 end,
         case when c.v_kept > 0 then c.v_kept - c.v_comm - coalesce(c.mp_fee_amount, 0) else 0 end,
         c.money_release_date,
         case when c.v_paid = 0 then null
              when c.v_kept <= 0 then 'devolvido'
              when c.money_release_date is null then 'aguardando'
              when c.money_release_date <= now() then 'liberado'
              else 'a_liberar' end,
         c.v_paid > 0 and (c.mp_app_fee_amount is null or c.mp_fee_amount is null or (c.v_refund > 0 and c.v_kept > 0))
    from c
   order by c.starts_at;
end $$;
revoke execute on function public.partner_statement(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.partner_statement(uuid, timestamptz, timestamptz) to authenticated;


-- ======== 0028_prive.sql ========
-- Tesourinha Privé (Fase 4).
--  1. Selo Privé do profissional: candidatura com termo de sigilo, curadoria do admin e reavaliação semanal.
--  2. Membro Privé: convite, nível máximo de pontos ou gasto em 12 meses. Critérios na tela Ajustes.
--  3. Reserva pela área Privé: preço próprio e comissão própria (regra da vertical Privé). As reservas
--     comuns do mesmo profissional continuam com o preço e a comissão de sempre.
--  4. Horários reservados só para membros.
--  5. Concierge: pedidos e conversa com a equipe, e a Garantia Privé.

-- ---------------------------------------------------------------------------------------------
-- 1. Profissionais Privé
-- ---------------------------------------------------------------------------------------------
alter table public.professionals add column prive boolean not null default false;   -- selo, visível no catálogo
alter table public.professional_services
  add column prive_price numeric(10, 2) check (prive_price > 0);                   -- vazio: fora da área Privé

create table public.prive_pros (
  professional_id uuid primary key references public.professionals (id) on delete cascade,
  since timestamptz not null default now(),
  exempt boolean not null default false,      -- convidado pela curadoria: não perde o selo pelos critérios
  below_since timestamptz                     -- desde quando está abaixo dos critérios
);
alter table public.prive_pros enable row level security;
create policy "meu selo Privé" on public.prive_pros for select to authenticated
  using (professional_id = (select public.my_professional_id()) or (select public.is_admin()));
revoke all on public.prive_pros from anon;
revoke insert, update, delete on public.prive_pros from authenticated;

create table public.prive_applications (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  message text not null check (length(trim(message)) between 20 and 1500),
  portfolio text check (length(portfolio) <= 300),
  nda_version int not null,
  nda_accepted_at timestamptz not null default now(),
  status text not null default 'pendente' check (status in ('pendente', 'aprovada', 'recusada')),
  note text check (length(note) <= 500),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
create unique index prive_applications_open_idx on public.prive_applications (professional_id) where status = 'pendente';
create index prive_applications_pro_idx on public.prive_applications (professional_id, created_at desc);
alter table public.prive_applications enable row level security;
create policy "minhas candidaturas" on public.prive_applications for select to authenticated
  using (professional_id = (select public.my_professional_id()) or (select public.is_admin()));
revoke all on public.prive_applications from anon;
revoke insert, update, delete on public.prive_applications from authenticated;

-- O selo só muda pelas funções abaixo, que também cuidam de prive_pros (nem o painel grava direto).
create function public.guard_professional_prive()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(current_setting('tesourinha.ajuste', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.prive := false;
  elsif new.prive is distinct from old.prive then
    raise exception 'O selo Privé é dado pela curadoria Tesourinha';
  end if;
  return new;
end $$;
revoke execute on function public.guard_professional_prive() from public, anon, authenticated;
create trigger professionals_guard_prive before insert or update on public.professionals
  for each row execute function public.guard_professional_prive();

create function private.set_prive_pro(p_professional uuid, p_on boolean, p_exempt boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('tesourinha.ajuste', 'on', true);
  update public.professionals set prive = p_on where id = p_professional and prive is distinct from p_on;
  perform set_config('tesourinha.ajuste', '', true);
  if p_on then
    insert into public.prive_pros (professional_id, exempt) values (p_professional, p_exempt)
    on conflict (professional_id) do update set exempt = excluded.exempt, below_since = null;
  else
    delete from public.prive_pros where professional_id = p_professional;
  end if;
end $$;
revoke execute on function private.set_prive_pro(uuid, boolean, boolean) from public, anon, authenticated;

-- Nota, atendimentos concluídos pelo app e % de cancelamentos feitos por ele nos últimos 12 meses.
create function private.prive_pro_stats(p_professional uuid)
returns table (rating numeric, reviews int, done int, cancel_percent numeric, meets boolean)
language sql stable security definer set search_path = public as $$
  select p.rating, p.reviews_count, x.done, x.cancel_percent,
         p.rating >= s.prive_pro_min_rating and x.done >= s.prive_pro_min_bookings and x.cancel_percent <= s.prive_pro_max_cancel
    from public.professionals p
    join public.app_settings s on s.id = 1
    cross join lateral (
      select (count(*) filter (where b.status = 'concluido'))::int as done,
             coalesce(round(100.0 * count(*) filter (where b.status = 'cancelado' and b.cancelled_by = 'profissional' and b.starts_at > now() - interval '12 months')
               / nullif(count(*) filter (where b.starts_at > now() - interval '12 months'
                          and (b.status = 'concluido' or (b.status = 'cancelado' and b.cancelled_by = 'profissional'))), 0), 1), 0) as cancel_percent
        from public.bookings b where b.professional_id = p.id and b.source = 'app') x
   where p.id = p_professional
$$;
revoke execute on function private.prive_pro_stats(uuid) from public, anon, authenticated;

create function public.apply_prive(p_message text, p_portfolio text, p_nda_version int)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pro uuid := public.my_professional_id();
  v public.professionals;
  s public.app_settings;
begin
  select * into v from public.professionals where id = v_pro;
  select * into s from public.app_settings where id = 1;
  if v.id is null or not v.active or v.status <> 'aprovado' then
    raise exception 'Seu cadastro profissional precisa estar aprovado';
  end if;
  if s.prive_area = 'desligada' then
    raise exception 'A área Privé não está recebendo candidaturas agora';
  end if;
  if v.prive then
    raise exception 'Você já tem o selo Privé';
  end if;
  if not (select meets from private.prive_pro_stats(v_pro)) then
    raise exception 'Você ainda não atingiu os critérios do Privé';
  end if;
  if exists (select 1 from public.prive_applications where professional_id = v_pro and status = 'pendente') then
    raise exception 'Sua candidatura já está em análise';
  end if;
  if p_nda_version is distinct from s.prive_nda_version then
    raise exception 'O termo de sigilo foi atualizado. Leia e aceite de novo.';
  end if;
  if length(trim(coalesce(p_message, ''))) < 20 then
    raise exception 'Conte um pouco mais sobre o seu trabalho';
  end if;
  insert into public.prive_applications (professional_id, message, portfolio, nda_version)
  values (v_pro, trim(p_message), nullif(trim(p_portfolio), ''), p_nda_version);
end $$;
revoke execute on function public.apply_prive(text, text, int) from public, anon;
grant execute on function public.apply_prive(text, text, int) to authenticated;

create function public.admin_decide_prive(p_application uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.prive_applications;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  update public.prive_applications
     set status = case when p_approve then 'aprovada' else 'recusada' end, note = nullif(trim(p_note), ''),
         decided_at = now(), decided_by = auth.uid()
   where id = p_application and status = 'pendente' returning * into a;
  if not found then
    raise exception 'Esta candidatura já foi decidida';
  end if;
  if p_approve then
    perform private.set_prive_pro(a.professional_id, true, false);
  end if;
  perform public.notify_user((select profile_id from public.professionals where id = a.professional_id), 'pro', 'prive',
    case when p_approve then 'Bem-vindo(a) ao Privé' else 'Sua candidatura ao Privé' end,
    case when p_approve then 'Seu selo Privé já aparece no app. Defina os preços e os horários reservados para começar.'
         else 'Desta vez sua candidatura não foi aprovada.' || coalesce(' ' || a.note, '') || ' Você pode tentar de novo.' end, '/prive');
end $$;
revoke execute on function public.admin_decide_prive(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decide_prive(uuid, boolean, text) to authenticated;

-- Convite direto da curadoria (sem passar pelos critérios) ou retirada do selo.
create function public.admin_set_prive_pro(p_professional uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.professionals;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  select * into v from public.professionals where id = p_professional;
  if not found or p_on is null then
    raise exception 'Profissional não encontrado';
  end if;
  if v.prive = p_on then
    return;
  end if;
  perform private.set_prive_pro(p_professional, p_on, true);
  if p_on then
    update public.prive_applications set status = 'aprovada', decided_at = now(), decided_by = auth.uid()
     where professional_id = p_professional and status = 'pendente';
  end if;
  perform public.notify_user(v.profile_id, 'pro', 'prive',
    case when p_on then 'Bem-vindo(a) ao Privé' else 'Selo Privé encerrado' end,
    case when p_on then 'A curadoria Tesourinha convidou você. Defina os preços e os horários reservados para começar.'
         else 'Seu perfil saiu da área Privé. Reservas já feitas continuam valendo.' end, '/prive');
end $$;
revoke execute on function public.admin_set_prive_pro(uuid, boolean) from public, anon;
grant execute on function public.admin_set_prive_pro(uuid, boolean) to authenticated;

-- Reavaliação: abaixo dos critérios por mais que o prazo de Ajustes, perde o selo.
create function public.review_prive_pros()
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_days int := (select prive_grace_days from public.app_settings where id = 1);
  n int := 0;
begin
  for r in select x.*, p.profile_id, t.meets from public.prive_pros x
             join public.professionals p on p.id = x.professional_id
             cross join lateral private.prive_pro_stats(x.professional_id) t
            where not x.exempt loop
    if r.meets then
      update public.prive_pros set below_since = null where professional_id = r.professional_id and below_since is not null;
    elsif r.below_since is null then
      update public.prive_pros set below_since = now() where professional_id = r.professional_id;
      perform public.notify_user(r.profile_id, 'pro', 'prive', 'Atenção ao seu selo Privé',
        format('Seus números estão abaixo dos critérios do Privé. Você tem %s dias para recuperar. Veja o que falta.', v_days), '/prive');
    elsif r.below_since < now() - make_interval(days => v_days) then
      perform private.set_prive_pro(r.professional_id, false, false);
      perform public.notify_user(r.profile_id, 'pro', 'prive', 'Selo Privé encerrado',
        'Os critérios não foram atingidos no prazo. Reservas já feitas continuam valendo, e você pode se candidatar de novo.', '/prive');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.review_prive_pros() from public, anon, authenticated;
select cron.schedule('reavaliacao-prive', '0 12 * * 1', $$select public.review_prive_pros()$$);  -- segundas, 9h em Brasília

-- ---------------------------------------------------------------------------------------------
-- 2. Membros Privé
-- ---------------------------------------------------------------------------------------------
create table public.prive_members (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  source text not null check (source in ('equipe', 'convite', 'pontos', 'gasto')),
  invited_by uuid references public.profiles (id) on delete set null,
  active boolean not null default true,     -- retirado pelo admin: não volta sozinho
  since timestamptz not null default now()
);
create index prive_members_invited_idx on public.prive_members (invited_by);
alter table public.prive_members enable row level security;
create policy "minha associação ao Privé" on public.prive_members for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
revoke all on public.prive_members from anon;
revoke insert, update, delete on public.prive_members from authenticated;

create table public.prive_invites (
  code text primary key default upper(encode(extensions.gen_random_bytes(5), 'hex')),
  created_by uuid not null references public.profiles (id) on delete cascade,
  from_team boolean not null default false,
  note text check (length(note) <= 120),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 days',
  used_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz
);
create index prive_invites_by_idx on public.prive_invites (created_by);
create index prive_invites_used_idx on public.prive_invites (used_by);
alter table public.prive_invites enable row level security;
create policy "convites que criei" on public.prive_invites for select to authenticated
  using (created_by = (select auth.uid()) or (select public.is_admin()));
revoke all on public.prive_invites from anon;
revoke insert, update, delete on public.prive_invites from authenticated;

create function private.is_prive_member(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.prive_members where user_id = p_user and active)
$$;
revoke execute on function private.is_prive_member(uuid) from public, anon, authenticated;

create function private.prive_client_stats(p_user uuid)
returns table (spent numeric, points int)
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(b.price) from public.bookings b
                    where b.user_id = p_user and b.status = 'concluido' and b.source = 'app' and b.starts_at > now() - interval '12 months'), 0),
         coalesce((select sum(l.delta) from public.points_ledger l
                    where l.user_id = p_user and l.delta > 0 and l.created_at > now() - interval '12 months'), 0)::int
$$;
revoke execute on function private.prive_client_stats(uuid) from public, anon, authenticated;

-- Atingiu um critério? Entra sozinho. 1.500 pontos no ano é o nível Ouro (points_summary).
create function private.prive_evaluate(p_user uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  m public.prive_members;
  s public.app_settings;
  t record;
  v_source text;
begin
  select * into m from public.prive_members where user_id = p_user;
  if found then
    return m.active;
  end if;
  select * into s from public.app_settings where id = 1;
  if p_user is null or s.prive_area <> 'ligada' then
    return false;
  end if;
  select * into t from private.prive_client_stats(p_user);
  v_source := case when t.spent >= s.prive_client_min_spent then 'gasto'
                   when s.prive_client_top_level and t.points >= 1500 then 'pontos' end;
  if v_source is null then
    return false;
  end if;
  insert into public.prive_members (user_id, source) values (p_user, v_source) on conflict do nothing;
  perform public.notify_user(p_user, 'cliente', 'prive', 'Você agora é Privé',
    'Conheça seus benefícios: profissionais selecionados, horários reservados e concierge.', '/prive');
  return true;
end $$;
revoke execute on function private.prive_evaluate(uuid) from public, anon, authenticated;

create function public.on_booking_prive_member()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'concluido' and old.status is distinct from 'concluido' and new.source = 'app' then
    perform private.prive_evaluate(new.user_id);
  end if;
  return null;
end $$;
revoke execute on function public.on_booking_prive_member() from public, anon, authenticated;
create trigger bookings_prive_member after update of status on public.bookings
  for each row execute function public.on_booking_prive_member();

-- App do cliente: situação, o que falta e, só para membros, o contato do concierge.
create function public.my_prive()
returns json language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_member boolean;
  s public.app_settings;
  m public.prive_members;
  t record;
begin
  if v_uid is null then
    raise exception 'Entre na sua conta';
  end if;
  v_member := private.prive_evaluate(v_uid);
  select * into s from public.app_settings where id = 1;
  select * into m from public.prive_members where user_id = v_uid;
  select * into t from private.prive_client_stats(v_uid);
  return json_build_object(
    'member', v_member, 'source', m.source, 'since', m.since,
    'spent', t.spent, 'points', t.points, 'top_level_at', 1500,
    'concierge_whatsapp', case when v_member then s.concierge_whatsapp end,
    'concierge_hours', case when v_member then s.concierge_hours end,
    'invites_left', case when v_member then greatest(0, s.prive_invites_per_member
       - (select count(*) from public.prive_invites i where i.created_by = v_uid and not i.from_team
             and (i.used_at is not null or i.expires_at > now()))) else 0 end);
end $$;
revoke execute on function public.my_prive() from public, anon;
grant execute on function public.my_prive() to authenticated;

create function public.create_prive_invite()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
begin
  if not private.is_prive_member(v_uid) then
    raise exception 'Só membros Privé convidam';
  end if;
  perform pg_advisory_xact_lock(hashtext('prive:' || v_uid::text));
  if (select count(*) from public.prive_invites where created_by = v_uid and not from_team and (used_at is not null or expires_at > now()))
     >= (select prive_invites_per_member from public.app_settings where id = 1) then
    raise exception 'Você já usou todos os seus convites';
  end if;
  insert into public.prive_invites (created_by) values (v_uid) returning code into v_code;
  return v_code;
end $$;
revoke execute on function public.create_prive_invite() from public, anon;
grant execute on function public.create_prive_invite() to authenticated;

create function public.admin_create_prive_invite(p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_code text;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  insert into public.prive_invites (created_by, from_team, note) values (auth.uid(), true, nullif(trim(p_note), '')) returning code into v_code;
  return v_code;
end $$;
revoke execute on function public.admin_create_prive_invite(text) from public, anon;
grant execute on function public.admin_create_prive_invite(text) to authenticated;

create function public.redeem_prive_invite(p_code text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  i public.prive_invites;
begin
  if v_uid is null then
    raise exception 'Entre na sua conta';
  end if;
  if (select prive_area from public.app_settings where id = 1) <> 'ligada' then
    raise exception 'A área Privé ainda não está aberta';
  end if;
  if exists (select 1 from public.prive_members where user_id = v_uid) then
    if private.is_prive_member(v_uid) then
      raise exception 'Você já é membro Privé';
    end if;
    raise exception 'Fale com a equipe Tesourinha para voltar ao Privé';
  end if;
  update public.prive_invites set used_by = v_uid, used_at = now()
   where code = upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')) and used_at is null and expires_at > now() and created_by <> v_uid
   returning * into i;
  if not found then
    raise exception 'Convite inválido ou vencido';
  end if;
  insert into public.prive_members (user_id, source, invited_by)
  values (v_uid, case when i.from_team then 'equipe' else 'convite' end, i.created_by);
end $$;
revoke execute on function public.redeem_prive_invite(text) from public, anon;
grant execute on function public.redeem_prive_invite(text) to authenticated;

create function public.admin_set_prive_member(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  if p_on then
    insert into public.prive_members (user_id, source) values (p_user, 'equipe')
    on conflict (user_id) do update set active = true;
    perform public.notify_user(p_user, 'cliente', 'prive', 'Você agora é Privé',
      'Conheça seus benefícios: profissionais selecionados, horários reservados e concierge.', '/prive');
  else
    update public.prive_members set active = false where user_id = p_user;
  end if;
end $$;
revoke execute on function public.admin_set_prive_member(uuid, boolean) from public, anon;
grant execute on function public.admin_set_prive_member(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Horários reservados e reserva pela área Privé
-- ---------------------------------------------------------------------------------------------
create table public.prive_hours (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  unique (professional_id, weekday, start_time)
);
alter table public.prive_hours enable row level security;
create policy "horários reservados visíveis" on public.prive_hours for select using (true);
create policy "meus horários reservados" on public.prive_hours for all to authenticated
  using (professional_id = (select public.my_professional_id()))
  with check (professional_id = (select public.my_professional_id()));

alter table public.bookings add column prive boolean not null default false;

-- Roda depois de bookings_guard_insert (ordem alfabética), com preço, origem e deslocamento já decididos.
create function public.guard_booking_prive()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s public.app_settings;
  v_pro boolean;
  v_price numeric;
  v_member boolean;
  v_local timestamp := new.starts_at at time zone 'America/Sao_Paulo';
begin
  new.prive := coalesce(new.prive, false);
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.source is distinct from 'app' then
    new.prive := false;
    return new;
  end if;
  select * into s from public.app_settings where id = 1;
  select prive into v_pro from public.professionals where id = new.professional_id;
  v_member := private.is_prive_member(auth.uid());

  if new.prive then
    if s.prive_area <> 'ligada' then
      raise exception 'A área Privé ainda não está recebendo reservas';
    end if;
    if not (v_member or s.prive_open_booking) then
      raise exception 'Reservas pela área Privé são só para membros';
    end if;
    select prive_price into v_price from public.professional_services
     where professional_id = new.professional_id and service_id = new.service_id;
    if not v_pro or v_price is null or new.pet_ids is not null then
      raise exception 'Este serviço não está na área Privé';
    end if;
    new.price := v_price + coalesce(new.travel_fee, 0);
  end if;

  if v_pro and not v_member and s.prive_area = 'ligada' and exists (
       select 1 from public.prive_hours h
        where h.professional_id = new.professional_id and h.weekday = extract(dow from v_local)
          and v_local::time >= h.start_time and v_local::time < h.end_time) then
    raise exception 'Este horário é reservado para membros Privé';
  end if;
  return new;
end $$;
revoke execute on function public.guard_booking_prive() from public, anon, authenticated;
create trigger bookings_guard_prive
  before insert on public.bookings
  for each row execute function public.guard_booking_prive();

-- Substitui a versão da 0027: a reserva não entra nem sai do Privé depois de feita.
create or replace function public.guard_booking_extras()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('tesourinha.ajuste', true), '') <> 'on'
     and (new.pet_ids, new.pet_stage, new.prive) is distinct from (old.pet_ids, old.pet_stage, old.prive) then
    raise exception 'Este campo do agendamento não pode ser alterado';
  end if;
  return new;
end $$;

-- Comissão da reserva Privé: vale a regra da vertical Privé, a não ser que haja acordo com o parceiro,
-- campanha em vigor ou benefício menor. Sem regra Privé cadastrada, vale a comissão normal do serviço.
create function private.commission_for_prive(p_professional uuid, p_service uuid, p_at timestamptz)
returns table (rule_id uuid, rule_name text, percent numeric, max_amount numeric)
language sql stable security definer set search_path = public as $$
  with normal as (
    select k.*, r.scope from private.commission_pick(p_professional, p_service, p_at, null, null) k
      left join public.commission_rules r on r.id = k.rule_id
  ), prive as (
    select r.* from public.commission_rules r
     where r.active and r.scope = 'vertical' and r.vertical = 'prive'
       and (r.starts_at is null or r.starts_at <= p_at) and (r.ends_at is null or r.ends_at > p_at)
     order by (r.kind = 'campanha') desc, case when r.kind = 'campanha' then r.percent end, r.starts_at desc nulls last, r.created_at desc
     limit 1
  )
  select u.id, u.name, u.percent, u.max_amount from (
    select 1 as ordem, n.rule_id as id, n.rule_name as name, n.percent, n.max_amount from normal n, prive p
     where p.kind <> 'campanha' and (n.rule_kind = 'campanha' or n.scope = 'parceiro' or (n.rule_kind = 'beneficio' and n.percent < p.percent))
    union all select 2, p.id, p.name, p.percent, p.max_amount from prive p
    union all select 3, n.rule_id, n.rule_name, n.percent, n.max_amount from normal n
  ) u order by u.ordem limit 1
$$;
revoke execute on function private.commission_for_prive(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Substitui a versão da 0027.
create or replace function public.set_booking_commission()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  new.commission_rule_id   := null;
  new.commission_rule_name := null;
  new.commission_percent   := null;
  new.commission_cap       := null;
  new.commission_on_travel := new.place <> 'local' and public.commission_on_travel();
  if new.source is distinct from 'app' then
    return new;
  end if;
  if new.prive then
    select * into r from private.commission_for_prive(new.professional_id, new.service_id, now());
  else
    select * into r from public.commission_rule_for(new.professional_id, new.service_id, now());
  end if;
  if found then
    new.commission_rule_id   := r.rule_id;
    new.commission_rule_name := r.rule_name;
    new.commission_percent   := r.percent;
    new.commission_cap       := r.max_amount;
  else
    new.commission_rule_name := 'Sem regra cadastrada';
    new.commission_percent   := 0;
  end if;
  return new;
end $$;
revoke execute on function public.set_booking_commission() from public, anon, authenticated;

-- O aviso antecipado da 0023 compara serviços do catálogo e não enxerga a vertical Privé.
create function public.announce_prive_commission()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}' end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}' end;
  p record;
begin
  if 'prive' not in (coalesce(o ->> 'vertical', ''), coalesce(n ->> 'vertical', ''))
     or (o - 'updated_at' - 'name' - 'notes') = (n - 'updated_at' - 'name' - 'notes') then
    return null;
  end if;
  for p in select profile_id from public.professionals where prive and active and profile_id is not null loop
    perform public.notify_user(p.profile_id, 'pro', 'comissao', 'Comissão da área Privé',
      'A comissão das reservas feitas pela área Privé mudou. Veja a taxa e a partir de quando vale. Reservas já feitas não mudam.', '/prive');
  end loop;
  return null;
end $$;
revoke execute on function public.announce_prive_commission() from public, anon, authenticated;
create trigger commission_rules_prive_notice after insert or update or delete on public.commission_rules
  for each row execute function public.announce_prive_commission();

-- App Pro: "Meu caminho para o Privé".
create function public.my_prive_path()
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_pro uuid := public.my_professional_id();
  s public.app_settings;
  t record;
  x public.prive_pros;
  a public.prive_applications;
begin
  if v_pro is null then
    raise exception 'Entre com sua conta de profissional';
  end if;
  select * into s from public.app_settings where id = 1;
  select * into t from private.prive_pro_stats(v_pro);
  select * into x from public.prive_pros where professional_id = v_pro;
  select * into a from public.prive_applications where professional_id = v_pro order by created_at desc limit 1;
  return json_build_object(
    'area', s.prive_area, 'prive', x.professional_id is not null, 'since', x.since,
    'below_until', x.below_since + make_interval(days => s.prive_grace_days),
    'rating', t.rating, 'reviews', t.reviews, 'done', t.done, 'cancel_percent', t.cancel_percent, 'meets', t.meets,
    'min_rating', s.prive_pro_min_rating, 'min_done', s.prive_pro_min_bookings, 'max_cancel', s.prive_pro_max_cancel,
    'application', case when a.id is not null then json_build_object('status', a.status, 'note', a.note, 'created_at', a.created_at) end,
    'nda', s.prive_nda, 'nda_version', s.prive_nda_version,
    'rules', (select coalesce(json_agg(json_build_object('percent', r.percent, 'cap', r.max_amount, 'starts_at', r.starts_at, 'ends_at', r.ends_at)
                       order by r.starts_at nulls first), '[]')
                from public.commission_rules r
               where r.active and r.scope = 'vertical' and r.vertical = 'prive' and (r.ends_at is null or r.ends_at > now())));
end $$;
revoke execute on function public.my_prive_path() from public, anon;
grant execute on function public.my_prive_path() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Sigilo: o aviso na tela do celular do profissional não mostra o nome do cliente Privé
-- ---------------------------------------------------------------------------------------------
create or replace function private.booking_client(b public.bookings)
returns text language sql stable security definer set search_path = public as $$
  select case when b.prive then 'Cliente Privé'
              else coalesce((select p.full_name from public.profiles p where p.id = b.user_id), b.client_name, 'Cliente') end
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Concierge e Garantia Privé
-- ---------------------------------------------------------------------------------------------
create table public.concierge_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('noiva', 'evento', 'viagem', 'outro', 'garantia')),
  wanted_on date,
  area text check (length(area) <= 120),
  booking_id uuid references public.bookings (id) on delete set null,
  status text not null default 'novo' check (status in ('novo', 'em_andamento', 'concluido', 'cancelado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concierge_requests_user_idx on public.concierge_requests (user_id, created_at desc);
create unique index concierge_requests_guarantee_idx on public.concierge_requests (booking_id) where kind = 'garantia';
create table public.concierge_messages (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.concierge_requests (id) on delete cascade,
  from_team boolean not null,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index concierge_messages_request_idx on public.concierge_messages (request_id, id);
alter table public.concierge_requests enable row level security;
alter table public.concierge_messages enable row level security;
create policy "meus pedidos ao concierge" on public.concierge_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "conversa do pedido" on public.concierge_messages for select to authenticated
  using ((select public.is_admin()) or exists (select 1 from public.concierge_requests r where r.id = request_id and r.user_id = (select auth.uid())));
revoke all on public.concierge_requests, public.concierge_messages from anon;
revoke insert, update, delete on public.concierge_requests, public.concierge_messages from authenticated;

create function public.open_concierge_request(p_kind text, p_details text, p_wanted_on date, p_area text, p_booking uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_days int := (select prive_guarantee_days from public.app_settings where id = 1);
begin
  if v_uid is null then
    raise exception 'Entre na sua conta';
  end if;
  if length(trim(coalesce(p_details, ''))) < 5 then
    raise exception 'Conte o que você precisa';
  end if;
  if p_kind = 'garantia' then
    -- Vale para quem reservou pela área Privé, mesmo que não seja mais membro.
    if not exists (select 1 from public.bookings b where b.id = p_booking and b.user_id = v_uid and b.prive and b.status = 'concluido'
                      and b.starts_at > now() - make_interval(days => v_days)) then
      raise exception 'A Garantia Privé vale por % dias depois de um atendimento reservado pela área Privé', v_days;
    end if;
    if exists (select 1 from public.concierge_requests where booking_id = p_booking and kind = 'garantia') then
      raise exception 'Você já acionou a garantia deste atendimento';
    end if;
  elsif not private.is_prive_member(v_uid) then
    raise exception 'O concierge é só para membros Privé';
  end if;
  if (select count(*) from public.concierge_requests where user_id = v_uid and status in ('novo', 'em_andamento')) >= 10 then
    raise exception 'Você já tem 10 pedidos abertos';
  end if;
  insert into public.concierge_requests (user_id, kind, wanted_on, area, booking_id)
  values (v_uid, p_kind, p_wanted_on, nullif(trim(p_area), ''), case when p_kind = 'garantia' then p_booking end) returning id into v_id;
  insert into public.concierge_messages (request_id, from_team, body) values (v_id, false, trim(p_details));
  return v_id;
end $$;
revoke execute on function public.open_concierge_request(text, text, date, text, uuid) from public, anon;
grant execute on function public.open_concierge_request(text, text, date, text, uuid) to authenticated;

create function public.concierge_say(p_request uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.concierge_requests;
  v_team boolean;
begin
  select * into r from public.concierge_requests where id = p_request;
  if not found or (r.user_id is distinct from auth.uid() and not public.is_admin()) then
    raise exception 'Pedido não encontrado';
  end if;
  v_team := r.user_id is distinct from auth.uid();
  if not v_team and r.status in ('concluido', 'cancelado') then
    raise exception 'Este pedido já foi encerrado. Abra um novo.';
  end if;
  insert into public.concierge_messages (request_id, from_team, body) values (p_request, v_team, trim(p_body));
  update public.concierge_requests
     set updated_at = now(), status = case when v_team and status = 'novo' then 'em_andamento' else status end
   where id = p_request;
  if v_team then
    perform public.notify_user(r.user_id, 'cliente', 'prive', 'Concierge Privé', left(trim(p_body), 140), '/concierge/' || p_request);
  end if;
end $$;
revoke execute on function public.concierge_say(uuid, text) from public, anon;
grant execute on function public.concierge_say(uuid, text) to authenticated;

create function public.admin_concierge_status(p_request uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.concierge_requests;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  update public.concierge_requests set status = p_status, updated_at = now()
   where id = p_request and status is distinct from p_status returning * into r;
  if found and p_status in ('concluido', 'cancelado') then
    perform public.notify_user(r.user_id, 'cliente', 'prive', 'Concierge Privé',
      case when p_status = 'concluido' then 'Seu pedido foi concluído. Se precisar de algo mais, é só abrir outro.'
           else 'Seu pedido foi encerrado. Veja a conversa para os detalhes.' end, '/concierge/' || p_request);
  end if;
end $$;
revoke execute on function public.admin_concierge_status(uuid, text) from public, anon;
grant execute on function public.admin_concierge_status(uuid, text) to authenticated;

-- Quem mudou o quê: selo, membros e candidaturas entram na auditoria.
create trigger prive_applications_audit after update on public.prive_applications for each row execute function public.audit_row();
create trigger prive_pros_audit after insert or delete on public.prive_pros for each row execute function public.audit_row();
create trigger prive_members_audit after insert or update on public.prive_members for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------------------------
-- 6. Exclusão de conta (0026): sai também do Privé
-- ---------------------------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_pro uuid;
begin
  if v_uid is null then
    raise exception 'Entre na sua conta para excluí-la';
  end if;
  for v_pro in select id from public.professionals where profile_id = v_uid loop
    delete from public.home_service_settings where professional_id = v_pro;
    delete from public.prive_applications where professional_id = v_pro;
    delete from public.prive_hours where professional_id = v_pro;
    perform private.set_prive_pro(v_pro, false, false);
  end loop;
  update public.professionals
     set active = false, home_service = false, phone = null, avatar_url = null, bio = ''
   where profile_id = v_uid;
  delete from auth.users where id = v_uid;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;


-- ======== 0029_equipe_painel.sql ========
-- Tesourinha Beauty · equipe do painel: administradores, subadministradores e operadores
--
-- Administrador (profiles.role = 'admin'): tudo, como antes. Só ele cria, muda e retira acessos.
-- Subadministrador: toda a operação, menos Comissões, Pagamentos, Ajustes e a própria equipe.
-- Operador: só as telas escolhidas pelo administrador, cada uma em 'ver' ou 'editar'.
--
-- is_admin() não muda de sentido. Quem não é administrador passa por panel_can(tela, edita?), em políticas
-- somadas às que já existiam. Comissões, pagamentos, ajustes e auditoria continuam só com is_admin().

-- ---------------------------------------------------------------
-- 1. Quem é da equipe
-- ---------------------------------------------------------------
create table public.panel_team (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  level text not null check (level in ('subadmin', 'operador')),
  modules jsonb not null default '{}',   -- só do operador: {"agendamentos": "editar", "loja": "ver"}
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index panel_team_created_by_idx on public.panel_team (created_by);
alter table public.panel_team enable row level security;
create policy "meu acesso ao painel" on public.panel_team for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
-- Só admin_set_team grava aqui.
revoke all on public.panel_team from anon;
revoke insert, update, delete, truncate on public.panel_team from authenticated;

/** Quem está logado pode abrir (ou editar) esta tela do painel? */
create function public.panel_can(p_module text, p_edit boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.panel_team t
     where t.user_id = auth.uid()
       and p_module in ('agendamentos', 'repasses', 'profissionais', 'servicos', 'prive', 'loja', 'cursos', 'vagas', 'usuarios', 'pontos')
       and (t.level = 'subadmin'
            or t.modules ->> p_module = 'editar'
            or (not p_edit and t.modules ->> p_module = 'ver')))
$$;
revoke execute on function public.panel_can(text, boolean) from public, anon;
grant execute on function public.panel_can(text, boolean) to authenticated, service_role;

/** Dá, muda ou retira (nível nulo) o acesso de alguém ao painel. */
create function public.admin_set_team(p_user uuid, p_level text, p_modules jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_old public.panel_team;
  v_role user_role;
  v_name text;
  v_modules jsonb := '{}';
  k text;
  v text;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  -- Uma mudança por vez, conferindo de novo depois da espera: dois administradores não se retiram ao mesmo tempo.
  perform pg_advisory_xact_lock(hashtext('equipe-painel'));
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  if p_user = auth.uid() then
    raise exception 'Você não pode mudar o próprio acesso. Peça a outro administrador.';
  end if;
  if p_level is not null and p_level not in ('admin', 'subadmin', 'operador') then
    raise exception 'Nível de acesso inválido';
  end if;
  select role, full_name into v_role, v_name from public.profiles where id = p_user for update;
  if not found then
    raise exception 'Usuário não encontrado';
  end if;

  if p_level = 'operador' then
    if jsonb_typeof(p_modules) is distinct from 'object' then
      raise exception 'Escolha as telas do operador';
    end if;
    for k, v in select * from jsonb_each_text(p_modules) loop
      if k not in ('agendamentos', 'repasses', 'profissionais', 'servicos', 'prive', 'loja', 'cursos', 'vagas', 'usuarios', 'pontos')
         or v is null or v not in ('ver', 'editar') then
        raise exception 'Tela ou permissão inválida: %', k;
      end if;
      -- Repasses e Usuários são telas de consulta.
      v_modules := v_modules || jsonb_build_object(k, case when k in ('repasses', 'usuarios') then 'ver' else v end);
    end loop;
    if v_modules = '{}' then
      raise exception 'Escolha pelo menos uma tela para o operador';
    end if;
  end if;

  select * into v_old from public.panel_team where user_id = p_user;
  if p_level in ('subadmin', 'operador') then
    insert into public.panel_team (user_id, level, modules, created_by) values (p_user, p_level, v_modules, auth.uid())
    on conflict (user_id) do update set level = excluded.level, modules = excluded.modules, updated_at = now();
  else
    delete from public.panel_team where user_id = p_user;
  end if;

  if p_level = 'admin' then
    update public.profiles set role = 'admin' where id = p_user and role <> 'admin';
  elsif v_role = 'admin' then
    -- Deixa de ser administrador e volta ao papel que tem no app.
    update public.profiles
       set role = case when exists (select 1 from public.professionals p where p.profile_id = p_user and p.status = 'aprovado')
                       then 'profissional'::user_role else 'cliente'::user_role end
     where id = p_user;
  end if;

  insert into public.audit_log (table_name, row_id, action, before, after, actor, actor_name)
  values ('equipe', p_user::text, 'alterou',
    jsonb_build_object('nome', v_name, 'nivel', case when v_role = 'admin' then 'admin' else v_old.level end, 'telas', v_old.modules),
    jsonb_build_object('nome', v_name, 'nivel', p_level, 'telas', case when p_level = 'operador' then v_modules end),
    auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), 'Usuário'));
end $$;
revoke execute on function public.admin_set_team(uuid, text, jsonb) from public, anon;
grant execute on function public.admin_set_team(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------
-- 2. Pessoas: cada tela enxerga só quem aparece nela
-- ---------------------------------------------------------------
create function leitura.pessoas_da_equipe()
returns setof uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where public.panel_can('usuarios') or public.panel_can('pontos') or public.panel_can('prive')
  union select user_id from public.bookings where user_id is not null and (public.panel_can('agendamentos') or public.panel_can('repasses'))
  union select user_id from public.enrollments where public.panel_can('cursos')
  union select user_id from public.applications where public.panel_can('vagas')
  union select user_id from public.orders where public.panel_can('loja')
$$;
revoke execute on function leitura.pessoas_da_equipe() from public, anon;
grant execute on function leitura.pessoas_da_equipe() to authenticated, service_role;
create policy "equipe vê as pessoas das suas telas" on public.profiles for select to authenticated
  using (id in (select leitura.pessoas_da_equipe()));

-- A equipe é escolhida pelo e-mail: acerta cópias antigas e impede que alguém troque o seu.
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;
create or replace function public.protect_profile_role()
returns trigger language plpgsql set search_path = public as $$
begin
  -- O e-mail do perfil é cópia do login: ninguém o troca por aqui para se passar por outra pessoa.
  if auth.uid() is not null then
    new.email := old.email;
  end if;
  if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Somente administradores podem alterar o papel do usuário';
    end if;
    if new.referral_code is distinct from old.referral_code or new.referred_by is distinct from old.referred_by then
      raise exception 'O código de indicação não pode ser alterado';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------
-- 3. Agendamentos e repasses
-- ---------------------------------------------------------------
create policy "equipe vê agendamentos" on public.bookings for select to authenticated
  using ((select public.panel_can('agendamentos') or public.panel_can('repasses')));
create policy "equipe muda agendamentos" on public.bookings for update to authenticated
  using ((select public.panel_can('agendamentos', true))) with check ((select public.panel_can('agendamentos', true)));
create policy "equipe vê os pets do atendimento" on public.booking_pets for select to authenticated
  using ((select public.panel_can('agendamentos')));

create or replace function public.guard_booking_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro uuid;
begin
  if auth.uid() is null or public.is_admin() or pg_trigger_depth() > 1
     or current_setting('tesourinha.pagamento', true) = 'on'
     or current_setting('tesourinha.ajuste', true) = 'on' then
    return new;
  end if;

  v_pro := public.my_professional_id();
  if v_pro is not null and old.professional_id = v_pro then
    if new.user_id is distinct from old.user_id
       or new.professional_id is distinct from old.professional_id
       or new.source is distinct from old.source
       or new.created_at is distinct from old.created_at
       or (old.source = 'app' and (new.price is distinct from old.price
                                   or new.service_id is distinct from old.service_id)) then
      raise exception 'Este campo do agendamento não pode ser alterado';
    end if;
    if new.status = 'concluido' and old.status is distinct from 'concluido'
       and (new.starts_at at time zone 'America/Sao_Paulo')::date
           > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'Só dá para concluir no dia do atendimento ou depois';
    end if;
    return new;
  end if;

  -- Equipe do painel: muda só a situação. No próprio agendamento valem as regras de cliente, abaixo.
  if old.user_id is distinct from auth.uid() and public.panel_can('agendamentos', true) then
    if (to_jsonb(new) - 'status' - 'commission_amount') is distinct from (to_jsonb(old) - 'status' - 'commission_amount') then
      raise exception 'A equipe só muda a situação do agendamento';
    end if;
    return new;
  end if;

  -- Cliente: somente confirmado -> cancelado, sem tocar em nenhum outro campo.
  -- commission_amount é calculada pelo banco e ainda vem vazia aqui; fica fora da comparação.
  if (to_jsonb(new) - 'status' - 'commission_amount') is distinct from (to_jsonb(old) - 'status' - 'commission_amount')
     or not (old.status = 'confirmado' and new.status = 'cancelado') then
    raise exception 'Você só pode cancelar um agendamento confirmado';
  end if;
  return new;
end $$;

create or replace function public.settle_booking_cancel()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_paid numeric;
  v_keep numeric := 0;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.refund_status is not null then
    raise exception 'Este agendamento já teve devolução pelo app e não pode ser reaberto';
  end if;
  if new.status not in ('cancelado', 'nao_compareceu') then
    if old.status in ('cancelado', 'nao_compareceu') then
      new.cancelled_by := null;
      new.cancelled_at := null;
      new.retained_amount := null;
    end if;
    return new;
  end if;

  if new.status = 'nao_compareceu' and now() < old.starts_at and auth.uid() is not null and not public.is_admin() then
    raise exception 'Só dá para marcar falta depois do horário marcado';
  end if;

  new.cancelled_at := now();
  new.cancelled_by := case
    when auth.uid() is null then 'sistema'
    when public.is_admin() then 'admin'
    when public.my_professional_id() is not distinct from old.professional_id then 'profissional'
    when old.user_id is distinct from auth.uid() and public.panel_can('agendamentos', true) then 'admin'
    else 'cliente' end;

  if old.payment_method = 'mercadopago' and old.payment_status = 'aprovado' then
    v_paid := coalesce(old.paid_amount, 0);
    if new.status = 'nao_compareceu' then
      v_keep := least(coalesce(old.deposit_amount, 0), v_paid);
    elsif new.cancelled_by = 'cliente' and now() > coalesce(old.free_cancel_until, old.starts_at) then
      v_keep := least(coalesce(old.deposit_amount, 0), v_paid);
    end if;
    new.retained_amount := v_keep;
    if round(v_paid - v_keep, 2) > 0 then
      new.refund_amount := round(v_paid - v_keep, 2);
      new.refund_status := 'pendente';
    end if;
  end if;
  return new;
end $$;

create or replace function public.admin_partner_statements(p_from timestamp with time zone, p_to timestamp with time zone)
returns TABLE(professional_id uuid, atendimentos integer, bruto numeric, pago_app numeric, pago_local numeric, devolvido numeric, comissao numeric, comissao_local numeric, taxa numeric, liquido_app numeric, a_liberar numeric, estimado boolean) language plpgsql stable set search_path = public as $$
begin
  if not public.panel_can('repasses') then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  return query
  select p.id, count(*)::int, sum(s.bruto), sum(s.pago_app), sum(s.pago_local), sum(s.devolvido),
         sum(s.comissao), sum(s.comissao_local), sum(s.taxa), sum(s.liquido_app),
         coalesce(sum(s.liquido_app) filter (where s.repasse_status in ('a_liberar', 'aguardando')), 0),
         bool_or(s.estimado)
    from public.professionals p
    cross join lateral public.partner_statement(p.id, p_from, p_to) s
   group by p.id;
end $$;

create or replace function public.partner_statement(p_professional uuid, p_from timestamp with time zone, p_to timestamp with time zone)
returns TABLE(booking_id uuid, starts_at timestamp with time zone, status text, service_id uuid, user_id uuid, payment_method text, payment_plan text, payment_status text, bruto numeric, pago_app numeric, pago_local numeric, devolvido numeric, comissao numeric, comissao_local numeric, taxa numeric, liquido_app numeric, repasse_em timestamp with time zone, repasse_status text, estimado boolean) language plpgsql stable set search_path = public as $$
begin
  if not public.panel_can('repasses') and p_professional is distinct from public.my_professional_id() then
    raise exception 'Você só vê o extrato do seu próprio cadastro';
  end if;
  return query
  with b as (
    select bk.*,
           case when bk.payment_method = 'mercadopago' and bk.payment_status in ('aprovado', 'estornado')
                then coalesce(bk.paid_amount, 0) else 0 end as v_paid,
           case when bk.refund_status in ('feito', 'pendente') then coalesce(bk.refund_amount, 0) else 0 end as v_refund
      from public.bookings bk
     where bk.professional_id = p_professional
       and bk.source = 'app'
       and bk.starts_at >= p_from and bk.starts_at < p_to
       and (bk.status = 'concluido'
            or (bk.status in ('cancelado', 'nao_compareceu') and bk.payment_method = 'mercadopago'
                and bk.payment_status in ('aprovado', 'estornado')))
  ), c as (
    select b.*,
           greatest(b.v_paid - b.v_refund, 0) as v_kept,
           -- Comissão descontada pelo app: a informada pelo Mercado Pago; sem ela, a da reserva
           -- (proporcional ao que ficou, em devolução parcial). Devolução total: nada.
           case when b.v_paid = 0 or b.v_paid - b.v_refund <= 0.009 then 0
                when b.mp_app_fee_amount is not null and b.v_refund = 0 then b.mp_app_fee_amount
                else round(least(coalesce(b.commission_amount, 0), b.v_paid)
                           * (b.v_paid - b.v_refund) / nullif(b.v_paid, 0), 2) end as v_comm
      from b
  )
  select c.id, c.starts_at, c.status::text, c.service_id, c.user_id,
         c.payment_method, c.payment_plan, c.payment_status,
         case when c.status = 'concluido' then coalesce(c.price, 0) else c.v_kept end,
         c.v_paid,
         case when c.status = 'concluido' then greatest(coalesce(c.price, 0) - c.v_paid, 0) else 0 end,
         c.v_refund,
         c.v_comm,
         case when c.v_paid = 0 then coalesce(c.commission_amount, 0)
              when c.status = 'concluido' and c.v_refund = 0 then greatest(coalesce(c.commission_amount, 0) - c.v_comm, 0)
              else 0 end,
         case when c.v_kept > 0 then coalesce(c.mp_fee_amount, 0) else 0 end,
         case when c.v_kept > 0 then c.v_kept - c.v_comm - coalesce(c.mp_fee_amount, 0) else 0 end,
         c.money_release_date,
         case when c.v_paid = 0 then null
              when c.v_kept <= 0 then 'devolvido'
              when c.money_release_date is null then 'aguardando'
              when c.money_release_date <= now() then 'liberado'
              else 'a_liberar' end,
         c.v_paid > 0 and (c.mp_app_fee_amount is null or c.mp_fee_amount is null or (c.v_refund > 0 and c.v_kept > 0))
    from c
   order by c.starts_at;
end $$;

-- ---------------------------------------------------------------
-- 4. Profissionais e serviços
-- ---------------------------------------------------------------
create policy "equipe vê profissionais" on public.professionals for select to authenticated
  using ((select public.panel_can('profissionais') or public.panel_can('agendamentos') or public.panel_can('repasses')
              or public.panel_can('servicos') or public.panel_can('prive')));
create policy "equipe cadastra profissionais" on public.professionals for insert to authenticated
  with check (profile_id is null and (select public.panel_can('profissionais', true)));
create policy "equipe edita profissionais" on public.professionals for update to authenticated
  using ((select public.panel_can('profissionais', true))) with check ((select public.panel_can('profissionais', true)));
create policy "equipe edita serviços do profissional" on public.professional_services for all to authenticated
  using ((select public.panel_can('profissionais', true))) with check ((select public.panel_can('profissionais', true)));
create policy "equipe edita horários" on public.working_hours for all to authenticated
  using ((select public.panel_can('profissionais', true))) with check ((select public.panel_can('profissionais', true)));

create or replace function public.protect_professional_fields()
returns trigger language plpgsql set search_path = public as $$
declare
  -- Equipe do painel com edição em Profissionais; nunca no próprio cadastro.
  v_team boolean;
begin
  new.city  := nullif(trim(new.city), '');
  new.state := nullif(upper(trim(new.state)), '');
  if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin() then
    v_team := old.profile_id is distinct from auth.uid() and public.panel_can('profissionais', true);
    if new.rating is distinct from old.rating
       or new.reviews_count is distinct from old.reviews_count
       or new.profile_id is distinct from old.profile_id
       or (not v_team and (new.status is distinct from old.status
                           or new.tesourinha_alumni is distinct from old.tesourinha_alumni
                           or new.alumni_claimed is distinct from old.alumni_claimed
                           or new.approved_at is distinct from old.approved_at)) then
      raise exception 'Somente administradores podem alterar estes campos do profissional';
    end if;
    if not v_team and old.approved_at is not null and (new.city, new.state) is distinct from (old.city, old.state) then
      raise exception 'Depois da aprovação, só a equipe Tesourinha altera a cidade';
    end if;
  end if;
  if new.status = 'aprovado' and new.approved_at is null then
    new.approved_at := now();
  end if;
  return new;
end $$;

create or replace function public.on_professional_alumni()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.city  := nullif(trim(new.city), '');
  new.state := nullif(upper(trim(new.state)), '');
  if auth.uid() is not null and not public.is_admin() then
    -- Cadastro feito pela equipe no painel (sem dono) já entra aprovado e com o selo conferido.
    if new.profile_id is not null or not public.panel_can('profissionais', true) then
      new.alumni_claimed    := coalesce(new.tesourinha_alumni, false) or coalesce(new.alumni_claimed, false);
      new.tesourinha_alumni := false;
      new.approved_at       := null;
    end if;
    new.rating            := 5.0;
    new.reviews_count     := 0;
    new.slug              := null;
  end if;
  if new.status = 'aprovado' then
    new.approved_at := coalesce(new.approved_at, now());
  end if;
  if exists (select 1 from public.enrollments e where e.user_id = new.profile_id and e.status = 'concluído') then
    new.tesourinha_alumni := true;
  end if;
  return new;
end $$;

create policy "equipe vê serviços" on public.services for select to authenticated
  using ((select public.panel_can('servicos') or public.panel_can('profissionais') or public.panel_can('agendamentos') or public.panel_can('repasses')));
create policy "equipe cria serviços" on public.services for insert to authenticated
  with check ((select public.panel_can('servicos', true)));
create policy "equipe edita serviços" on public.services for update to authenticated
  using ((select public.panel_can('servicos', true))) with check ((select public.panel_can('servicos', true)));

-- ---------------------------------------------------------------
-- 5. Privé
-- ---------------------------------------------------------------
create policy "equipe vê candidaturas" on public.prive_applications for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê selos" on public.prive_pros for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê membros" on public.prive_members for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê convites" on public.prive_invites for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê pedidos ao concierge" on public.concierge_requests for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê conversas do concierge" on public.concierge_messages for select to authenticated using ((select public.panel_can('prive')));

create or replace function public.admin_concierge_status(p_request uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.concierge_requests;
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  update public.concierge_requests set status = p_status, updated_at = now()
   where id = p_request and status is distinct from p_status returning * into r;
  if found and p_status in ('concluido', 'cancelado') then
    perform public.notify_user(r.user_id, 'cliente', 'prive', 'Concierge Privé',
      case when p_status = 'concluido' then 'Seu pedido foi concluído. Se precisar de algo mais, é só abrir outro.'
           else 'Seu pedido foi encerrado. Veja a conversa para os detalhes.' end, '/concierge/' || p_request);
  end if;
end $$;

create or replace function public.admin_create_prive_invite(p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_code text;
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  insert into public.prive_invites (created_by, from_team, note) values (auth.uid(), true, nullif(trim(p_note), '')) returning code into v_code;
  return v_code;
end $$;

create or replace function public.admin_decide_prive(p_application uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.prive_applications;
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  if (select a2.professional_id from public.prive_applications a2 where a2.id = p_application) = public.my_professional_id() and not public.is_admin() then
    raise exception 'Outra pessoa da equipe precisa analisar a sua candidatura';
  end if;
  update public.prive_applications
     set status = case when p_approve then 'aprovada' else 'recusada' end, note = nullif(trim(p_note), ''),
         decided_at = now(), decided_by = auth.uid()
   where id = p_application and status = 'pendente' returning * into a;
  if not found then
    raise exception 'Esta candidatura já foi decidida';
  end if;
  if p_approve then
    perform private.set_prive_pro(a.professional_id, true, false);
  end if;
  perform public.notify_user((select profile_id from public.professionals where id = a.professional_id), 'pro', 'prive',
    case when p_approve then 'Bem-vindo(a) ao Privé' else 'Sua candidatura ao Privé' end,
    case when p_approve then 'Seu selo Privé já aparece no app. Defina os preços e os horários reservados para começar.'
         else 'Desta vez sua candidatura não foi aprovada.' || coalesce(' ' || a.note, '') || ' Você pode tentar de novo.' end, '/prive');
end $$;

create or replace function public.admin_set_prive_member(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  if p_user = auth.uid() and not public.is_admin() then
    raise exception 'Outra pessoa da equipe precisa mudar o seu acesso ao Privé';
  end if;
  if p_on then
    insert into public.prive_members (user_id, source) values (p_user, 'equipe')
    on conflict (user_id) do update set active = true;
    perform public.notify_user(p_user, 'cliente', 'prive', 'Você agora é Privé',
      'Conheça seus benefícios: profissionais selecionados, horários reservados e concierge.', '/prive');
  else
    update public.prive_members set active = false where user_id = p_user;
  end if;
end $$;

create or replace function public.admin_set_prive_pro(p_professional uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.professionals;
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  if p_professional = public.my_professional_id() and not public.is_admin() then
    raise exception 'Outra pessoa da equipe precisa mudar o seu selo';
  end if;
  select * into v from public.professionals where id = p_professional;
  if not found or p_on is null then
    raise exception 'Profissional não encontrado';
  end if;
  if v.prive = p_on then
    return;
  end if;
  perform private.set_prive_pro(p_professional, p_on, true);
  if p_on then
    update public.prive_applications set status = 'aprovada', decided_at = now(), decided_by = auth.uid()
     where professional_id = p_professional and status = 'pendente';
  end if;
  perform public.notify_user(v.profile_id, 'pro', 'prive',
    case when p_on then 'Bem-vindo(a) ao Privé' else 'Selo Privé encerrado' end,
    case when p_on then 'A curadoria Tesourinha convidou você. Defina os preços e os horários reservados para começar.'
         else 'Seu perfil saiu da área Privé. Reservas já feitas continuam valendo.' end, '/prive');
end $$;

create or replace function public.concierge_say(p_request uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.concierge_requests;
  v_team boolean;
begin
  select * into r from public.concierge_requests where id = p_request;
  if not found or (r.user_id is distinct from auth.uid() and not public.panel_can('prive', true)) then
    raise exception 'Pedido não encontrado';
  end if;
  v_team := r.user_id is distinct from auth.uid();
  if not v_team and r.status in ('concluido', 'cancelado') then
    raise exception 'Este pedido já foi encerrado. Abra um novo.';
  end if;
  insert into public.concierge_messages (request_id, from_team, body) values (p_request, v_team, trim(p_body));
  update public.concierge_requests
     set updated_at = now(), status = case when v_team and status = 'novo' then 'em_andamento' else status end
   where id = p_request;
  if v_team then
    perform public.notify_user(r.user_id, 'cliente', 'prive', 'Concierge Privé', left(trim(p_body), 140), '/concierge/' || p_request);
  end if;
end $$;

-- ---------------------------------------------------------------
-- 6. Loja
-- ---------------------------------------------------------------
create policy "equipe vê produtos" on public.products for select to authenticated using ((select public.panel_can('loja')));
create policy "equipe cria produtos" on public.products for insert to authenticated with check ((select public.panel_can('loja', true)));
create policy "equipe edita produtos" on public.products for update to authenticated
  using ((select public.panel_can('loja', true))) with check ((select public.panel_can('loja', true)));
create policy "equipe configura a loja" on public.store_settings for update to authenticated
  using ((select public.panel_can('loja', true))) with check ((select public.panel_can('loja', true)));
create policy "equipe vê pedidos" on public.orders for select to authenticated using ((select public.panel_can('loja')));
create policy "equipe vê itens" on public.order_items for select to authenticated using ((select public.panel_can('loja')));
-- Ninguém da equipe dá andamento ao próprio pedido.
create policy "equipe dá andamento aos pedidos" on public.orders for update to authenticated
  using (user_id <> (select auth.uid()) and (select public.panel_can('loja', true)))
  with check (user_id <> (select auth.uid()) and (select public.panel_can('loja', true)));

-- A equipe muda a situação do pedido, nunca valores, itens ou dono.
create function public.guard_order_team()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or old.user_id = auth.uid() or pg_trigger_depth() > 1 or public.is_admin() then
    return new;
  end if;
  if (to_jsonb(new) - array['status', 'payment_status', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'payment_status', 'updated_at']) then
    raise exception 'A equipe só muda a situação do pedido';
  end if;
  return new;
end $$;
revoke execute on function public.guard_order_team() from public, anon, authenticated;
-- Ordem alfabética: roda antes de orders_status.
create trigger orders_guard_team before update on public.orders
  for each row execute function public.guard_order_team();

-- ---------------------------------------------------------------
-- 7. Cursos
-- ---------------------------------------------------------------
create policy "equipe vê cursos" on public.courses for select to authenticated using ((select public.panel_can('cursos')));
create policy "equipe cria cursos" on public.courses for insert to authenticated with check ((select public.panel_can('cursos', true)));
create policy "equipe edita cursos" on public.courses for update to authenticated
  using ((select public.panel_can('cursos', true))) with check ((select public.panel_can('cursos', true)));
create policy "equipe vê inscrições" on public.enrollments for select to authenticated using ((select public.panel_can('cursos')));
-- Ninguém da equipe emite o próprio certificado.
create policy "equipe edita inscrições" on public.enrollments for update to authenticated
  using (user_id <> (select auth.uid()) and (select public.panel_can('cursos', true)))
  with check (user_id <> (select auth.uid()) and (select public.panel_can('cursos', true)));
create policy "equipe vê aulas" on public.course_classes for select to authenticated using ((select public.panel_can('cursos')));
create policy "equipe edita aulas" on public.course_classes for all to authenticated
  using ((select public.panel_can('cursos', true))) with check ((select public.panel_can('cursos', true)));
create policy "equipe vê presença" on public.attendance for select to authenticated using ((select public.panel_can('cursos')));
create policy "equipe edita presença" on public.attendance for all to authenticated
  using ((select public.panel_can('cursos', true))) with check ((select public.panel_can('cursos', true)));
create policy "equipe vê materiais" on public.course_materials for select to authenticated using ((select public.panel_can('cursos')));
create policy "equipe edita materiais" on public.course_materials for all to authenticated
  using ((select public.panel_can('cursos', true))) with check ((select public.panel_can('cursos', true)));

create or replace function leitura.vagas_ocupadas()
returns TABLE(course_id uuid, taken integer) language sql stable security definer set search_path = public as $$
  select c.id, count(e.id) filter (where e.status in ('inscrito', 'concluído'))::int
    from public.courses c
    left join public.enrollments e on e.course_id = c.id
   where c.published or public.panel_can('cursos')
   group by c.id
$$;

-- ---------------------------------------------------------------
-- 8. Vagas
-- ---------------------------------------------------------------
create policy "equipe vê vagas" on public.jobs for select to authenticated using ((select public.panel_can('vagas')));
create policy "equipe cria vagas" on public.jobs for insert to authenticated with check ((select public.panel_can('vagas', true)));
create policy "equipe edita vagas" on public.jobs for update to authenticated
  using ((select public.panel_can('vagas', true))) with check ((select public.panel_can('vagas', true)));
create policy "equipe vê candidaturas" on public.applications for select to authenticated using ((select public.panel_can('vagas')));
create policy "equipe move candidaturas" on public.applications for update to authenticated
  using ((select public.panel_can('vagas', true))) with check ((select public.panel_can('vagas', true)));

-- ---------------------------------------------------------------
-- 9. Pontos
-- ---------------------------------------------------------------
create policy "equipe edita regras" on public.points_rules for update to authenticated
  using ((select public.panel_can('pontos', true))) with check ((select public.panel_can('pontos', true)));
create policy "equipe vê o extrato" on public.points_ledger for select to authenticated using ((select public.panel_can('pontos')));
-- Só ajuste manual, e nunca para si. Fica registrado quem lançou.
create policy "equipe lança ajustes" on public.points_ledger for insert to authenticated
  with check (reason = 'ajuste' and user_id <> (select auth.uid()) and (select public.panel_can('pontos', true)));
create trigger points_ledger_audit after insert on public.points_ledger
  for each row when (new.reason = 'ajuste') execute function public.audit_row();

create or replace function public.points_summary(p_user uuid DEFAULT auth.uid())
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_spent int;
  v_balance int := 0;
  v_year int;
  v_expiring int := 0;
  r record;
  v_use int;
  v_left int;
  v_level text;
  v_next int;
begin
  if p_user is null or (p_user is distinct from auth.uid() and not public.panel_can('pontos')) then
    raise exception 'Sem acesso';
  end if;
  select coalesce(-sum(delta), 0) into v_spent from public.points_ledger where user_id = p_user and delta < 0;
  for r in select delta, expires_at from public.points_ledger where user_id = p_user and delta > 0 order by created_at loop
    v_use := least(r.delta, v_spent);
    v_spent := v_spent - v_use;
    v_left := r.delta - v_use;
    if r.expires_at is null or r.expires_at > now() then
      v_balance := v_balance + v_left;
      if r.expires_at is not null and r.expires_at <= now() + interval '30 days' then
        v_expiring := v_expiring + v_left;
      end if;
    end if;
  end loop;
  select coalesce(sum(delta), 0) into v_year from public.points_ledger
   where user_id = p_user and delta > 0 and created_at > now() - interval '12 months';
  v_level := case when v_year >= 1500 then 'Ouro' when v_year >= 500 then 'Prata' else 'Bronze' end;
  v_next := case when v_year >= 1500 then null when v_year >= 500 then 1500 else 500 end;
  return json_build_object('balance', v_balance, 'year_points', v_year, 'level', v_level,
    'next_level_at', v_next, 'expiring_30d', v_expiring);
end $$;

-- ---------------------------------------------------------------
-- 10. Arquivos: fotos do painel (pasta admin/) e materiais dos cursos
-- ---------------------------------------------------------------
create policy "fotos_equipe_envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = 'admin'
    and (select public.panel_can('profissionais', true) or public.panel_can('cursos', true) or public.panel_can('loja', true)));
create policy "materiais_equipe_le" on storage.objects for select to authenticated
  using (bucket_id = 'materiais' and (select public.panel_can('cursos')));
create policy "materiais_equipe_envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'materiais' and (select public.panel_can('cursos', true)));
