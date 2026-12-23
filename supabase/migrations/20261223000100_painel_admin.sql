-- =====================================================================
-- Painel do administrador: modo suporte, página da igreja e lixeira
-- ---------------------------------------------------------------------
-- A plataforma é OPERADORA dos dados (LGPD art. 39): só entra em uma igreja a
-- pedido dela. Até aqui o admin da plataforma lia e alterava tudo de todas as
-- igrejas pela API. Agora:
--
-- * O conteúdo das igrejas só abre para o admin na própria igreja dele ou na
--   igreja em suporte (support_church()).
-- * Entrar em suporte exige permissão do pastor/admin, válida por 24 horas e
--   revogável, ou que a igreja esteja marcada como de teste.
-- * Entrada, saída e cada alteração feita em suporte vão para o registro de
--   operações da igreja, que o pastor vê.
-- * Anotações pessoais, filhos, endereço e cônjuge continuam fora do alcance.
-- * O painel recebe só números, liderança e assinatura.
-- * Igreja não é mais apagada na hora: vai para a lixeira por 30 dias, e a
--   exclusão final não leva as contas das pessoas junto.
-- =====================================================================

alter table public.churches add column if not exists is_test boolean not null default false;
alter table public.churches add column if not exists deleted_at timestamptz;

create table if not exists public.support_grants (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  revoked_at timestamptz
);
create index if not exists support_grants_church on public.support_grants (church_id, expires_at desc);

create table if not exists public.support_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles(id) on delete cascade,
  church_id uuid not null references public.churches(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  ended_at timestamptz
);
-- No máximo uma igreja aberta por admin.
create unique index if not exists support_sessions_open on public.support_sessions (admin_id) where ended_at is null;

alter table public.support_grants enable row level security;
alter table public.support_sessions enable row level security;
revoke all on table public.support_grants, public.support_sessions from public, anon, authenticated;
grant all on table public.support_grants, public.support_sessions to service_role;

