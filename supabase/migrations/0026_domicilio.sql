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
