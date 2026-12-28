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
