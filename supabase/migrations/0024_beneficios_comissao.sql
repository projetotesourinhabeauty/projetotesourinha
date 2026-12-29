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