-- ------------------------------------------------------------ em que igreja o admin está
-- Até quando a igreja permite suporte (nulo = não permite).
create or replace function public.support_allowed_until(p_church uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select max(g.expires_at) from public.support_grants g
   where g.church_id = p_church and g.revoked_at is null and g.expires_at > now();
$$;

-- Conferida a cada consulta: revogou a permissão, a porta fecha na hora.
create or replace function public.support_church()
returns uuid language sql stable security definer set search_path = public as $$
  select s.church_id
    from public.support_sessions s
    join public.profiles p on p.id = s.admin_id and p.role = 'desenvolvedor'
    join public.churches c on c.id = s.church_id and c.deleted_at is null
   where s.admin_id = auth.uid() and s.ended_at is null and s.expires_at > now()
     and (c.is_test or public.support_allowed_until(c.id) is not null);
$$;

create or replace function public.my_church_id()
returns uuid language sql stable security definer set search_path = public as $$
  select case when p.role = 'desenvolvedor' then coalesce(public.support_church(), p.church_id) else p.church_id end
    from public.profiles p where p.id = auth.uid();
$$;

-- O admin da plataforma tem poderes de liderança só na igreja em que está.
create or replace function public.is_church_admin(target_church uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select target_church is not null
     and target_church = public.my_church_id()
     and public.has_any_role(array['pastor', 'admin', 'desenvolvedor']);
$$;

create or replace function public.is_church_leader(target_church uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select target_church is not null
     and target_church = public.my_church_id()
     and public.has_any_role(array['pastor', 'admin', 'lider_homem', 'lider_mulher', 'supervisor', 'desenvolvedor']);
$$;

-- ------------------------------------------------------------ policies sem o acesso geral
alter policy branches_select on public.branches using (church_id = public.my_church_id());
alter policy branches_write on public.branches using (public.is_church_admin(church_id)) with check (public.is_church_admin(church_id));
alter policy events_select on public.events using (church_id = public.my_church_id());
alter policy events_write on public.events using (public.is_church_leader(church_id)) with check (public.is_church_leader(church_id));
alter policy videos_select on public.videos using (church_id = public.my_church_id());
alter policy videos_write on public.videos using (public.is_church_leader(church_id)) with check (public.is_church_leader(church_id));
alter policy schedules_select on public.schedules using (church_id = public.my_church_id());
alter policy schedules_write on public.schedules using (public.is_church_leader(church_id)) with check (public.is_church_leader(church_id));
alter policy ministries_select on public.ministries using (church_id = public.my_church_id());
alter policy ministries_write on public.ministries using (public.is_church_leader(church_id)) with check (public.is_church_leader(church_id));

alter policy attendance_leaders on public.attendance
  using (exists (select 1 from public.events e where e.id = event_id and public.is_church_leader(e.church_id)))
  with check (exists (select 1 from public.events e where e.id = event_id and public.is_church_leader(e.church_id)));
alter policy schedule_members_select on public.schedule_members
  using (exists (select 1 from public.schedules s where s.id = schedule_id and s.church_id = public.my_church_id()));
alter policy schedule_members_leaders on public.schedule_members
  using (exists (select 1 from public.schedules s where s.id = schedule_id and public.is_church_leader(s.church_id)))
  with check (exists (select 1 from public.schedules s join public.profiles p on p.id = profile_id and p.church_id = s.church_id
                       where s.id = schedule_id and public.is_church_leader(s.church_id)));
alter policy profile_ministries_select on public.profile_ministries
  using (exists (select 1 from public.ministries m where m.id = ministry_id and m.church_id = public.my_church_id()));
alter policy profile_ministries_leaders on public.profile_ministries
  using (exists (select 1 from public.ministries m where m.id = ministry_id and (public.is_church_leader(m.church_id) or m.leader_id = auth.uid())))
  with check (exists (select 1 from public.ministries m join public.profiles p on p.id = profile_id and p.church_id = m.church_id
                       where m.id = ministry_id and (public.is_church_leader(m.church_id) or m.leader_id = auth.uid())));

alter policy profiles_select on public.profiles using (id = auth.uid() or church_id = public.my_church_id());
alter policy profiles_update on public.profiles
  using (id = auth.uid() or public.is_church_admin(church_id)) with check (id = auth.uid() or public.is_church_admin(church_id));
-- Apagar só o perfil deixaria a conta quebrada: a exclusão é por delete_my_account().
drop policy if exists profiles_delete on public.profiles;
alter policy consents_select_own on public.consents using (profile_id = auth.uid());

-- Convites ficam fora do suporte: com um código em mãos daria para entrar de vez na igreja.
alter policy invites_select on public.church_invites using (public.is_church_leader(church_id) and public.support_church() is null);
alter policy invites_update on public.church_invites
  using (public.is_church_admin(church_id) and public.support_church() is null)
  with check (public.is_church_admin(church_id) and public.support_church() is null);
alter policy invites_delete on public.church_invites using (public.is_church_admin(church_id) and public.support_church() is null);
alter policy invites_insert on public.church_invites with check (
  uses = 0 and not revoked and public.support_church() is null and (public.is_church_admin(church_id)
    or (role = 'membro' and church_id = public.my_church_id() and public.has_any_role(array['supervisor']))));

-- churches: o painel cria, renomeia e pausa. Teste e lixeira só pelas funções abaixo.
drop policy if exists churches_admin_write on public.churches;
create policy churches_admin_insert on public.churches for insert to authenticated with check (public.is_platform_admin());
create policy churches_admin_update on public.churches for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
revoke all on table public.churches from anon, authenticated;
grant select, insert (name), update (name, is_active) on table public.churches to authenticated;

-- ------------------------------------------------------------ portas dos fundos
CREATE OR REPLACE FUNCTION public.guard_profile_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or public.trusted_assignment() then
    return new;
  end if;

  -- Nem o admin da plataforma muda a igreja ou o e-mail de alguém por fora (nem os próprios).
  if public.is_platform_admin() and new.church_id is not distinct from old.church_id and new.email is not distinct from old.email then
    return new;
  end if;

  if new.church_id is distinct from old.church_id then
    raise exception 'Não é permitido trocar a igreja do perfil.' using errcode = '42501';
  end if;

  if new.role is distinct from old.role then
    if new.role = 'desenvolvedor' or old.role = 'desenvolvedor' then
      raise exception 'Cargo de plataforma só pode ser alterado pelo suporte.' using errcode = '42501';
    end if;
    if new.id = auth.uid() or not public.is_church_admin(old.church_id) then
      raise exception 'Apenas pastor/admin da igreja pode alterar cargos.' using errcode = '42501';
    end if;
  end if;

  if new.email is distinct from old.email then
    raise exception 'O e-mail é alterado pelo fluxo de autenticação.' using errcode = '42501';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_user(new_email text, new_password text, new_fullname text, new_role text, new_church_id uuid, new_gender text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  new_user_id uuid := gen_random_uuid();
  clean_email text := lower(trim(new_email));
begin
  if not (
    public.is_platform_admin()
    or public.is_church_admin(new_church_id)
    or (new_role = 'membro' and new_church_id = public.my_church_id() and public.has_any_role(array['supervisor']))
  ) then
    raise exception 'Acesso negado: você não pode criar este usuário nesta igreja.' using errcode = '42501';
  end if;

  -- Quem cria a conta sabe a senha provisória: em igreja que já tem responsável, seria uma porta dos fundos.
  if public.is_platform_admin()
     and new_church_id is distinct from (select church_id from public.profiles where id = auth.uid())
     and exists (select 1 from public.churches c where c.id = new_church_id and not c.is_test)
     and exists (select 1 from public.profiles where church_id = new_church_id and role in ('pastor', 'admin')) then
    raise exception 'Esta igreja já tem responsável. Peça a ele para enviar um convite.' using errcode = '42501';
  end if;

  if new_role = 'desenvolvedor' and not public.is_platform_admin() then
    raise exception 'Cargo não permitido.' using errcode = '42501';
  end if;

  if new_role not in ('desenvolvedor', 'pastor', 'admin', 'lider_homem', 'lider_mulher', 'supervisor', 'membro') then
    raise exception 'Cargo inválido: %', new_role;
  end if;

  if not public.is_platform_admin() then
    if not public.church_has_access(new_church_id) then
      raise exception 'ASSINATURA_INATIVA: regularize a assinatura para adicionar membros.';
    end if;
    if not public.church_can_add_member(new_church_id) then
      raise exception 'Limite de membros do plano atingido. Faça upgrade em Assinatura.';
    end if;
  end if;

  if length(coalesce(new_password, '')) < 8 then
    raise exception 'A senha provisória precisa ter pelo menos 8 caracteres.';
  end if;

  if exists (select 1 from auth.users where email = clean_email) then
    raise exception 'Já existe um usuário com este e-mail.';
  end if;

  perform set_config('app.trusted_assignment', 'on', true);

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000', new_user_id, 'authenticated', 'authenticated',
    clean_email, crypt(new_password, gen_salt('bf')), now(),
    '{"provider": "email", "providers": ["email"]}',
    jsonb_build_object('full_name', new_fullname, 'church_id', new_church_id, 'gender', nullif(new_gender, '')),
    now(), now(), '', '', '', ''
  );

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (
    gen_random_uuid(), new_user_id, new_user_id::text,
    jsonb_build_object('sub', new_user_id::text, 'email', clean_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  update public.profiles set role = new_role, church_id = new_church_id where id = new_user_id;

  perform set_config('app.trusted_assignment', 'off', true);
  return new_user_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_profiles()
 RETURNS TABLE(id uuid, full_name text, email text, role text, church_id uuid, church_name text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, p.email, p.role, p.church_id, c.name, p.created_at
    from public.profiles p left join public.churches c on c.id = p.church_id
    where p.role <> 'membro' or p.church_id is null -- membros só em modo suporte
    order by p.created_at desc;
end;
$function$;

-- ------------------------------------------------------------ quem está em suporte não vira membro
create or replace function public.assert_person_of_church()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  church uuid;
begin
  if tg_table_name = 'small_group_members' then
    select church_id into church from public.small_groups where id = (to_jsonb(new)->>'group_id')::uuid;
  elsif tg_table_name = 'schedule_members' then
    select church_id into church from public.schedules where id = (to_jsonb(new)->>'schedule_id')::uuid;
  else
    select church_id into church from public.ministries where id = (to_jsonb(new)->>'ministry_id')::uuid;
  end if;
  if not exists (select 1 from public.profiles where id = new.profile_id and church_id = church) then
    raise exception 'Esta pessoa não faz parte desta igreja.';
  end if;
  return new;
end;
$$;

-- ------------------------------------------------------------ registro do que foi feito em suporte
create or replace function public.audit_support_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  church uuid;
begin
  if auth.uid() is null or not public.is_platform_admin() then return null; end if;
  church := public.support_church();
  if church is null or (tg_table_name = 'profiles' and rec->>'id' = auth.uid()::text) then return null; end if;
  perform public.log_audit('suporte_alterou', church, nullif(rec->>'id', '')::uuid, jsonb_strip_nulls(jsonb_build_object(
    'tabela', tg_table_name, 'operacao', lower(tg_op), 'item', coalesce(rec->>'title', rec->>'name', rec->>'full_name'))));
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['small_group_members', 'schedule_members', 'profile_ministries'] loop
    execute format('drop trigger if exists assert_person_of_church on public.%I', t);
    execute format('create trigger assert_person_of_church after insert on public.%I for each row execute procedure public.assert_person_of_church()', t);
  end loop;
  foreach t in array array['events', 'schedules', 'schedule_members', 'ministries', 'profile_ministries', 'branches', 'videos', 'attendance',
    'small_groups', 'small_group_members', 'small_group_meetings', 'church_invites', 'profiles'] loop
    execute format('drop trigger if exists audit_support_change on public.%I', t);
    execute format('create trigger audit_support_change after insert or update or delete on public.%I for each row execute procedure public.audit_support_change()', t);
  end loop;
end $$;

-- O que o admin muda pelo painel também fica no registro da igreja.
create or replace function public.audit_platform_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_platform_admin() then return null; end if;
  if tg_table_name = 'church_subscriptions' then
    if (new.status, new.trial_ends_at, new.plan_id) is distinct from (old.status, old.trial_ends_at, old.plan_id) then
      perform public.log_audit('assinatura_alterada', new.church_id, null,
        jsonb_build_object('situacao', new.status, 'teste_ate', new.trial_ends_at, 'plano', new.plan_id));
    end if;
  elsif new.name is distinct from old.name or new.is_active is distinct from old.is_active then
    perform public.log_audit('igreja_alterada', new.id, null, jsonb_build_object('nome', new.name, 'pausada', not coalesce(new.is_active, true)));
  end if;
  return null;
end;
$$;
drop trigger if exists audit_platform_change on public.church_subscriptions;
create trigger audit_platform_change after update on public.church_subscriptions for each row execute procedure public.audit_platform_change();
drop trigger if exists audit_platform_change on public.churches;
create trigger audit_platform_change after update on public.churches for each row execute procedure public.audit_platform_change();

-- ------------------------------------------------------------ igreja pausada ou na lixeira = somente leitura
create or replace function public.church_has_access(target_church uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select coalesce(c.is_active, true) and c.deleted_at is null and case s.status
      when 'courtesy'  then true
      when 'trialing'  then s.trial_ends_at > now()
      when 'active'    then s.current_period_end is null or s.current_period_end + interval '7 days' > now()
      when 'past_due'  then s.current_period_end is not null and s.current_period_end + interval '7 days' > now()
      when 'canceled'  then s.current_period_end is not null and s.current_period_end > now()
      else false
    end
    from public.church_subscriptions s join public.churches c on c.id = s.church_id
    where s.church_id = target_church
  ), false);
$$;

create or replace function public.my_church_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'church_id', s.church_id,
    'church_name', c.name,
    'status', s.status,
    'has_access', public.church_has_access(s.church_id),
    'trial_ends_at', s.trial_ends_at,
    'current_period_end', s.current_period_end,
    'plan_id', s.plan_id,
    'plan_name', p.name,
    'member_limit', p.member_limit,
    'member_count', public.church_member_count(s.church_id),
    'paused', not coalesce(c.is_active, true),
    'deletes_at', c.deleted_at + interval '30 days'
  )
  from public.church_subscriptions s
  join public.churches c on c.id = s.church_id
  left join public.plans p on p.id = s.plan_id
  where s.church_id = public.my_church_id();
$$;

-- Entrou gente nova: a igreja deixa de ser "de teste". Na lixeira, ninguém entra.
create or replace function public.check_church_on_join()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.church_id is null or (tg_op = 'UPDATE' and new.church_id is not distinct from old.church_id) then return null; end if;
  if exists (select 1 from public.churches where id = new.church_id and deleted_at is not null) then
    raise exception 'Esta igreja foi desativada e não recebe novas pessoas.';
  end if;
  if not public.is_platform_admin() then
    update public.churches set is_test = false where id = new.church_id and is_test;
    if found then
      perform public.log_audit('igreja_teste', new.church_id, null, jsonb_build_object('ligado', false, 'motivo', 'entrou uma pessoa nova'));
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists check_church_on_join on public.profiles;
create trigger check_church_on_join after insert or update of church_id on public.profiles
  for each row execute procedure public.check_church_on_join();

-- ------------------------------------------------------------ suporte: lado da igreja
create or replace function public.support_info()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.church_id is null or me.role not in ('pastor', 'admin') then
    raise exception 'Só o pastor ou administrador cuida do acesso do suporte.' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'allowed_until', public.support_allowed_until(c.id), 'is_test', c.is_test,
    'inside', exists (select 1 from public.support_sessions s where s.church_id = c.id and s.ended_at is null and s.expires_at > now()
                        and (c.is_test or public.support_allowed_until(c.id) is not null)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'action', a.action, 'details', a.details, 'actor', p.full_name) order by a.at desc)
      from (select * from public.audit_log where church_id = c.id and action like 'suporte%' order by at desc limit 50) a
      left join public.profiles p on p.id = a.actor_id), '[]'::jsonb))
    from public.churches c where c.id = me.church_id);
