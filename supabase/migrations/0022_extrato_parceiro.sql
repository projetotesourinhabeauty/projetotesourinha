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
