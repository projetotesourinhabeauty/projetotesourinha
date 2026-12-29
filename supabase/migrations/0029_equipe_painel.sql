-- Tesourinha Beauty · equipe do painel: administradores, subadministradores e operadores
--
-- Administrador (profiles.role = 'admin'): tudo, como antes. Só ele cria, muda e retira acessos.
-- Subadministrador: toda a operação, menos Comissões, Pagamentos, Ajustes e a própria equipe.
-- Operador: só as telas escolhidas pelo administrador, cada uma em 'ver' ou 'editar'.
--
-- is_admin() não muda de sentido. Quem não é administrador passa por panel_can(tela, edita?), em políticas
-- somadas às que já existiam. Comissões, pagamentos, ajustes e auditoria continuam só com is_admin().

-- ---------------------------------------------------------------
-- 1. Quem é da equipe
-- ---------------------------------------------------------------
create table public.panel_team (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  level text not null check (level in ('subadmin', 'operador')),
  modules jsonb not null default '{}',   -- só do operador: {"agendamentos": "editar", "loja": "ver"}
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index panel_team_created_by_idx on public.panel_team (created_by);
alter table public.panel_team enable row level security;
create policy "meu acesso ao painel" on public.panel_team for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
-- Só admin_set_team grava aqui.
revoke all on public.panel_team from anon;
revoke insert, update, delete, truncate on public.panel_team from authenticated;

/** Quem está logado pode abrir (ou editar) esta tela do painel? */
create function public.panel_can(p_module text, p_edit boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.panel_team t
     where t.user_id = auth.uid()
       and p_module in ('agendamentos', 'repasses', 'profissionais', 'servicos', 'prive', 'loja', 'cursos', 'vagas', 'usuarios', 'pontos')
       and (t.level = 'subadmin'
            or t.modules ->> p_module = 'editar'
            or (not p_edit and t.modules ->> p_module = 'ver')))
$$;
revoke execute on function public.panel_can(text, boolean) from public, anon;
grant execute on function public.panel_can(text, boolean) to authenticated, service_role;

/** Dá, muda ou retira (nível nulo) o acesso de alguém ao painel. */
create function public.admin_set_team(p_user uuid, p_level text, p_modules jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_old public.panel_team;
  v_role user_role;
  v_name text;
  v_modules jsonb := '{}';
  k text;
  v text;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  -- Uma mudança por vez, conferindo de novo depois da espera: dois administradores não se retiram ao mesmo tempo.
  perform pg_advisory_xact_lock(hashtext('equipe-painel'));
  if not public.is_admin() then
    raise exception 'Somente administradores';
  end if;
  if p_user = auth.uid() then
    raise exception 'Você não pode mudar o próprio acesso. Peça a outro administrador.';
  end if;
  if p_level is not null and p_level not in ('admin', 'subadmin', 'operador') then
    raise exception 'Nível de acesso inválido';
  end if;
  select role, full_name into v_role, v_name from public.profiles where id = p_user for update;
  if not found then
    raise exception 'Usuário não encontrado';
  end if;

  if p_level = 'operador' then
    if jsonb_typeof(p_modules) is distinct from 'object' then
      raise exception 'Escolha as telas do operador';
    end if;
    for k, v in select * from jsonb_each_text(p_modules) loop
      if k not in ('agendamentos', 'repasses', 'profissionais', 'servicos', 'prive', 'loja', 'cursos', 'vagas', 'usuarios', 'pontos')
         or v is null or v not in ('ver', 'editar') then
        raise exception 'Tela ou permissão inválida: %', k;
      end if;
      -- Repasses e Usuários são telas de consulta.
      v_modules := v_modules || jsonb_build_object(k, case when k in ('repasses', 'usuarios') then 'ver' else v end);
    end loop;
    if v_modules = '{}' then
      raise exception 'Escolha pelo menos uma tela para o operador';
    end if;
  end if;

  select * into v_old from public.panel_team where user_id = p_user;
  if p_level in ('subadmin', 'operador') then
    insert into public.panel_team (user_id, level, modules, created_by) values (p_user, p_level, v_modules, auth.uid())
    on conflict (user_id) do update set level = excluded.level, modules = excluded.modules, updated_at = now();
  else
    delete from public.panel_team where user_id = p_user;
  end if;

  if p_level = 'admin' then
    update public.profiles set role = 'admin' where id = p_user and role <> 'admin';
  elsif v_role = 'admin' then
    -- Deixa de ser administrador e volta ao papel que tem no app.
    update public.profiles
       set role = case when exists (select 1 from public.professionals p where p.profile_id = p_user and p.status = 'aprovado')
                       then 'profissional'::user_role else 'cliente'::user_role end
     where id = p_user;
  end if;

  insert into public.audit_log (table_name, row_id, action, before, after, actor, actor_name)
  values ('equipe', p_user::text, 'alterou',
    jsonb_build_object('nome', v_name, 'nivel', case when v_role = 'admin' then 'admin' else v_old.level end, 'telas', v_old.modules),
    jsonb_build_object('nome', v_name, 'nivel', p_level, 'telas', case when p_level = 'operador' then v_modules end),
    auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), 'Usuário'));
