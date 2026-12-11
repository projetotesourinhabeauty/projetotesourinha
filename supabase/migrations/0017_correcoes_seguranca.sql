-- Correções de segurança da revisão de 11/12/2026 (docs/PRD.md, seção "Estado atual").
-- Fecha as falhas críticas e altas que dependem do banco:
--   1. cliente alterava qualquer campo do próprio agendamento (e gerava pontos marcando "concluído");
--   2. matrícula podia nascer "concluída", com código de certificado escolhido pelo próprio aluno;
--   3. avaliação de qualquer profissional sem atendimento;
--   4. pontos por encaixes fictícios do profissional e por indicação forjada;
--   5. apostilas (bucket "materiais") abertas para quem tivesse o link.
-- De quebra: o preço e a duração do agendamento passam a ser calculados no servidor, e o banco
-- recusa um agendamento do app que se sobreponha a outro do mesmo profissional.
--
-- Os apps continuam enviando os mesmos dados. Única mudança de código: as apostilas agora abrem
-- por link temporário (apps/mobile/src/lib/materials.ts e o painel).
-- Admin (is_admin) e tarefas internas sem login (auth.uid() nulo) não são afetados.

-- ---------------------------------------------------------------------------------------------
-- 1. Agendamentos
-- ---------------------------------------------------------------------------------------------

-- 1a. Criação pelo cliente: o servidor define cliente, origem, status, preço e duração,
--     e recusa sobreposição com outro agendamento confirmado do mesmo profissional.
--     Encaixes lançados pelo próprio profissional seguem como antes (preço e duração livres).
create or replace function public.guard_booking_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_price numeric;
  v_dur int;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.source = 'encaixe' and new.professional_id = public.my_professional_id() then
    return new;
  end if;

  if not exists (
    select 1 from public.professionals p
     where p.id = new.professional_id and p.active and p.status = 'aprovado'
  ) then
    raise exception 'Profissional indisponível';
  end if;

  select coalesce(ps.price, s.price_from), coalesce(ps.duration_min, s.duration_min)
    into v_price, v_dur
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
       and tstzrange(b.starts_at, b.starts_at + make_interval(mins => coalesce(b.duration_min, s.duration_min, 0)))
           && tstzrange(new.starts_at, new.starts_at + make_interval(mins => v_dur))
  ) then
    -- Mesmo código do índice bookings_no_double_booking: o app já mostra a mensagem certa.
    raise exception 'Este horário acabou de ser reservado. Escolha outro.' using errcode = '23505';
  end if;

  return new;
end $$;

drop trigger if exists bookings_guard_insert on public.bookings;
-- Roda depois de bookings_fill_price (ordem alfabética) e sobrescreve o preço.
create trigger bookings_guard_insert
  before insert on public.bookings
  for each row execute function public.guard_booking_insert();

-- 1b. Alteração: o cliente só cancela um agendamento confirmado; o profissional não troca
--     cliente, profissional nem origem, não muda o preço de agendamentos do app e não conclui
--     atendimento de um dia que ainda não chegou.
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
  if (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status')
     or not (old.status = 'confirmado' and new.status = 'cancelado') then
    raise exception 'Você só pode cancelar um agendamento confirmado';
  end if;
  return new;
end $$;

drop trigger if exists bookings_guard_update on public.bookings;
create trigger bookings_guard_update
  before update on public.bookings
  for each row execute function public.guard_booking_update();

-- 1c. Pontos: só para atendimentos marcados pelo app por um cliente com conta que não seja o
--     próprio profissional. Encaixes deixam de render pontos.
create or replace function public.on_booking_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pro record;
  v_service text;
  v_ref uuid;
  v_first boolean;
begin
  if new.status = 'concluido' and old.status is distinct from 'concluido' then
    select name, profile_id into v_pro from public.professionals where id = new.professional_id;
    if new.source is distinct from 'app' or new.user_id is null or new.user_id = v_pro.profile_id then
      return new;
    end if;
    select name into v_service from public.services where id = new.service_id;
    perform public.award_points(new.user_id, 'atendimento_cliente', new.id, format('%s com %s', v_service, v_pro.name));
    perform public.award_points(v_pro.profile_id, 'atendimento_pro', new.id, format('Atendimento de %s', v_service));
    select referred_by into v_ref from public.profiles where id = new.user_id;
    select not exists (
      select 1 from public.bookings b where b.user_id = new.user_id and b.status = 'concluido' and b.id <> new.id
    ) into v_first;
    if v_ref is not null and v_first then
      perform public.award_points(v_ref, 'indicacao', new.user_id, 'Seu convite virou atendimento');
    end if;
  end if;
  return new;
end $$;

-- 1d. Indicação: o código e o "indicado por" deixam de ser editáveis pelo próprio usuário
--     (antes dava para apontar uma segunda conta como padrinho e colher os pontos).
create or replace function public.protect_profile_role()
returns trigger language plpgsql set search_path = public as $$
begin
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

-- ---------------------------------------------------------------------------------------------
-- 2. Matrículas: sempre nascem "inscrito" (ou "lista de espera" se a turma lotou), sem
--    certificado. Só o admin conclui, e aí o gatilho enrollments_completed gera o código.
-- ---------------------------------------------------------------------------------------------
create or replace function public.guard_enrollment_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_seats int;
  v_taken int;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  select seats into v_seats from public.courses where id = new.course_id and published;
  if not found then
    raise exception 'Curso indisponível';
  end if;

  perform pg_advisory_xact_lock(hashtext('enroll:' || new.course_id::text));
  select count(*) into v_taken
    from public.enrollments
   where course_id = new.course_id and status in ('inscrito', 'concluído');

  new.user_id          := auth.uid();
  new.status           := case when v_taken >= v_seats then 'lista de espera'::enrollment_status
                               else 'inscrito'::enrollment_status end;
  new.certificate_code := null;
  new.completed_at     := null;
  new.created_at       := now();
  return new;
end $$;

drop trigger if exists enrollments_guard_insert on public.enrollments;
create trigger enrollments_guard_insert
  before insert on public.enrollments
  for each row execute function public.guard_enrollment_insert();

-- ---------------------------------------------------------------------------------------------
-- 3. Avaliações: só de quem teve atendimento concluído com aquele profissional
--    (uma por agendamento, pelo índice único que já existe em reviews.booking_id).
-- ---------------------------------------------------------------------------------------------
drop policy if exists "minha avaliação" on public.reviews;
create policy "minha avaliação" on public.reviews
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
        from public.bookings b
       where b.id = reviews.booking_id
         and b.user_id = (select auth.uid())
         and b.professional_id = reviews.professional_id
         and b.status = 'concluido'
    )
  );

-- ---------------------------------------------------------------------------------------------
-- 4. Apostilas: bucket privado. Lê quem é admin ou está inscrito (ou formado) no curso que usa
--    o arquivo. Os apps passam a abrir por link temporário (createSignedUrl).
-- ---------------------------------------------------------------------------------------------
update storage.buckets set public = false where id = 'materiais';

drop policy if exists "materiais_aluno_le" on storage.objects;
create policy "materiais_aluno_le" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'materiais'
    and (
      public.is_admin()
      or exists (
        select 1
          from public.course_materials m
          join public.enrollments e on e.course_id = m.course_id
         where e.user_id = (select auth.uid())
           and e.status in ('inscrito', 'concluído')
           and m.url like ('%/materiais/' || objects.name)
      )
    )
  );
