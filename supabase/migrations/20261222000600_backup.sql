-- =====================================================================
-- Backup da igreja em planilhas + aviso de aparelho novo
-- ---------------------------------------------------------------------
--   pastor, admin   tudo da própria igreja
--   supervisor      eventos, escalas e grupos (sem contatos, presença nem endereço do grupo)
--   demais cargos   não baixam
--
-- * A senha precisa ter sido digitada há poucos minutos (conferido aqui, não só na tela).
-- * O arquivo nunca traz mais do que o app já mostra: endereço, cônjuge, filhos
--   e anotações pessoais ficam de fora (LGPD art. 6º, III).
-- * Funciona com a assinatura vencida: os dados são da igreja.
-- * Todo download fica no registro de operações (art. 37).
-- Módulo novo (ex.: financeiro) = mais uma chave em "planilhas" de church_backup().
-- =====================================================================

create table if not exists public.backup_prefs (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  church_id uuid not null references public.churches(id) on delete cascade,
  frequency text not null default 'semanal' check (frequency in ('semanal', 'mensal', 'desligado')),
  last_backup_at timestamptz,
  primary key (profile_id, church_id)
);

-- Navegadores em que a conta já entrou. O id é aleatório, criado pelo app.
create table if not exists public.known_devices (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  device_id uuid not null,
  label text not null check (length(label) <= 60),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (profile_id, device_id)
);

alter table public.backup_prefs enable row level security;
alter table public.known_devices enable row level security;
revoke all on table public.backup_prefs, public.known_devices from public, anon, authenticated;
grant all on table public.backup_prefs, public.known_devices to service_role;

-- 'completo', 'parcial' ou nulo (não pode).
create or replace function public.backup_scope()
returns text language sql stable security definer set search_path = public as $$
  select case when p.role in ('pastor', 'admin') then 'completo' when p.role = 'supervisor' then 'parcial' end
    from public.profiles p where p.id = auth.uid() and p.church_id is not null;
$$;

-- Senha digitada nos últimos 10 minutos (o login grava a hora no token).
create or replace function public.password_is_recent()
returns boolean language sql stable set search_path = public as $$
  select coalesce((
    select max((a->>'timestamp')::bigint) > extract(epoch from now()) - 600
      from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) a
     where a->>'method' = 'password'), false);
$$;

-- json (e não jsonb) para manter a ordem das colunas nas planilhas.
create or replace function public.church_backup()
returns json language plpgsql security definer set search_path = public as $$
declare
  scope text := public.backup_scope();
  church uuid := public.my_church_id();
  tz constant text := 'America/Sao_Paulo';
  result json;