end $$;
revoke execute on function public.admin_set_team(uuid, text, jsonb) from public, anon;
grant execute on function public.admin_set_team(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------
-- 2. Pessoas: cada tela enxerga só quem aparece nela
-- ---------------------------------------------------------------
create function leitura.pessoas_da_equipe()
returns setof uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where public.panel_can('usuarios') or public.panel_can('pontos') or public.panel_can('prive')
  union select user_id from public.bookings where user_id is not null and (public.panel_can('agendamentos') or public.panel_can('repasses'))
  union select user_id from public.enrollments where public.panel_can('cursos')
  union select user_id from public.applications where public.panel_can('vagas')
  union select user_id from public.orders where public.panel_can('loja')
$$;
revoke execute on function leitura.pessoas_da_equipe() from public, anon;
grant execute on function leitura.pessoas_da_equipe() to authenticated, service_role;
create policy "equipe vê as pessoas das suas telas" on public.profiles for select to authenticated
  using (id in (select leitura.pessoas_da_equipe()));

-- A equipe é escolhida pelo e-mail: acerta cópias antigas e impede que alguém troque o seu.
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;
create or replace function public.protect_profile_role()
returns trigger language plpgsql set search_path = public as $$
begin
  -- O e-mail do perfil é cópia do login: ninguém o troca por aqui para se passar por outra pessoa.
  if auth.uid() is not null then
    new.email := old.email;
  end if;
  if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Somente administradores podem alterar o papel do usuário';
    end if;
    if new.referral_code is distinct from old.referral_code or new.referred_by is distinct from old.referred_by then
      raise exception 'O código de indicação não pode ser alterado';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------
-- 3. Agendamentos e repasses
-- ---------------------------------------------------------------
create policy "equipe vê agendamentos" on public.bookings for select to authenticated
  using ((select public.panel_can('agendamentos') or public.panel_can('repasses')));
create policy "equipe muda agendamentos" on public.bookings for update to authenticated
  using ((select public.panel_can('agendamentos', true))) with check ((select public.panel_can('agendamentos', true)));
create policy "equipe vê os pets do atendimento" on public.booking_pets for select to authenticated
  using ((select public.panel_can('agendamentos')));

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

  -- Equipe do painel: muda só a situação. No próprio agendamento valem as regras de cliente, abaixo.
  if old.user_id is distinct from auth.uid() and public.panel_can('agendamentos', true) then
    if (to_jsonb(new) - 'status' - 'commission_amount') is distinct from (to_jsonb(old) - 'status' - 'commission_amount') then
      raise exception 'A equipe só muda a situação do agendamento';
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
    when old.user_id is distinct from auth.uid() and public.panel_can('agendamentos', true) then 'admin'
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

create or replace function public.admin_partner_statements(p_from timestamp with time zone, p_to timestamp with time zone)
returns TABLE(professional_id uuid, atendimentos integer, bruto numeric, pago_app numeric, pago_local numeric, devolvido numeric, comissao numeric, comissao_local numeric, taxa numeric, liquido_app numeric, a_liberar numeric, estimado boolean) language plpgsql stable set search_path = public as $$
begin
  if not public.panel_can('repasses') then
    raise exception 'Seu acesso não permite esta ação';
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

create or replace function public.partner_statement(p_professional uuid, p_from timestamp with time zone, p_to timestamp with time zone)
returns TABLE(booking_id uuid, starts_at timestamp with time zone, status text, service_id uuid, user_id uuid, payment_method text, payment_plan text, payment_status text, bruto numeric, pago_app numeric, pago_local numeric, devolvido numeric, comissao numeric, comissao_local numeric, taxa numeric, liquido_app numeric, repasse_em timestamp with time zone, repasse_status text, estimado boolean) language plpgsql stable set search_path = public as $$
begin
  if not public.panel_can('repasses') and p_professional is distinct from public.my_professional_id() then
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

-- ---------------------------------------------------------------
-- 4. Profissionais e serviços
-- ---------------------------------------------------------------
create policy "equipe vê profissionais" on public.professionals for select to authenticated
  using ((select public.panel_can('profissionais') or public.panel_can('agendamentos') or public.panel_can('repasses')
              or public.panel_can('servicos') or public.panel_can('prive')));
create policy "equipe cadastra profissionais" on public.professionals for insert to authenticated
  with check (profile_id is null and (select public.panel_can('profissionais', true)));
create policy "equipe edita profissionais" on public.professionals for update to authenticated
  using ((select public.panel_can('profissionais', true))) with check ((select public.panel_can('profissionais', true)));
create policy "equipe edita serviços do profissional" on public.professional_services for all to authenticated
  using ((select public.panel_can('profissionais', true))) with check ((select public.panel_can('profissionais', true)));
create policy "equipe edita horários" on public.working_hours for all to authenticated
  using ((select public.panel_can('profissionais', true))) with check ((select public.panel_can('profissionais', true)));

create or replace function public.protect_professional_fields()
returns trigger language plpgsql set search_path = public as $$
declare
  -- Equipe do painel com edição em Profissionais; nunca no próprio cadastro.
  v_team boolean;
begin
  new.city  := nullif(trim(new.city), '');
  new.state := nullif(upper(trim(new.state)), '');
  if pg_trigger_depth() = 1 and auth.uid() is not null and not public.is_admin() then
    v_team := old.profile_id is distinct from auth.uid() and public.panel_can('profissionais', true);
    if new.rating is distinct from old.rating
       or new.reviews_count is distinct from old.reviews_count
       or new.profile_id is distinct from old.profile_id
       or (not v_team and (new.status is distinct from old.status
                           or new.tesourinha_alumni is distinct from old.tesourinha_alumni
                           or new.alumni_claimed is distinct from old.alumni_claimed
                           or new.approved_at is distinct from old.approved_at)) then
      raise exception 'Somente administradores podem alterar estes campos do profissional';
    end if;
    if not v_team and old.approved_at is not null and (new.city, new.state) is distinct from (old.city, old.state) then
      raise exception 'Depois da aprovação, só a equipe Tesourinha altera a cidade';
    end if;
  end if;
  if new.status = 'aprovado' and new.approved_at is null then
    new.approved_at := now();
  end if;
  return new;
end $$;

create or replace function public.on_professional_alumni()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.city  := nullif(trim(new.city), '');
  new.state := nullif(upper(trim(new.state)), '');
  if auth.uid() is not null and not public.is_admin() then
    -- Cadastro feito pela equipe no painel (sem dono) já entra aprovado e com o selo conferido.
    if new.profile_id is not null or not public.panel_can('profissionais', true) then
      new.alumni_claimed    := coalesce(new.tesourinha_alumni, false) or coalesce(new.alumni_claimed, false);
      new.tesourinha_alumni := false;
      new.approved_at       := null;
    end if;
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

create policy "equipe vê serviços" on public.services for select to authenticated
  using ((select public.panel_can('servicos') or public.panel_can('profissionais') or public.panel_can('agendamentos') or public.panel_can('repasses')));
create policy "equipe cria serviços" on public.services for insert to authenticated
  with check ((select public.panel_can('servicos', true)));
create policy "equipe edita serviços" on public.services for update to authenticated
  using ((select public.panel_can('servicos', true))) with check ((select public.panel_can('servicos', true)));

-- ---------------------------------------------------------------
-- 5. Privé
-- ---------------------------------------------------------------
create policy "equipe vê candidaturas" on public.prive_applications for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê selos" on public.prive_pros for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê membros" on public.prive_members for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê convites" on public.prive_invites for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê pedidos ao concierge" on public.concierge_requests for select to authenticated using ((select public.panel_can('prive')));
create policy "equipe vê conversas do concierge" on public.concierge_messages for select to authenticated using ((select public.panel_can('prive')));

create or replace function public.admin_concierge_status(p_request uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.concierge_requests;
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  update public.concierge_requests set status = p_status, updated_at = now()
   where id = p_request and status is distinct from p_status returning * into r;
  if found and p_status in ('concluido', 'cancelado') then
    perform public.notify_user(r.user_id, 'cliente', 'prive', 'Concierge Privé',
      case when p_status = 'concluido' then 'Seu pedido foi concluído. Se precisar de algo mais, é só abrir outro.'
           else 'Seu pedido foi encerrado. Veja a conversa para os detalhes.' end, '/concierge/' || p_request);
  end if;
end $$;

create or replace function public.admin_create_prive_invite(p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_code text;
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  insert into public.prive_invites (created_by, from_team, note) values (auth.uid(), true, nullif(trim(p_note), '')) returning code into v_code;
  return v_code;
end $$;

create or replace function public.admin_decide_prive(p_application uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.prive_applications;
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  if (select a2.professional_id from public.prive_applications a2 where a2.id = p_application) = public.my_professional_id() and not public.is_admin() then
    raise exception 'Outra pessoa da equipe precisa analisar a sua candidatura';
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

create or replace function public.admin_set_prive_member(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  if p_user = auth.uid() and not public.is_admin() then
    raise exception 'Outra pessoa da equipe precisa mudar o seu acesso ao Privé';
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

create or replace function public.admin_set_prive_pro(p_professional uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.professionals;
begin
  if not public.panel_can('prive', true) then
    raise exception 'Seu acesso não permite esta ação';
  end if;
  if p_professional = public.my_professional_id() and not public.is_admin() then
    raise exception 'Outra pessoa da equipe precisa mudar o seu selo';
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

create or replace function public.concierge_say(p_request uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.concierge_requests;
  v_team boolean;
begin
  select * into r from public.concierge_requests where id = p_request;
  if not found or (r.user_id is distinct from auth.uid() and not public.panel_can('prive', true)) then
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

-- ---------------------------------------------------------------
-- 6. Loja
-- ---------------------------------------------------------------
create policy "equipe vê produtos" on public.products for select to authenticated using ((select public.panel_can('loja')));
create policy "equipe cria produtos" on public.products for insert to authenticated with check ((select public.panel_can('loja', true)));
create policy "equipe edita produtos" on public.products for update to authenticated
  using ((select public.panel_can('loja', true))) with check ((select public.panel_can('loja', true)));
create policy "equipe configura a loja" on public.store_settings for update to authenticated
  using ((select public.panel_can('loja', true))) with check ((select public.panel_can('loja', true)));
create policy "equipe vê pedidos" on public.orders for select to authenticated using ((select public.panel_can('loja')));
create policy "equipe vê itens" on public.order_items for select to authenticated using ((select public.panel_can('loja')));
-- Ninguém da equipe dá andamento ao próprio pedido.
create policy "equipe dá andamento aos pedidos" on public.orders for update to authenticated
  using (user_id <> (select auth.uid()) and (select public.panel_can('loja', true)))
  with check (user_id <> (select auth.uid()) and (select public.panel_can('loja', true)));

-- A equipe muda a situação do pedido, nunca valores, itens ou dono.
create function public.guard_order_team()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or old.user_id = auth.uid() or pg_trigger_depth() > 1 or public.is_admin() then
    return new;
  end if;
  if (to_jsonb(new) - array['status', 'payment_status', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'payment_status', 'updated_at']) then
    raise exception 'A equipe só muda a situação do pedido';
  end if;
  return new;
end $$;
revoke execute on function public.guard_order_team() from public, anon, authenticated;
-- Ordem alfabética: roda antes de orders_status.
create trigger orders_guard_team before update on public.orders
  for each row execute function public.guard_order_team();

-- ---------------------------------------------------------------
-- 7. Cursos
-- ---------------------------------------------------------------
create policy "equipe vê cursos" on public.courses for select to authenticated using ((select public.panel_can('cursos')));
create policy "equipe cria cursos" on public.courses for insert to authenticated with check ((select public.panel_can('cursos', true)));
create policy "equipe edita cursos" on public.courses for update to authenticated
  using ((select public.panel_can('cursos', true))) with check ((select public.panel_can('cursos', true)));
create policy "equipe vê inscrições" on public.enrollments for select to authenticated using ((select public.panel_can('cursos')));
-- Ninguém da equipe emite o próprio certificado.
create policy "equipe edita inscrições" on public.enrollments for update to authenticated
  using (user_id <> (select auth.uid()) and (select public.panel_can('cursos', true)))
  with check (user_id <> (select auth.uid()) and (select public.panel_can('cursos', true)));
create policy "equipe vê aulas" on public.course_classes for select to authenticated using ((select public.panel_can('cursos')));
create policy "equipe edita aulas" on public.course_classes for all to authenticated
  using ((select public.panel_can('cursos', true))) with check ((select public.panel_can('cursos', true)));
create policy "equipe vê presença" on public.attendance for select to authenticated using ((select public.panel_can('cursos')));
create policy "equipe edita presença" on public.attendance for all to authenticated
  using ((select public.panel_can('cursos', true))) with check ((select public.panel_can('cursos', true)));
create policy "equipe vê materiais" on public.course_materials for select to authenticated using ((select public.panel_can('cursos')));
create policy "equipe edita materiais" on public.course_materials for all to authenticated
  using ((select public.panel_can('cursos', true))) with check ((select public.panel_can('cursos', true)));

create or replace function leitura.vagas_ocupadas()
returns TABLE(course_id uuid, taken integer) language sql stable security definer set search_path = public as $$
  select c.id, count(e.id) filter (where e.status in ('inscrito', 'concluído'))::int
    from public.courses c
    left join public.enrollments e on e.course_id = c.id
   where c.published or public.panel_can('cursos')
   group by c.id
$$;

-- ---------------------------------------------------------------
-- 8. Vagas
-- ---------------------------------------------------------------
create policy "equipe vê vagas" on public.jobs for select to authenticated using ((select public.panel_can('vagas')));
create policy "equipe cria vagas" on public.jobs for insert to authenticated with check ((select public.panel_can('vagas', true)));
create policy "equipe edita vagas" on public.jobs for update to authenticated
  using ((select public.panel_can('vagas', true))) with check ((select public.panel_can('vagas', true)));
create policy "equipe vê candidaturas" on public.applications for select to authenticated using ((select public.panel_can('vagas')));
create policy "equipe move candidaturas" on public.applications for update to authenticated
  using ((select public.panel_can('vagas', true))) with check ((select public.panel_can('vagas', true)));

-- ---------------------------------------------------------------
-- 9. Pontos
-- ---------------------------------------------------------------
create policy "equipe edita regras" on public.points_rules for update to authenticated
  using ((select public.panel_can('pontos', true))) with check ((select public.panel_can('pontos', true)));
create policy "equipe vê o extrato" on public.points_ledger for select to authenticated using ((select public.panel_can('pontos')));
-- Só ajuste manual, e nunca para si. Fica registrado quem lançou.
create policy "equipe lança ajustes" on public.points_ledger for insert to authenticated
  with check (reason = 'ajuste' and user_id <> (select auth.uid()) and (select public.panel_can('pontos', true)));
create trigger points_ledger_audit after insert on public.points_ledger
  for each row when (new.reason = 'ajuste') execute function public.audit_row();

create or replace function public.points_summary(p_user uuid DEFAULT auth.uid())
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
  if p_user is null or (p_user is distinct from auth.uid() and not public.panel_can('pontos')) then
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

-- ---------------------------------------------------------------
-- 10. Arquivos: fotos do painel (pasta admin/) e materiais dos cursos
-- ---------------------------------------------------------------
create policy "fotos_equipe_envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = 'admin'
    and (select public.panel_can('profissionais', true) or public.panel_can('cursos', true) or public.panel_can('loja', true)));
create policy "materiais_equipe_le" on storage.objects for select to authenticated
  using (bucket_id = 'materiais' and (select public.panel_can('cursos')));
create policy "materiais_equipe_envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'materiais' and (select public.panel_can('cursos', true)));
