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