end;
$$;

create or replace function public.allow_support(p_allow boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.church_id is null or me.role not in ('pastor', 'admin') then
    raise exception 'Só o pastor ou administrador cuida do acesso do suporte.' using errcode = '42501';
  end if;
  if exists (select 1 from public.churches where id = me.church_id and deleted_at is not null) then
    raise exception 'Esta igreja está desativada.';
  end if;

  update public.support_grants set revoked_at = now() where church_id = me.church_id and revoked_at is null and expires_at > now();
  if p_allow then
    insert into public.support_grants (church_id, granted_by) values (me.church_id, me.id);
    perform public.log_audit('suporte_permitido', me.church_id, null, '{}'::jsonb);
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    select p.id, p.church_id, 'suporte_permitido', 'Suporte liberado: ' || (select name from public.churches where id = me.church_id),
           coalesce(me.full_name, 'O responsável') || ' permitiu o acesso por 24 horas.', '/admin?igreja=' || me.church_id, me.church_id
      from public.profiles p where p.role = 'desenvolvedor';
  else
    update public.support_sessions set ended_at = now() where church_id = me.church_id and ended_at is null;
    -- Quem encerra o suporte também tira a marca de teste, senão a porta continuaria aberta.
    update public.churches set is_test = false where id = me.church_id;
    perform public.log_audit('suporte_encerrado', me.church_id, null, '{}'::jsonb);
  end if;
end;
$$;

-- ------------------------------------------------------------ suporte: lado da plataforma
create or replace function public.assert_platform_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.admin_end_support()
returns void language plpgsql security definer set search_path = public as $$
declare
  church uuid;
begin
  perform public.assert_platform_admin();
  update public.support_sessions set ended_at = now() where admin_id = auth.uid() and ended_at is null returning church_id into church;
  if church is not null then
    perform public.log_audit('suporte_saiu', church, null, '{}'::jsonb);
  end if;
end;
$$;

create or replace function public.admin_start_support(p_church uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  c public.churches;
begin
  perform public.assert_platform_admin();
  select * into c from public.churches where id = p_church;
  if c.id is null or c.deleted_at is not null then
    raise exception 'Esta igreja não está disponível.';
  end if;
  if not c.is_test and public.support_allowed_until(c.id) is null then
    raise exception 'A igreja ainda não permitiu o suporte. Peça ao pastor para abrir Suporte no menu e tocar em Permitir.' using errcode = '42501';
  end if;
  perform public.admin_end_support();
  insert into public.support_sessions (admin_id, church_id, expires_at)
  values (auth.uid(), c.id, coalesce(public.support_allowed_until(c.id), now() + interval '24 hours'));
  perform public.log_audit('suporte_entrou', c.id, null, '{}'::jsonb);
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, c.id, 'suporte_entrou', 'O suporte entrou na sua igreja', 'Toque para ver o que foi feito ou encerrar o acesso.', '/suporte', c.id
    from public.profiles p where p.church_id = c.id and p.role in ('pastor', 'admin');
end;
$$;

-- Em que igreja o admin está em suporte agora (nulo = nenhuma).
create or replace function public.support_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('church_id', c.id, 'church_name', c.name, 'is_test', c.is_test,
           'until', case when c.is_test then s.expires_at else least(s.expires_at, public.support_allowed_until(c.id)) end)
    from public.support_sessions s join public.churches c on c.id = s.church_id
   where s.admin_id = auth.uid() and s.ended_at is null and s.church_id = public.support_church();
$$;

-- ------------------------------------------------------------ painel
create or replace function public.admin_churches()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'created_at', c.created_at, 'paused', not coalesce(c.is_active, true), 'is_test', c.is_test,
      'deletes_at', c.deleted_at + interval '30 days', 'support_until', public.support_allowed_until(c.id),
      'status', s.status, 'has_access', public.church_has_access(c.id), 'trial_ends_at', s.trial_ends_at, 'current_period_end', s.current_period_end,
      'plan_id', s.plan_id, 'plan_name', p.name, 'price_cents', p.price_cents, 'member_limit', p.member_limit,
      'has_asaas', s.asaas_subscription_id is not null,
      'members', public.church_member_count(c.id),
      'pending_charges', (select count(*) from public.plan_changes x where x.church_id = c.id and x.status in ('pendente', 'gerando')),
      'last_used_at', (select max(greatest(u.last_sign_in_at, d.seen)) from public.profiles m
          join auth.users u on u.id = m.id
          left join lateral (select max(k.last_seen_at) as seen from public.known_devices k where k.profile_id = m.id) d on true
         where m.church_id = c.id and m.role <> 'desenvolvedor')
    ) order by lower(c.name))
      from public.churches c
      left join public.church_subscriptions s on s.church_id = c.id
      left join public.plans p on p.id = s.plan_id), '[]'::jsonb);
