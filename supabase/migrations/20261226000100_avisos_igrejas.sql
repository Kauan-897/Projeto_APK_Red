-- =====================================================================
-- Avisos da plataforma: o admin escreve uma vez e as igrejas recebem
-- ---------------------------------------------------------------------
-- * Vai para a liderança (pastor/admin) ou para todas as pessoas das igrejas.
-- * Pode ir só para as igrejas de teste, para conferir antes.
-- * Cada pessoa recebe uma notificação. Com destaque, ela aparece também no
--   topo das telas até ser lida, fechada ou passar do prazo.
-- * Cancelar apaga as notificações já entregues.
-- * O admin vê só quantas pessoas receberam e viram, nunca quem.
-- =====================================================================

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('novidade', 'manutencao', 'importante')),
  title text not null check (char_length(title) between 3 and 80),
  body text not null check (char_length(body) between 1 and 1000),
  audience text not null check (audience in ('lideranca', 'todos')),
  only_test boolean not null default false,
  highlight_until timestamptz, -- nulo = só na lista de notificações
  recipients integer not null default 0,
  churches integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz
);
create index if not exists notifications_announcement on public.notifications (ref_id) where kind = 'aviso_plataforma';

alter table public.announcements enable row level security;
revoke all on table public.announcements from public, anon, authenticated;
grant all on table public.announcements to service_role;

-- Quem recebe. Igreja na lixeira fica de fora; pausada recebe.
create or replace function public.announce_targets(p_audience text, p_only_test boolean)
returns table (profile_id uuid, church_id uuid) language sql stable security definer set search_path = public as $$
  select p.id, p.church_id from public.profiles p join public.churches c on c.id = p.church_id
   where c.deleted_at is null and (c.is_test or not p_only_test)
     and p.role is distinct from 'desenvolvedor'
     and (p_audience = 'todos' or p.role in ('pastor', 'admin'));
$$;

create or replace function public.announce_send(p_kind text, p_title text, p_body text, p_audience text,
                                                p_only_test boolean, p_highlight_days integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  a public.announcements;
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''), E' \n\r\t');
  total integer;
begin
  if not public.is_platform_admin() then
    raise exception 'Só o administrador da plataforma envia avisos.' using errcode = '42501';
  end if;
  if char_length(v_title) not between 3 and 80 then raise exception 'O título precisa ter de 3 a 80 letras.'; end if;
  if char_length(v_body) not between 1 and 1000 then raise exception 'Escreva um aviso de até 1000 letras.'; end if;
  if coalesce(p_highlight_days, -1) not between 0 and 30 then raise exception 'O destaque vai de 0 a 30 dias.'; end if;
  -- Dois cliques, ou duas pessoas ao mesmo tempo, não mandam o mesmo aviso duas vezes.
  perform pg_advisory_xact_lock(hashtext('announce_send'));
  if exists (select 1 from public.announcements x where x.title = v_title and x.body = v_body and x.audience = p_audience
              and x.only_test = p_only_test and x.cancelled_at is null and x.created_at > now() - interval '10 minutes') then
    raise exception 'Este aviso acabou de ser enviado.';
  end if;

  insert into public.announcements (kind, title, body, audience, only_test, highlight_until, created_by)
  values (p_kind, v_title, v_body, p_audience, p_only_test,
          case when p_highlight_days > 0 then now() + make_interval(days => p_highlight_days) end, auth.uid())
  returning * into a;

  insert into public.notifications (profile_id, church_id, kind, title, body, ref_id)
  select t.profile_id, t.church_id, 'aviso_plataforma', v_title, v_body, a.id from public.announce_targets(p_audience, p_only_test) t;
  get diagnostics total = row_count;
  if total = 0 then raise exception 'Ninguém receberia este aviso.'; end if;

  update public.announcements set recipients = total,
         churches = (select count(distinct n.church_id) from public.notifications n where n.kind = 'aviso_plataforma' and n.ref_id = a.id)
   where id = a.id;
  return total;
end;
$$;

create or replace function public.announce_cancel(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Só o administrador da plataforma cancela avisos.' using errcode = '42501';
  end if;
  update public.announcements set cancelled_at = now() where id = p_id and cancelled_at is null;
  delete from public.notifications where kind = 'aviso_plataforma' and ref_id = p_id;
end;
$$;

-- Avisos enviados e quantas pessoas receberiam cada opção.
create or replace function public.announce_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Só o administrador da plataforma vê os avisos enviados.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'reach', (select jsonb_object_agg(o.audience || case when o.test then '_teste' else '' end,
                (select jsonb_build_object('people', count(*), 'churches', count(distinct t.church_id)) from public.announce_targets(o.audience, o.test) t))
              from (select a.audience, b.test from unnest(array['lideranca', 'todos']) a(audience), unnest(array[false, true]) b(test)) o),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'kind', a.kind, 'title', a.title, 'body', a.body, 'audience', a.audience, 'only_test', a.only_test,
        'highlight_until', a.highlight_until, 'recipients', a.recipients, 'churches', a.churches,
        'created_at', a.created_at, 'cancelled', a.cancelled_at is not null,
        -- As lidas somem depois de 90 dias; por isso conta as que ainda não foram lidas.
        'seen', a.recipients - (select count(*) from public.notifications n where n.kind = 'aviso_plataforma' and n.ref_id = a.id and n.read_at is null)
      ) order by a.created_at desc)
      from (select * from public.announcements order by created_at desc limit 50) a), '[]'::jsonb));
end;
$$;

-- Avisos em destaque que a pessoa logada ainda não leu.
create or replace function public.announce_active()
returns table (notification_id bigint, kind text, title text, body text)
language sql stable security definer set search_path = public as $$
  select n.id, a.kind, a.title, a.body
    from public.notifications n join public.announcements a on a.id = n.ref_id
   where n.profile_id = auth.uid() and n.kind = 'aviso_plataforma' and n.read_at is null
     and a.cancelled_at is null and a.highlight_until > now()
   order by a.created_at desc;
$$;

do $$
declare f text;
begin
  foreach f in array array['announce_send(text, text, text, text, boolean, integer)', 'announce_cancel(uuid)', 'announce_list()', 'announce_active()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke all on function public.announce_targets(text, boolean) from public, anon, authenticated;
end $$;
