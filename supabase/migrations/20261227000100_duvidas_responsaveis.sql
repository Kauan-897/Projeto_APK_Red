-- =====================================================================
-- Dúvidas para os responsáveis
-- ---------------------------------------------------------------------
-- * Não é um chat entre pessoas. O membro pergunta e os responsáveis respondem.
-- * Dúvida de evento: organizadores do evento + pastor/admin.
--   Dúvida geral: toda a liderança.
-- * Sempre há pelo menos dois responsáveis lendo, e o pastor lê todas.
-- * Quem começa (ou reabre) é sempre o membro; o responsável só responde.
-- * Só maiores de 18 com a data de nascimento informada.
-- * Qualquer mensagem pode ser denunciada; quem escreveu não fica sabendo.
-- * O suporte da plataforma não lê: usa o cadastro da pessoa, e não my_church_id().
-- * As tabelas ficam fechadas: tudo passa pelas funções abaixo.
-- =====================================================================

create table if not exists public.event_organizers (
  event_id uuid not null references public.events(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  primary key (event_id, profile_id)
);
create index if not exists event_organizers_profile on public.event_organizers (profile_id);

create table if not exists public.church_questions (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  asker_id uuid references public.profiles(id) on delete set null,
  topic text not null check (topic in ('evento', 'igreja', 'grupos', 'ministerios', 'outro')),
  event_id uuid references public.events(id) on delete set null,
  title text not null, -- nome do evento ou do assunto; continua legível se o evento for apagado
  waiting_answer boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists church_questions_church on public.church_questions (church_id, updated_at desc);
create index if not exists church_questions_asker on public.church_questions (asker_id);
create index if not exists church_questions_event on public.church_questions (event_id);

create table if not exists public.church_question_messages (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.church_questions(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  from_asker boolean not null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists church_question_messages_question on public.church_question_messages (question_id, id);
create index if not exists church_question_messages_author on public.church_question_messages (author_id, created_at);

create table if not exists public.church_question_reports (
  message_id bigint not null references public.church_question_messages(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  primary key (message_id, reporter_id)
);
create index if not exists church_question_reports_reporter on public.church_question_reports (reporter_id);

do $$
declare t text;
begin
  foreach t in array array['event_organizers', 'church_questions', 'church_question_messages', 'church_question_reports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;

-- O suporte pode corrigir organizadores; fica no histórico da igreja.
drop trigger if exists audit_support_change on public.event_organizers;
create trigger audit_support_change after insert or update or delete on public.event_organizers
  for each row execute procedure public.audit_support_change();

-- ------------------------------------------------------------ regras internas
-- 'sim', 'nao' ou 'sem_data'
create or replace function public.adult_status(p_birth date)
returns text language sql stable set search_path = public as $$
  select case when p_birth is null then 'sem_data'
              when p_birth <= ((now() at time zone 'America/Sao_Paulo')::date - interval '18 years')::date then 'sim'
              else 'nao' end;
$$;

-- Responsáveis que recebem e leem a dúvida, sem contar quem perguntou.
create or replace function public.question_people(p_church uuid, p_topic text, p_event uuid, p_asker uuid)
returns table (profile_id uuid, organizer boolean) language sql stable security definer set search_path = public as $$
  with people as (
    select p.id, p.role,
           exists (select 1 from public.event_organizers o where o.event_id = p_event and o.profile_id = p.id) as organizer
      from public.profiles p
     where p.church_id = p_church and p.id is distinct from p_asker
       and (p.role in ('pastor', 'admin') or public.adult_status(p.birth_date) <> 'nao')
  ), direct as (
    select id from people where role in ('pastor', 'admin') or organizer
  )
  select id, organizer from people
   where id in (select id from direct)
      or (role in ('supervisor', 'lider_homem', 'lider_mulher')
          and (p_topic <> 'evento' or (select count(*) from direct) < 2));
$$;

-- Quem analisa a denúncia: pastor/admin que não escreveu a mensagem; na falta, a
-- liderança; na falta dela, o outro responsável que já lê a dúvida.
create or replace function public.question_reviewers(q public.church_questions, p_author uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  with people as (
    select id, case when role in ('pastor', 'admin') then 1 when role in ('supervisor', 'lider_homem', 'lider_mulher') then 2 else 3 end as level
      from public.profiles
     where church_id = q.church_id and id is distinct from p_author and id is distinct from q.asker_id
       and (role in ('pastor', 'admin', 'supervisor', 'lider_homem', 'lider_mulher')
            or id in (select x.profile_id from public.question_people(q.church_id, q.topic, q.event_id, q.asker_id) x))
  )
  select id from people where level = (select min(level) from people);
$$;

-- Lado de quem chama: 'membro' (perguntou), 'responsavel', 'analise' (só denúncia) ou nulo.
create or replace function public.question_side(q public.church_questions)
returns text language sql stable security definer set search_path = public as $$
  select case
    when q.id is null or not exists (select 1 from public.profiles where id = auth.uid() and church_id = q.church_id) then null
    when q.asker_id = auth.uid() then 'membro'
    when exists (select 1 from public.question_people(q.church_id, q.topic, q.event_id, q.asker_id) x where x.profile_id = auth.uid()) then 'responsavel'
    when exists (select 1 from public.church_question_messages m join public.church_question_reports r on r.message_id = m.id
                  where m.question_id = q.id and auth.uid() in (select public.question_reviewers(q, m.author_id))) then 'analise'
  end;
$$;

create or replace function public.question_require_access(p_church uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.church_has_access(p_church) then
    raise exception 'ASSINATURA_INATIVA: a igreja está em modo somente leitura. Fale com a liderança.';
  end if;
end;
$$;

create or replace function public.question_add_message(p_question uuid, p_from_asker boolean, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  q public.church_questions;
  msg text := btrim(coalesce(p_body, ''), E' \n\r\t');
begin
  if char_length(msg) not between 1 and 1000 then
    raise exception 'Escreva uma mensagem de até 1000 letras.';
  end if;
  if p_from_asker and (select count(*) from public.church_question_messages where author_id = auth.uid() and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Muitas mensagens em pouco tempo. Tente de novo daqui a pouco.';
  end if;
  insert into public.church_question_messages (question_id, author_id, from_asker, body) values (p_question, auth.uid(), p_from_asker, msg);
  update public.church_questions set waiting_answer = p_from_asker, updated_at = now(), closed_at = null where id = p_question returning * into q;

  if p_from_asker then
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    select x.profile_id, q.church_id, 'duvida_nova', 'Dúvida: ' || q.title, left(msg, 120), '/duvidas?duvida=' || q.id, q.id
      from public.question_people(q.church_id, q.topic, q.event_id, q.asker_id) x;
  elsif q.asker_id is not null then
    perform public.notify(q.asker_id, q.church_id, 'duvida_resposta', 'Responderam sua dúvida: ' || q.title, left(msg, 120), '/duvidas?duvida=' || q.id, q.id);
  end if;
end;
$$;

-- ------------------------------------------------------------ organizadores do evento
-- Liderança, ou membro com 18 anos ou mais informados.
create or replace function public.organizer_candidates()
returns table (id uuid, full_name text) language sql stable security definer set search_path = public as $$
  select p.id, p.full_name from public.profiles p
   where p.church_id = public.my_church_id() and public.is_church_leader(p.church_id)
     and case when p.role in ('pastor', 'admin', 'supervisor', 'lider_homem', 'lider_mulher')
              then public.adult_status(p.birth_date) <> 'nao' else public.adult_status(p.birth_date) = 'sim' end
   order by p.full_name;
$$;

create or replace function public.set_event_organizers(p_event uuid, p_people uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare
  e public.events;
  people uuid[] := coalesce(p_people, '{}');
begin
  select * into e from public.events where id = p_event for update;
  if e.id is null or not public.is_church_leader(e.church_id) then
    raise exception 'Só a liderança escolhe os organizadores.' using errcode = '42501';
  end if;
  if not public.is_platform_admin() then perform public.question_require_access(e.church_id); end if;
  if cardinality(people) > 10 then raise exception 'Escolha até 10 organizadores.'; end if;
  if exists (select 1 from unnest(people) x where not exists (select 1 from public.organizer_candidates() c where c.id = x)) then
    raise exception 'O organizador precisa ser da igreja e ter 18 anos ou mais.';
  end if;
  delete from public.event_organizers where event_id = e.id and profile_id <> all (people);
  with added as (
    insert into public.event_organizers (event_id, profile_id) select distinct e.id, x from unnest(people) x
    on conflict do nothing returning profile_id
  )
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select profile_id, e.church_id, 'evento_organizador', 'Você organiza: ' || e.title, 'As dúvidas sobre este evento chegam para você.', '/eventos', e.id
    from added where profile_id is distinct from auth.uid();
end;
$$;

create or replace function public.event_organizers_list(p_event uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]'::jsonb)
    from public.event_organizers o
    join public.events e on e.id = o.event_id and e.church_id = public.my_church_id()
    join public.profiles p on p.id = o.profile_id and p.church_id = e.church_id
   where o.event_id = p_event;
$$;

-- ------------------------------------------------------------ perguntar e responder
-- Antes de enviar: se a pessoa pode perguntar e quem vai ler.
create or replace function public.question_info(p_event uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.profiles;
  people jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.church_id is null then raise exception 'Entre em uma igreja primeiro.' using errcode = '42501'; end if;
  if p_event is not null and not exists (select 1 from public.events where id = p_event and church_id = me.church_id) then
    raise exception 'Evento não encontrado.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'organizer', x.organizer) order by x.organizer desc, p.full_name), '[]'::jsonb)
    into people
    from public.question_people(me.church_id, case when p_event is null then 'igreja' else 'evento' end, p_event, me.id) x
    join public.profiles p on p.id = x.profile_id;
  return jsonb_build_object('adult', public.adult_status(me.birth_date), 'people', people, 'enough', jsonb_array_length(people) >= 2);
end;
$$;

create or replace function public.question_open(p_topic text, p_event uuid, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
  label text;
  new_id uuid;
begin
  -- Trava a pessoa: dois envios juntos não passam do limite.
  select * into me from public.profiles where id = auth.uid() for update;
  if me.church_id is null then raise exception 'Entre em uma igreja primeiro.' using errcode = '42501'; end if;
  if public.adult_status(me.birth_date) <> 'sim' then
    raise exception 'Só maiores de 18 anos enviam dúvidas. Peça ao seu responsável para perguntar.' using errcode = '42501';
  end if;
  perform public.question_require_access(me.church_id);
  if p_topic = 'evento' then
    select title into label from public.events where id = p_event and church_id = me.church_id;
    if label is null then raise exception 'Evento não encontrado.' using errcode = '42501'; end if;
  else
    p_event := null;
    label := case p_topic when 'igreja' then 'Sobre a igreja' when 'grupos' then 'Pequenos Grupos'
                          when 'ministerios' then 'Ministérios e escalas' when 'outro' then 'Outro assunto' end;
    if label is null then raise exception 'Escolha o assunto.'; end if;
  end if;
  if (select count(*) from public.question_people(me.church_id, p_topic, p_event, me.id)) < 2 then
    raise exception 'A igreja precisa de pelo menos dois responsáveis para receber dúvidas.';
  end if;
  if (select count(*) from public.church_questions where asker_id = me.id and closed_at is null) >= 5 then
    raise exception 'Você já tem 5 dúvidas abertas. Continue em uma delas.';
  end if;
  insert into public.church_questions (church_id, asker_id, topic, event_id, title) values (me.church_id, me.id, p_topic, p_event, label) returning id into new_id;
  perform public.question_add_message(new_id, true, p_body);
  return new_id;
end;
$$;

create or replace function public.question_reply(p_question uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  q public.church_questions;
  side text;
begin
  select * into q from public.church_questions where id = p_question for update;
  side := public.question_side(q);
  if side is null or side = 'analise' then raise exception 'Dúvida não encontrada.' using errcode = '42501'; end if;
  perform public.question_require_access(q.church_id);
  if side = 'membro' then
    if (select public.adult_status(birth_date) from public.profiles where id = auth.uid()) <> 'sim' then
      raise exception 'Só maiores de 18 anos enviam dúvidas. Peça ao seu responsável para perguntar.' using errcode = '42501';
    end if;
    if (select count(*) from public.question_people(q.church_id, q.topic, q.event_id, q.asker_id)) < 2 then
      raise exception 'A igreja precisa de pelo menos dois responsáveis para receber dúvidas.';
    end if;
  else
    if q.closed_at is not null then raise exception 'Dúvida encerrada. Só quem perguntou pode reabrir.'; end if;
    if q.asker_id is null or not exists (select 1 from public.profiles where id = q.asker_id and church_id = q.church_id) then
      raise exception 'Quem perguntou não está mais na igreja.';
    end if;
  end if;
  perform public.question_add_message(q.id, side = 'membro', p_body);
end;
$$;

create or replace function public.question_close(p_question uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  q public.church_questions;
begin
  select * into q from public.church_questions where id = p_question for update;
  if coalesce(public.question_side(q), 'analise') = 'analise' then raise exception 'Dúvida não encontrada.' using errcode = '42501'; end if;
  update public.church_questions set closed_at = now(), updated_at = now(), waiting_answer = false where id = q.id and closed_at is null;
end;
$$;

-- ------------------------------------------------------------ denúncia (vale até com a igreja em somente leitura)
create or replace function public.question_report(p_message bigint, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  m public.church_question_messages;
  q public.church_questions;
begin
  select * into m from public.church_question_messages where id = p_message;
  select * into q from public.church_questions where id = m.question_id;
  if public.question_side(q) is null then raise exception 'Mensagem não encontrada.' using errcode = '42501'; end if;
  if m.author_id = auth.uid() then raise exception 'Esta mensagem é sua.'; end if;
  if not exists (select 1 from public.question_reviewers(q, m.author_id)) then
    raise exception 'Não há outro responsável para analisar. Procure alguém de confiança e, em caso de perigo, ligue 190.';
  end if;
  insert into public.church_question_reports (message_id, reporter_id, reason)
  values (m.id, auth.uid(), nullif(btrim(p_reason), '')) on conflict do nothing;
  if not found then return; end if;
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select x, q.church_id, 'duvida_denuncia', 'Mensagem denunciada', 'Abra a conversa para analisar: ' || q.title, '/duvidas?duvida=' || q.id, q.id
    from public.question_reviewers(q, m.author_id) x where x is distinct from auth.uid();
end;
$$;

create or replace function public.question_review(p_message bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.church_question_messages m join public.church_questions q on q.id = m.question_id
                  where m.id = p_message and auth.uid() in (select public.question_reviewers(q, m.author_id))) then
    raise exception 'Mensagem não encontrada.' using errcode = '42501';
  end if;
  update public.church_question_reports set reviewed_at = now() where message_id = p_message and reviewed_at is null;
end;
$$;

-- ------------------------------------------------------------ leitura
create or replace function public.question_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'title', q.title, 'topic', q.topic, 'side', q.side, 'asker', a.full_name,
      'waiting_answer', q.waiting_answer, 'closed', q.closed_at is not null, 'created_at', q.created_at, 'updated_at', q.updated_at,
      'readers', (select jsonb_agg(p.full_name order by p.full_name) from public.question_people(q.church_id, q.topic, q.event_id, q.asker_id) x join public.profiles p on p.id = x.profile_id),
      'messages', (select jsonb_agg(jsonb_build_object('id', m.id, 'from_asker', m.from_asker, 'mine', m.author_id is not distinct from auth.uid(),
          'author', p.full_name, 'body', m.body, 'at', m.created_at,
          'reported', exists (select 1 from public.church_question_reports r where r.message_id = m.id and r.reporter_id = auth.uid()),
          -- Só quem analisa sabe da denúncia; quem escreveu a mensagem, não.
          'reports', case when auth.uid() in (select public.question_reviewers(q.item, m.author_id)) then
            (select jsonb_agg(jsonb_build_object('reason', r.reason, 'reviewed', r.reviewed_at is not null) order by r.created_at)
               from public.church_question_reports r where r.message_id = m.id) end) order by m.id)
        from public.church_question_messages m left join public.profiles p on p.id = m.author_id where m.question_id = q.id)
    ) order by q.closed_at is not null, q.updated_at desc), '[]'::jsonb)
    from (select c.*, c as item, s.side from public.church_questions c, lateral (select public.question_side(c) as side) s
           where c.church_id = (select church_id from public.profiles where id = auth.uid()) and s.side is not null
           order by c.closed_at is not null, c.updated_at desc limit 200) q
    left join public.profiles a on a.id = q.asker_id;
$$;

-- ------------------------------------------------------------ LGPD
create or replace function public.export_my_questions()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('assunto', q.title, 'texto', m.body, 'criada_em', m.created_at) order by m.id), '[]'::jsonb)
    from public.church_question_messages m join public.church_questions q on q.id = m.question_id where m.author_id = auth.uid();
$$;

-- Saiu da igreja ou excluiu a conta: as dúvidas dela somem, menos as denunciadas.
create or replace function public.forget_questions()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  with gone as (
    delete from public.church_questions q where q.asker_id = old.id
       and not exists (select 1 from public.church_question_messages m join public.church_question_reports r on r.message_id = m.id where m.question_id = q.id)
    returning q.id
  )
  delete from public.notifications n using gone where n.ref_id = gone.id;
  delete from public.event_organizers where profile_id = old.id;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists forget_questions_leave on public.profiles;
create trigger forget_questions_leave after update of church_id on public.profiles
  for each row when (old.church_id is distinct from new.church_id) execute procedure public.forget_questions();
drop trigger if exists forget_questions_delete on public.profiles;
create trigger forget_questions_delete before delete on public.profiles
  for each row execute procedure public.forget_questions();

-- ------------------------------------------------------------ permissões
do $$
declare f text;
begin
  foreach f in array array['organizer_candidates()', 'set_event_organizers(uuid, uuid[])', 'event_organizers_list(uuid)', 'question_info(uuid)',
    'question_open(text, uuid, text)', 'question_reply(uuid, text)', 'question_close(uuid)', 'question_report(bigint, text)',
    'question_review(bigint)', 'question_list()', 'export_my_questions()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['adult_status(date)', 'question_people(uuid, text, uuid, uuid)', 'question_reviewers(public.church_questions, uuid)',
    'question_side(public.church_questions)', 'question_require_access(uuid)', 'question_add_message(uuid, boolean, text)', 'forget_questions()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
