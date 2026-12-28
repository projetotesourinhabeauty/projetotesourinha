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