begin
  if scope is null then
    raise exception 'Só o pastor, admin ou supervisor pode baixar o backup.' using errcode = '42501';
  end if;
  if not public.password_is_recent() then
    raise exception 'SENHA_NECESSARIA: confirme sua senha para baixar o backup.' using errcode = '42501';
  end if;

  select json_build_object(
    'igreja', (select name from public.churches where id = church),
    'escopo', scope,
    'planilhas', json_build_object(
      'eventos', (select json_agg(t) from (
        select e.title as "Evento", to_char(e.date, 'DD/MM/YYYY') as "Data", to_char(e.time, 'HH24:MI') as "Horário",
               to_char(e.end_date, 'DD/MM/YYYY') as "Data final", to_char(e.end_time, 'HH24:MI') as "Horário final",
               e.location as "Local", e.description as "Descrição"
          from public.events e where e.church_id = church order by e.date, e.time) t),
      'escalas', (select json_agg(t) from (
        select s.title as "Escala", to_char(s.date, 'DD/MM/YYYY') as "Data", to_char(s.time, 'HH24:MI') as "Horário",
               s.location as "Local", p.full_name as "Pessoa", sm.role_name as "Função", sm.status as "Situação"
          from public.schedules s
          left join public.schedule_members sm on sm.schedule_id = s.id
          left join public.profiles p on p.id = sm.profile_id
         where s.church_id = church order by s.date, s.time, p.full_name) t),
      'grupos', (select json_agg(t) from (
        select g.name as "Grupo", (array['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'])[g.weekday + 1] as "Dia",
               to_char(g.start_time, 'HH24:MI') as "Horário", g.neighborhood as "Bairro",
               case when scope = 'completo' then g.address else '(só no backup completo)' end as "Endereço", g.description as "Descrição"
          from public.small_groups g where g.church_id = church order by g.name) t),
      'grupos-participantes', (select json_agg(t) from (
        select g.name as "Grupo", p.full_name as "Pessoa", m.role as "Papel", m.status as "Situação"
          from public.small_group_members m
          join public.small_groups g on g.id = m.group_id
          join public.profiles p on p.id = m.profile_id
         where g.church_id = church order by g.name, p.full_name) t),
      'grupos-encontros', case when scope = 'completo' then (select json_agg(t) from (
        select g.name as "Grupo", to_char(k.date, 'DD/MM/YYYY') as "Data", k.visitors as "Visitantes",
               p.full_name as "Pessoa", case when a.present then 'Sim' when not a.present then 'Não' end as "Presente"
          from public.small_group_meetings k
          join public.small_groups g on g.id = k.group_id
          left join public.small_group_attendance a on a.meeting_id = k.id
          left join public.profiles p on p.id = a.profile_id
         where g.church_id = church order by g.name, k.date, p.full_name) t) end,
      'membros', case when scope = 'completo' then (select json_agg(t) from (
        select p.full_name as "Nome", p.email as "E-mail", p.role as "Cargo", b.name as "Filial", p.gender as "Gênero",
               to_char(p.birth_date, 'DD/MM/YYYY') as "Nascimento", to_char(p.created_at at time zone tz, 'DD/MM/YYYY') as "Cadastro"
          from public.profiles p left join public.branches b on b.id = p.branch_id and b.church_id = church
         where p.church_id = church order by p.full_name) t) end,
      'ministerios', case when scope = 'completo' then (select json_agg(t) from (
        select m.name as "Ministério", m.description as "Descrição", l.full_name as "Líder", p.full_name as "Pessoa", pm.status as "Situação"
          from public.ministries m
          left join public.profiles l on l.id = m.leader_id
          left join public.profile_ministries pm on pm.ministry_id = m.id
          left join public.profiles p on p.id = pm.profile_id
         where m.church_id = church order by m.name, p.full_name) t) end,
      'presencas-eventos', case when scope = 'completo' then (select json_agg(t) from (
        select e.title as "Evento", to_char(e.date, 'DD/MM/YYYY') as "Data", p.full_name as "Pessoa", a.status as "Situação"
          from public.attendance a
          join public.events e on e.id = a.event_id
          join public.profiles p on p.id = a.profile_id
         where e.church_id = church order by e.date, p.full_name) t) end,
      'filiais', case when scope = 'completo' then (select json_agg(t) from (
        select b.name as "Filial", b.address as "Endereço" from public.branches b where b.church_id = church order by b.name) t) end,
      'videos', case when scope = 'completo' then (select json_agg(t) from (
        select v.title as "Título", v.url as "Link", v.description as "Descrição", to_char(v.created_at at time zone tz, 'DD/MM/YYYY') as "Publicado"
          from public.videos v where v.church_id = church order by v.created_at) t) end
    )) into result;

  insert into public.backup_prefs (profile_id, church_id, last_backup_at) values (auth.uid(), church, now())
  on conflict (profile_id, church_id) do update set last_backup_at = now();
  update public.notifications set read_at = now()
   where profile_id = auth.uid() and kind = 'lembrete_backup' and read_at is null;
  perform public.log_audit('backup_baixado', church, auth.uid(), jsonb_build_object('escopo', scope));
  return result;
end;
$$;

-- Tela de backup. O histórico de quem baixou só aparece para pastor e admin.
create or replace function public.backup_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'escopo', s.scope,
    'frequency', coalesce(b.frequency, 'semanal'),
    'last_backup_at', b.last_backup_at,
    'history', case when s.scope = 'completo' then coalesce((
      select jsonb_agg(jsonb_build_object('at', h.at, 'name', p.full_name, 'escopo', h.details->>'escopo') order by h.at desc)
        from (select * from public.audit_log a where a.church_id = public.my_church_id() and a.action = 'backup_baixado'
               order by a.at desc limit 10) h
        left join public.profiles p on p.id = h.actor_id), '[]'::jsonb) end)
  from (select public.backup_scope() as scope) s
  left join public.backup_prefs b on b.profile_id = auth.uid() and b.church_id = public.my_church_id()
  where s.scope is not null;
