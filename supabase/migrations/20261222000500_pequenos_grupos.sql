-- =====================================================================
-- Pequenos Grupos
-- ---------------------------------------------------------------------
-- Quem faz o quê:
--   pastor, admin, supervisor   criam, removem e escolhem líderes
--   líder do grupo              cuida só do grupo dele (dados, pedidos, presença)
--   membro                      vê a lista, pede para participar e sai quando quiser
--
-- Minimização (LGPD art. 6º, III): as tabelas não têm acesso direto pelo app.
-- As funções entregam endereço e participantes só a quem é do grupo ou cuida
-- dele, e a presença só a quem cuida. Visitante é só um número, sem nome.
-- Sair da igreja apaga participações e presenças.
-- =====================================================================

create table if not exists public.small_groups (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 80),
  description text check (length(description) <= 500),
  weekday smallint check (weekday between 0 and 6), -- 0 = domingo
  start_time time,
  neighborhood text check (length(neighborhood) <= 80), -- visível para a igreja
  address text check (length(address) <= 200),          -- só participantes e liderança
  created_at timestamptz not null default now()
);
create index if not exists small_groups_church on public.small_groups (church_id);

create table if not exists public.small_group_members (
  group_id uuid not null references public.small_groups(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'participante' check (role in ('participante', 'lider')),
  status text not null default 'pendente' check (status in ('pendente', 'ativo')),
  created_at timestamptz not null default now(),
  primary key (group_id, profile_id),
  check (role = 'participante' or status = 'ativo')
);
create index if not exists small_group_members_profile on public.small_group_members (profile_id);

create table if not exists public.small_group_meetings (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.small_groups(id) on delete cascade,
  date date not null,
  visitors smallint not null default 0 check (visitors between 0 and 999),
  created_at timestamptz not null default now(),
  unique (group_id, date)
);

create table if not exists public.small_group_attendance (
  meeting_id uuid not null references public.small_group_meetings(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  present boolean not null default false,
  primary key (meeting_id, profile_id)
);
create index if not exists small_group_attendance_profile on public.small_group_attendance (profile_id);

do $$
declare t text;
begin
  foreach t in array array['small_groups', 'small_group_members', 'small_group_meetings', 'small_group_attendance'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;

-- ------------------------------------------------------------ quem pode
create or replace function public.can_manage_groups(p_church uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_church is not null and p_church = public.my_church_id()
     and public.has_any_role(array['pastor', 'admin', 'supervisor', 'desenvolvedor']);
$$;

-- Cuida do grupo: gestor da igreja ou líder do próprio grupo.
create or replace function public.can_lead_group(p_group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.small_groups g
     where g.id = p_group and g.church_id = public.my_church_id()
       and (public.can_manage_groups(g.church_id)
            or exists (select 1 from public.small_group_members m
                        where m.group_id = g.id and m.profile_id = auth.uid() and m.role = 'lider')));
$$;

create or replace function public.in_group(p_group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.small_group_members m join public.small_groups g on g.id = m.group_id
     where m.group_id = p_group and m.profile_id = auth.uid() and m.status = 'ativo'
       and g.church_id = public.my_church_id());
$$;

-- Trava única das gravações: permissão e assinatura em dia.
create or replace function public.assert_group_write(p_church uuid, p_allowed boolean)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(p_allowed, false) then
    raise exception 'Você não tem permissão para fazer isso neste grupo.' using errcode = '42501';
  end if;
  if not public.is_platform_admin() and not public.church_has_access(p_church) then
    raise exception 'ASSINATURA_INATIVA: o teste grátis ou a assinatura desta igreja venceu. Regularize em Assinatura para voltar a editar.';
  end if;
end;
$$;

-- ------------------------------------------------------------ leitura
create or replace function public.church_groups()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x.item order by x.name), '[]'::jsonb)
  from (
    select g.name, jsonb_build_object(
      'id', g.id, 'name', g.name, 'description', g.description, 'weekday', g.weekday,
      'start_time', to_char(g.start_time, 'HH24:MI'), 'neighborhood', g.neighborhood,
      'address', case when a.leads or mine.status = 'ativo' then g.address end,
      'my_status', mine.status, 'my_role', mine.role, 'can_lead', a.leads,
      'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
                             from public.small_group_members m join public.profiles p on p.id = m.profile_id
                            where m.group_id = g.id and m.role = 'lider'), '[]'::jsonb),
      'members', (select count(*) from public.small_group_members m where m.group_id = g.id and m.status = 'ativo'),
      'pending', case when a.leads then (select count(*) from public.small_group_members m where m.group_id = g.id and m.status = 'pendente') end,
      -- Frequência média dos últimos 8 encontros, em %.
      'attendance', case when a.leads then (
        select round(100.0 * count(*) filter (where t.present) / nullif(count(*), 0))
          from public.small_group_attendance t
         where t.meeting_id in (select k.id from public.small_group_meetings k where k.group_id = g.id order by k.date desc limit 8)) end,
      'last_meeting', case when a.leads then (select max(k.date) from public.small_group_meetings k where k.group_id = g.id) end
    ) as item
    from public.small_groups g
    left join public.small_group_members mine on mine.group_id = g.id and mine.profile_id = auth.uid()
    cross join lateral (select public.can_manage_groups(g.church_id) or coalesce(mine.role = 'lider', false) as leads) a
    where g.church_id = public.my_church_id()
  ) x;
