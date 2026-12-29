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
