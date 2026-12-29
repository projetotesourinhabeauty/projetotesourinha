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
