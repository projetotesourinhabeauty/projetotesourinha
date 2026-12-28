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