end;
$$;

-- Só a liderança e números de uso: a lista de membros fica para o modo suporte.
create or replace function public.admin_church(p_church uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return (select jsonb_build_object(
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'role', p.role) order by p.role <> 'pastor', p.full_name)
      from public.profiles p where p.church_id = c.id and p.role not in ('membro', 'desenvolvedor')), '[]'::jsonb),
    'usage', jsonb_build_object(
      'eventos', (select count(*) from public.events e where e.church_id = c.id),
      'escalas', (select count(*) from public.schedules e where e.church_id = c.id),
      'grupos', (select count(*) from public.small_groups e where e.church_id = c.id),
      'videos', (select count(*) from public.videos e where e.church_id = c.id)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'action', a.action, 'details', a.details, 'actor', p.full_name) order by a.at desc)
      from (select * from public.audit_log where church_id = c.id order by at desc limit 30) a
      left join public.profiles p on p.id = a.actor_id), '[]'::jsonb))
    from public.churches c where c.id = p_church);
end;
$$;

create or replace function public.admin_set_test_church(p_church uuid, p_test boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  update public.churches set is_test = p_test where id = p_church and deleted_at is null and is_test <> p_test;
  if not found then return; end if;
  perform public.log_audit('igreja_teste', p_church, null, jsonb_build_object('ligado', p_test));
  if p_test then
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    select p.id, p_church, 'igreja_teste', 'Sua igreja foi marcada como de teste',
           'O suporte pode entrar sem pedir permissão. Se a igreja é real, toque aqui e encerre o acesso.', '/suporte', p_church
      from public.profiles p where p.church_id = p_church and p.role in ('pastor', 'admin');
  end if;
end;
$$;

create or replace function public.admin_trash_church(p_church uuid, p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare
  c public.churches;
begin
  perform public.assert_platform_admin();
  select * into c from public.churches where id = p_church for update;
  if c.id is null or c.deleted_at is not null then
    raise exception 'Esta igreja não está disponível.';
  end if;
  if btrim(coalesce(p_name, '')) <> btrim(c.name) then
    raise exception 'O nome digitado não é igual ao da igreja.';
  end if;
  if c.id = (select church_id from public.profiles where id = auth.uid()) then
    raise exception 'Você faz parte desta igreja. Saia dela antes de excluir.';
  end if;
  if exists (select 1 from public.church_subscriptions where church_id = c.id and asaas_subscription_id is not null and status in ('active', 'past_due')) then
    raise exception 'Esta igreja tem assinatura no Asaas. Cancele a assinatura lá antes, para ela não continuar sendo cobrada.';
  end if;
  update public.churches set deleted_at = now(), is_test = false where id = c.id;
  update public.support_sessions set ended_at = now() where church_id = c.id and ended_at is null;
  perform public.log_audit('igreja_lixeira', c.id, null, jsonb_build_object('nome', c.name));
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, c.id, 'igreja_lixeira', 'Sua igreja foi desativada',
         'Os dados serão apagados em ' || to_char((now() + interval '30 days') at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')
           || '. Baixe o backup ou, se foi engano, fale com o suporte.', '/backup', c.id
    from public.profiles p where p.church_id = c.id and p.role in ('pastor', 'admin');
end;
$$;

create or replace function public.admin_restore_church(p_church uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  update public.churches set deleted_at = null where id = p_church and deleted_at is not null;
  if not found then return; end if;
  perform public.log_audit('igreja_restaurada', p_church, null, '{}'::jsonb);
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, p_church, 'igreja_restaurada', 'Sua igreja voltou a funcionar', 'Nenhum dado foi perdido.', '/dashboard', p_church
    from public.profiles p where p.church_id = p_church and p.role in ('pastor', 'admin');
end;
$$;

-- Antes, apagar a igreja apagava o perfil de todos e deixava as contas quebradas.
alter table public.profiles drop constraint profiles_church_id_fkey;
alter table public.profiles add constraint profiles_church_id_fkey foreign key (church_id) references public.churches(id);

-- Roda todo dia: passados 30 dias, apaga os dados da igreja. As contas ficam, sem igreja.
create or replace function public.purge_deleted_churches()
returns integer language plpgsql security definer set search_path = public as $$
declare
  c record;
  n integer := 0;
begin
  for c in select id, name from public.churches where deleted_at < now() - interval '30 days' for update loop
    perform set_config('app.trusted_assignment', 'on', true);
    update public.profiles set church_id = null, branch_id = null, role = case when role = 'desenvolvedor' then role else 'membro' end where church_id = c.id;
    perform set_config('app.trusted_assignment', 'off', true);
    delete from public.churches where id = c.id;
    perform public.log_audit('igreja_excluida', null, c.id, jsonb_build_object('nome', c.name));
    n := n + 1;
  end loop;
  return n;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['support_info()', 'allow_support(boolean)', 'admin_start_support(uuid)', 'admin_end_support()', 'support_status()', 'support_church()',
    'admin_churches()', 'admin_church(uuid)', 'admin_set_test_church(uuid, boolean)', 'admin_trash_church(uuid, text)', 'admin_restore_church(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['support_allowed_until(uuid)', 'assert_platform_admin()', 'assert_person_of_church()', 'audit_support_change()',
    'audit_platform_change()', 'check_church_on_join()', 'purge_deleted_churches()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  if exists (select 1 from cron.job where jobname = 'limpar_lixeira') then
    perform cron.unschedule('limpar_lixeira');
  end if;
  perform cron.schedule('limpar_lixeira', '30 6 * * *', 'select public.purge_deleted_churches()'); -- 3h30 de Brasília
end $$;