$$;

-- Participantes: quem é do grupo vê os nomes; pedidos pendentes só para quem cuida.
create or replace function public.group_people(p_group uuid)
returns table (id uuid, full_name text, role text, status text)
language plpgsql stable security definer set search_path = public as $$
declare
  leads boolean := public.can_lead_group(p_group);
begin
  if not leads and not public.in_group(p_group) then
    raise exception 'Só participantes e a liderança veem quem está no grupo.' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, m.role, m.status
      from public.small_group_members m join public.profiles p on p.id = m.profile_id
     where m.group_id = p_group and (leads or m.status = 'ativo')
     order by m.status = 'ativo', m.role = 'participante', p.full_name;
end;
$$;

create or replace function public.group_meetings(p_group uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_lead_group(p_group) then
    raise exception 'Só quem cuida do grupo vê a presença.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', k.id, 'date', k.date, 'visitors', k.visitors,
             'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'present', t.present) order by p.full_name)
                                   from public.small_group_attendance t join public.profiles p on p.id = t.profile_id
                                  where t.meeting_id = k.id), '[]'::jsonb)) order by k.date desc)
      from (select * from public.small_group_meetings where group_id = p_group order by date desc limit 60) k
  ), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------ gravação
-- Cria (p_id nulo) ou edita. Só a gestão da igreja escolhe líderes; quando
-- quem edita é o líder do grupo, p_leaders é ignorado.
create or replace function public.save_group(
  p_id uuid, p_name text, p_description text, p_weekday int, p_time time,
  p_neighborhood text, p_address text, p_leaders uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  church uuid := public.my_church_id();
  manages boolean := public.can_manage_groups(church);
  gid uuid := p_id;
  added uuid[];
begin
  perform public.assert_group_write(church, case when p_id is null then manages else public.can_lead_group(p_id) end);
  if length(btrim(coalesce(p_name, ''))) not between 2 and 80 then
    raise exception 'Informe o nome do grupo (de 2 a 80 letras).';
  end if;

  if gid is null then
    insert into public.small_groups (church_id, name) values (church, btrim(p_name)) returning id into gid;
  end if;
  update public.small_groups set
    name = btrim(p_name), description = nullif(btrim(p_description), ''), weekday = p_weekday, start_time = p_time,
    neighborhood = nullif(btrim(p_neighborhood), ''), address = nullif(btrim(p_address), '')
  where id = gid;

  if manages and p_leaders is not null then
    if exists (select 1 from unnest(p_leaders) l
                where not exists (select 1 from public.profiles p where p.id = l and p.church_id = church)) then
      raise exception 'O líder precisa ser membro da igreja.';
    end if;
    select array_agg(distinct l) into added from unnest(p_leaders) l
     where not exists (select 1 from public.small_group_members m where m.group_id = gid and m.profile_id = l and m.role = 'lider');
    update public.small_group_members set role = 'participante'
     where group_id = gid and role = 'lider' and not (profile_id = any(p_leaders));
    insert into public.small_group_members (group_id, profile_id, role, status)
    select distinct gid, l, 'lider', 'ativo' from unnest(p_leaders) l
    on conflict (group_id, profile_id) do update set role = 'lider', status = 'ativo';
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    select l, church, 'grupo_lider', 'Você agora lidera um grupo', btrim(p_name), '/grupos?grupo=' || gid, gid
      from unnest(added) l where l is distinct from auth.uid();
  end if;
  return gid;
end;
$$;

create or replace function public.delete_group(p_group uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  church uuid;
begin
  select church_id into church from public.small_groups where id = p_group;
  perform public.assert_group_write(church, public.can_manage_groups(church));
  perform public.log_audit('grupo_removido', church, p_group,
    (select jsonb_build_object('nome', name) from public.small_groups where id = p_group));
  delete from public.small_groups where id = p_group;
end;
$$;

-- Pedido de entrada: avisa os líderes ou, se não houver, a gestão da igreja.
create or replace function public.join_group(p_group uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  g public.small_groups;
begin
  select * into g from public.small_groups where id = p_group;
  perform public.assert_group_write(g.church_id, g.church_id = public.my_church_id());
  insert into public.small_group_members (group_id, profile_id) values (g.id, auth.uid()) on conflict do nothing;
  if not found then return; end if;

  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, g.church_id, 'grupo_pedido', 'Pedido para participar: ' || g.name,
         (select full_name from public.profiles where id = auth.uid()) || ' quer participar do grupo.',
         '/grupos?grupo=' || g.id, g.id
    from public.profiles p
   where p.church_id = g.church_id and p.id is distinct from auth.uid()
     and (exists (select 1 from public.small_group_members m where m.group_id = g.id and m.profile_id = p.id and m.role = 'lider')
          or (p.role in ('pastor', 'admin', 'supervisor')
              and not exists (select 1 from public.small_group_members m where m.group_id = g.id and m.role = 'lider')))
     -- Pedir e cancelar várias vezes não enche a caixa de avisos.
     and not exists (select 1 from public.notifications n
                      where n.profile_id = p.id and n.kind = 'grupo_pedido' and n.ref_id = g.id and n.read_at is null
                        and n.body = (select full_name from public.profiles where id = auth.uid()) || ' quer participar do grupo.');
end;
$$;

-- Sair (ou cancelar o pedido) é direito da pessoa: vale mesmo com a assinatura vencida.
create or replace function public.leave_group(p_group uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.small_group_members where group_id = p_group and profile_id = auth.uid();
$$;

-- Líder ou gestão: adiciona direto ou aprova um pedido.
create or replace function public.add_group_member(p_group uuid, p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  g public.small_groups;
begin
  select * into g from public.small_groups where id = p_group;
  perform public.assert_group_write(g.church_id, public.can_lead_group(p_group));
  if not exists (select 1 from public.profiles where id = p_profile and church_id = g.church_id) then
    raise exception 'Esta pessoa não faz parte da igreja.';
  end if;
  insert into public.small_group_members as m (group_id, profile_id, status) values (g.id, p_profile, 'ativo')
  on conflict (group_id, profile_id) do update set status = 'ativo' where m.status = 'pendente';
  if found and p_profile is distinct from auth.uid() then
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    values (p_profile, g.church_id, 'grupo_aprovado', 'Você faz parte do grupo ' || g.name,
            'Toque para ver o endereço e os participantes.', '/grupos?grupo=' || g.id, g.id);
  end if;
end;
$$;

-- Recusa um pedido ou tira alguém. Líder só é retirado pela gestão.
create or replace function public.remove_group_member(p_group uuid, p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  church uuid;
begin
  select church_id into church from public.small_groups where id = p_group;
  perform public.assert_group_write(church, public.can_lead_group(p_group));
  if not public.can_manage_groups(church)
     and exists (select 1 from public.small_group_members where group_id = p_group and profile_id = p_profile and role = 'lider') then
    raise exception 'Só o pastor, admin ou supervisor retira um líder.' using errcode = '42501';
  end if;
  delete from public.small_group_members where group_id = p_group and profile_id = p_profile;
end;
$$;

-- Registra ou corrige a presença de um encontro (um por dia).
create or replace function public.save_group_meeting(p_group uuid, p_date date, p_visitors int, p_present uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  church uuid;
  mid uuid;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select church_id into church from public.small_groups where id = p_group;
  perform public.assert_group_write(church, public.can_lead_group(p_group));
  if p_date is null or p_date > today or p_date < today - 365 then
    raise exception 'Escolha uma data de hoje ou do último ano.';
  end if;
  if coalesce(p_visitors, 0) not between 0 and 999 then
    raise exception 'Número de visitantes inválido.';
  end if;

  select id into mid from public.small_group_meetings where group_id = p_group and date = p_date for update;
  if mid is null then
    insert into public.small_group_meetings (group_id, date, visitors) values (p_group, p_date, coalesce(p_visitors, 0)) returning id into mid;
    insert into public.small_group_attendance (meeting_id, profile_id)
    select mid, profile_id from public.small_group_members where group_id = p_group and status = 'ativo';
  else
    update public.small_group_meetings set visitors = coalesce(p_visitors, 0) where id = mid;
    -- Quem entrou depois só conta neste encontro se for marcado presente.
    insert into public.small_group_attendance (meeting_id, profile_id)
    select mid, m.profile_id from public.small_group_members m
     where m.group_id = p_group and m.status = 'ativo' and m.profile_id = any(coalesce(p_present, '{}'))
    on conflict do nothing;
  end if;
  update public.small_group_attendance set present = profile_id = any(coalesce(p_present, '{}')) where meeting_id = mid;
  return mid;
end;
$$;

create or replace function public.delete_group_meeting(p_meeting uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  gid uuid;
begin
  select group_id into gid from public.small_group_meetings where id = p_meeting;
  perform public.assert_group_write((select church_id from public.small_groups where id = gid), public.can_lead_group(gid));
  delete from public.small_group_meetings where id = p_meeting;
end;
$$;

-- ------------------------------------------------------------ LGPD
-- Mudou de igreja ou saiu dela (por qualquer caminho): some dos grupos e das presenças.
create or replace function public.clear_groups_on_church_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.small_group_attendance where profile_id = new.id;
  delete from public.small_group_members where profile_id = new.id;
  return new;
end;
$$;
drop trigger if exists clear_groups_on_church_change on public.profiles;
create trigger clear_groups_on_church_change
  after update of church_id on public.profiles
  for each row when (old.church_id is distinct from new.church_id)
  execute procedure public.clear_groups_on_church_change();

create or replace function public.export_my_groups()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'participacoes', coalesce((select jsonb_agg(jsonb_build_object('grupo', g.name, 'papel', m.role, 'situacao', m.status, 'desde', m.created_at) order by m.created_at)
      from public.small_group_members m join public.small_groups g on g.id = m.group_id where m.profile_id = auth.uid()), '[]'::jsonb),
    'presencas', coalesce((select jsonb_agg(jsonb_build_object('grupo', g.name, 'data', k.date, 'presente', t.present) order by k.date)
      from public.small_group_attendance t join public.small_group_meetings k on k.id = t.meeting_id
      join public.small_groups g on g.id = k.group_id where t.profile_id = auth.uid()), '[]'::jsonb));
$$;

-- ------------------------------------------------------------ lembrete na véspera
create or replace function public.generate_group_reminders()
returns integer language plpgsql security definer set search_path = public as $$
declare
  amanha date := (now() at time zone 'America/Sao_Paulo')::date + 1;
  n integer;
begin
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select m.profile_id, g.church_id, 'lembrete_grupo', 'Amanhã tem grupo: ' || g.name,
         nullif(concat_ws(' · ', 'Às ' || to_char(g.start_time, 'HH24:MI'), g.neighborhood), ''),
         '/grupos?grupo=' || g.id, g.id
    from public.small_groups g join public.small_group_members m on m.group_id = g.id and m.status = 'ativo'
   where g.weekday = extract(dow from amanha) and public.church_has_access(g.church_id)
     and not exists (select 1 from public.notifications x
                      where x.profile_id = m.profile_id and x.kind = 'lembrete_grupo' and x.ref_id = g.id
                        and x.created_at > now() - interval '20 hours');
  get diagnostics n = row_count;
  return n;
end;
$$;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'lembretes_grupos') then
    perform cron.unschedule('lembretes_grupos');
  end if;
  perform cron.schedule('lembretes_grupos', '0 12 * * *', 'select public.generate_group_reminders()'); -- 9h de Brasília
end $$;

-- ------------------------------------------------------------ permissões
do $$
declare f text;
begin
  foreach f in array array[
    'church_groups()', 'group_people(uuid)', 'group_meetings(uuid)',
    'save_group(uuid, text, text, int, time, text, text, uuid[])', 'delete_group(uuid)', 'join_group(uuid)', 'leave_group(uuid)',
    'add_group_member(uuid, uuid)', 'remove_group_member(uuid, uuid)',
    'save_group_meeting(uuid, date, int, uuid[])', 'delete_group_meeting(uuid)', 'export_my_groups()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['can_manage_groups(uuid)', 'can_lead_group(uuid)', 'in_group(uuid)', 'assert_group_write(uuid, boolean)',
    'clear_groups_on_church_change()', 'generate_group_reminders()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
