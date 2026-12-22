-- =====================================================================
-- FASE 3 — NOTIFICAÇÕES (central dentro do app)
-- ---------------------------------------------------------------------
-- Gatilhos geram avisos automaticamente; um job diário (pg_cron) gera
-- lembretes. É a base para enviar também por e-mail/push no futuro:
-- cada linha de notifications é um aviso a entregar.
--
--  escala_atribuida   liderança escalou o membro
--  escala_aprovada    liderança aprovou quem se voluntariou
--  escala_voluntario  (liderança) alguém se voluntariou
--  escala_recusada    (liderança) membro recusou a escala
--  ministerio_aprovado  entrada no ministério aprovada
--  ministerio_pedido  (líder do ministério) pedido para entrar
--  evento_novo        novo evento na igreja
--  lembrete_evento    evento amanhã
--  lembrete_escala    escalado amanhã
--  teste_acabando     (pastor/admin) teste grátis termina em até 3 dias
-- =====================================================================

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  church_id uuid references public.churches(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  ref_id uuid,                       -- escala/evento/ministério de origem
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_profile_idx on public.notifications (profile_id, created_at desc);
-- Lembretes não se repetem para o mesmo item.
create unique index if not exists notifications_reminder_once
  on public.notifications (profile_id, kind, ref_id)
  where kind in ('lembrete_evento', 'lembrete_escala', 'teste_acabando');

alter table public.notifications enable row level security;
create policy notifications_select_own on public.notifications for select to authenticated
  using (profile_id = auth.uid());
create policy notifications_delete_own on public.notifications for delete to authenticated
  using (profile_id = auth.uid());
-- Atualização só para marcar como lida (função abaixo); sem insert pelo app.

-- Tempo real: o sino atualiza sem recarregar a página.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

create or replace function public.mark_notifications_read(ids bigint[] default null)
returns integer language sql security definer set search_path = public as $$
  with upd as (
    update public.notifications set read_at = now()
     where profile_id = auth.uid() and read_at is null and (ids is null or id = any(ids))
    returning 1
  )
  select count(*)::int from upd;
$$;

-- ------------------------------------------------------------ helpers
create or replace function public.notify(p_profile uuid, p_church uuid, p_kind text, p_title text,
                                         p_body text default null, p_link text default null, p_ref uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  values (p_profile, p_church, p_kind, p_title, p_body, p_link, p_ref)
  on conflict do nothing;
$$;

-- Avisa toda a liderança da igreja (menos quem causou o evento).
create or replace function public.notify_leaders(p_church uuid, p_kind text, p_title text,
                                                 p_body text default null, p_link text default null, p_ref uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, p_church, p_kind, p_title, p_body, p_link, p_ref
    from public.profiles p
   where p.church_id = p_church
     and p.role in ('pastor', 'admin', 'lider_homem', 'lider_mulher', 'supervisor')
     and p.id is distinct from auth.uid();
$$;

create or replace function public.fmt_date(d date)
returns text language sql immutable as $$ select to_char(d, 'DD/MM/YYYY') $$;

-- ------------------------------------------------------------ escalas
create or replace function public.notify_schedule_members()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s public.schedules;
  member_name text;
  quando text;
begin
  select * into s from public.schedules where id = new.schedule_id;
  if s.id is null then return new; end if;
  select full_name into member_name from public.profiles where id = new.profile_id;
  quando := public.fmt_date(s.date) || ' às ' || to_char(s.time, 'HH24:MI');

  if tg_op = 'INSERT' then
    if new.status = 'aguardando_lider' then
      perform public.notify_leaders(s.church_id, 'escala_voluntario',
        coalesce(member_name, 'Um membro') || ' se voluntariou',
        s.title || ' — ' || quando, '/escalas', s.id);
    elsif new.profile_id is distinct from auth.uid() then
      perform public.notify(new.profile_id, s.church_id, 'escala_atribuida',
        'Você foi escalado: ' || s.title,
        coalesce(new.role_name || ' · ', '') || quando || '. Confirme sua presença.', '/escalas', s.id);
    end if;

  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    if old.status = 'aguardando_lider' and new.status in ('pendente', 'confirmado') then
      perform public.notify(new.profile_id, s.church_id, 'escala_aprovada',
        'Participação aprovada: ' || s.title, quando, '/escalas', s.id);
    elsif new.status = 'recusado' and new.profile_id = auth.uid() then
      perform public.notify_leaders(s.church_id, 'escala_recusada',
        coalesce(member_name, 'Um membro') || ' recusou a escala',
        s.title || ' — ' || quando, '/escalas', s.id);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists notify_schedule_members on public.schedule_members;
create trigger notify_schedule_members
  after insert or update on public.schedule_members
  for each row execute procedure public.notify_schedule_members();

-- ------------------------------------------------------------ ministérios
create or replace function public.notify_profile_ministries()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  m public.ministries;
  member_name text;
begin
  select * into m from public.ministries where id = new.ministry_id;
  if m.id is null then return new; end if;

  if tg_op = 'INSERT' and new.status = 'pendente' then
    select full_name into member_name from public.profiles where id = new.profile_id;
    if m.leader_id is not null and m.leader_id is distinct from auth.uid() then
      perform public.notify(m.leader_id, m.church_id, 'ministerio_pedido',
        coalesce(member_name, 'Um membro') || ' quer entrar em ' || m.name, null, '/membros', m.id);
    elsif m.leader_id is null then
      perform public.notify_leaders(m.church_id, 'ministerio_pedido',
        coalesce(member_name, 'Um membro') || ' quer entrar em ' || m.name, null, '/membros', m.id);
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'pendente' and new.status = 'ativo' then
    perform public.notify(new.profile_id, m.church_id, 'ministerio_aprovado',
      'Você entrou no ministério ' || m.name, null, '/membros', m.id);
  end if;
  return new;
end;
$$;

drop trigger if exists notify_profile_ministries on public.profile_ministries;
create trigger notify_profile_ministries
  after insert or update on public.profile_ministries
  for each row execute procedure public.notify_profile_ministries();

-- ------------------------------------------------------------ eventos
create or replace function public.notify_new_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, new.church_id, 'evento_novo', 'Novo evento: ' || new.title,
         public.fmt_date(new.date) || case when coalesce(new.is_all_day, false) then '' else ' às ' || to_char(new.time, 'HH24:MI') end
           || coalesce(' · ' || new.location, ''),
         '/eventos', new.id
    from public.profiles p
   where p.church_id = new.church_id and p.id is distinct from auth.uid();
  return new;
end;
$$;

drop trigger if exists notify_new_event on public.events;
create trigger notify_new_event
  after insert on public.events
  for each row execute procedure public.notify_new_event();

-- ------------------------------------------------------------ lembretes diários
create or replace function public.generate_daily_reminders()
returns integer language plpgsql security definer set search_path = public as $$
declare
  amanha date := (now() at time zone 'America/Sao_Paulo')::date + 1;
  total integer := 0;
  n integer;
begin
  -- Eventos de amanhã → todos os membros da igreja
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, e.church_id, 'lembrete_evento', 'Amanhã: ' || e.title,
         case when coalesce(e.is_all_day, false) then 'O dia todo' else 'Às ' || to_char(e.time, 'HH24:MI') end
           || coalesce(' · ' || e.location, ''),
         '/eventos', e.id
    from public.events e join public.profiles p on p.church_id = e.church_id
   where e.date = amanha and public.church_has_access(e.church_id)
  on conflict do nothing;
  get diagnostics n = row_count; total := total + n;

  -- Escalados amanhã → só quem está na escala
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select sm.profile_id, s.church_id, 'lembrete_escala', 'Amanhã você está escalado: ' || s.title,
         coalesce(sm.role_name || ' · ', '') || 'Às ' || to_char(s.time, 'HH24:MI') || coalesce(' · ' || s.location, ''),
         '/escalas', s.id
    from public.schedule_members sm join public.schedules s on s.id = sm.schedule_id
   where s.date = amanha and sm.status in ('pendente', 'confirmado') and public.church_has_access(s.church_id)
  on conflict do nothing;
  get diagnostics n = row_count; total := total + n;

  -- Teste grátis acabando → pastor/admin
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, s.church_id, 'teste_acabando',
         'Seu teste grátis termina em ' || greatest(1, ceil(extract(epoch from (s.trial_ends_at - now())) / 86400))::int || ' dia(s)',
         'Escolha um plano para continuar editando depois do teste.', '/assinatura', s.church_id
    from public.church_subscriptions s join public.profiles p on p.church_id = s.church_id
   where s.status = 'trialing' and s.trial_ends_at between now() and now() + interval '3 days'
     and p.role in ('pastor', 'admin')
  on conflict do nothing;
  get diagnostics n = row_count; total := total + n;

  -- Limpeza: avisos lidos com mais de 90 dias (minimização, LGPD art. 16)
  delete from public.notifications where read_at is not null and read_at < now() - interval '90 days';

  return total;
end;
$$;

-- Agenda o job todo dia às 9h de Brasília (12h UTC).
create extension if not exists pg_cron;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'lembretes_diarios') then
    perform cron.unschedule('lembretes_diarios');
  end if;
  perform cron.schedule('lembretes_diarios', '0 12 * * *', 'select public.generate_daily_reminders()');
end $$;

-- ------------------------------------------------------------ export LGPD inclui notificações
create or replace function public.export_my_notifications()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('titulo', title, 'texto', body, 'criada_em', created_at, 'lida_em', read_at)
                            order by created_at), '[]'::jsonb)
    from public.notifications where profile_id = auth.uid();
$$;

-- ------------------------------------------------------------ permissões
revoke all on function public.mark_notifications_read(bigint[]) from public, anon;
revoke all on function public.notify(uuid, uuid, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.notify_leaders(uuid, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.notify_schedule_members() from public, anon, authenticated;
revoke all on function public.notify_profile_ministries() from public, anon, authenticated;
revoke all on function public.notify_new_event() from public, anon, authenticated;
revoke all on function public.generate_daily_reminders() from public, anon, authenticated;
revoke all on function public.export_my_notifications() from public, anon;
grant execute on function public.mark_notifications_read(bigint[]) to authenticated;
grant execute on function public.export_my_notifications() to authenticated;
