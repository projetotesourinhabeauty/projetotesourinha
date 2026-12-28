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