$$;

create or replace function public.set_backup_frequency(p_frequency text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.backup_scope() is null then
    raise exception 'Só o pastor, admin ou supervisor recebe o lembrete de backup.' using errcode = '42501';
  end if;
  insert into public.backup_prefs (profile_id, church_id, frequency) values (auth.uid(), public.my_church_id(), p_frequency)
  on conflict (profile_id, church_id) do update set frequency = excluded.frequency;
end;
$$;

-- Lembrete: conta desde o último backup (ou desde o cadastro) e não empilha avisos.
create or replace function public.generate_backup_reminders()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, p.church_id, 'lembrete_backup', 'Hora de fazer o backup',
         coalesce('Seu último backup foi em ' || to_char(b.last_backup_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || '.',
                  'Você ainda não baixou uma cópia dos dados da igreja.'),
         '/backup', p.church_id
    from public.profiles p
    left join public.backup_prefs b on b.profile_id = p.id and b.church_id = p.church_id
    cross join lateral (select case coalesce(b.frequency, 'semanal') when 'semanal' then interval '7 days' when 'mensal' then interval '30 days' end as every) f
   where p.role in ('pastor', 'admin', 'supervisor') and public.church_has_access(p.church_id)
     and f.every is not null
     -- 1 hora de folga: quem baixou às 9h05 é lembrado às 9h da semana seguinte.
     and coalesce(b.last_backup_at, p.created_at) < now() - f.every + interval '1 hour'
     and not exists (select 1 from public.notifications x
                      where x.profile_id = p.id and x.kind = 'lembrete_backup'
                        and (x.read_at is null or x.created_at > now() - f.every + interval '1 hour'));
  get diagnostics n = row_count;
  -- Aparelhos sem uso há 6 meses deixam de ser guardados (minimização).
  delete from public.known_devices where last_seen_at < now() - interval '180 days';
  return n;
end;
$$;

-- Chamada a cada abertura do app. Avisa só se a conta já tinha outro aparelho.
create or replace function public.register_device(p_device uuid, p_label text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
  name text := left(coalesce(nullif(btrim(p_label), ''), 'Aparelho'), 60);
  others boolean;
begin
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null or p_device is null then return false; end if;
  update public.known_devices set last_seen_at = now(), label = name where profile_id = me.id and device_id = p_device;
  if found then return false; end if;

  select exists (select 1 from public.known_devices where profile_id = me.id) into others;
  insert into public.known_devices (profile_id, device_id, label) values (me.id, p_device, name);
  -- Guarda no máximo 20: apaga os que estão há mais tempo sem uso.
  delete from public.known_devices where profile_id = me.id and device_id in (
    select device_id from public.known_devices where profile_id = me.id order by last_seen_at desc, device_id offset 20);
  if others then
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    values (me.id, me.church_id, 'aparelho_novo', 'Sua conta entrou em um aparelho novo',
            name || ', em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
              || '. Se não foi você, toque aqui para trocar a senha e sair dos outros aparelhos.', '/meus-dados', p_device);
  end if;
  return others;
end;
$$;

create or replace function public.export_my_devices()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('aparelho', label, 'primeiro_acesso', first_seen_at, 'ultimo_acesso', last_seen_at) order by first_seen_at), '[]'::jsonb)
    from public.known_devices where profile_id = auth.uid();
$$;

do $$
declare f text;
begin
  foreach f in array array['church_backup()', 'backup_status()', 'set_backup_frequency(text)', 'register_device(uuid, text)', 'export_my_devices()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['backup_scope()', 'password_is_recent()', 'generate_backup_reminders()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;

  if exists (select 1 from cron.job where jobname = 'lembretes_backup') then
    perform cron.unschedule('lembretes_backup');
  end if;
  perform cron.schedule('lembretes_backup', '0 12 * * *', 'select public.generate_backup_reminders()'); -- 9h de Brasília
end $$;
