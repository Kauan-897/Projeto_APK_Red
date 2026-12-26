-- =====================================================================
-- Pedidos de ajuda: conversa entre a igreja e o suporte, dentro do app
-- ---------------------------------------------------------------------
-- * Só pastor/admin abre e lê os pedidos da própria igreja.
-- * O admin da plataforma lê e responde todos: é o que a igreja escreveu para ele.
-- * Pedir ajuda funciona também com a igreja pausada, sem pagar ou na lixeira.
-- * Pode liberar o acesso do suporte por 24 horas no mesmo pedido.
-- * Para a igreja, quem responde aparece como "Suporte", sem o nome da pessoa.
-- * As tabelas ficam fechadas: tudo passa pelas funções abaixo.
-- =====================================================================

create table if not exists public.help_requests (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  kind text not null check (kind in ('problema', 'duvida', 'pagamento', 'sugestao')),
  subject text not null check (char_length(subject) between 3 and 80),
  waiting_support boolean not null default true, -- falso = a última resposta foi do suporte
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists help_requests_church on public.help_requests (church_id, updated_at desc);

create table if not exists public.help_messages (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.help_requests(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  from_support boolean not null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists help_messages_request on public.help_messages (request_id, id);
create index if not exists help_messages_author on public.help_messages (author_id, created_at);

alter table public.help_requests enable row level security;
alter table public.help_messages enable row level security;
revoke all on table public.help_requests, public.help_messages from public, anon, authenticated;
grant all on table public.help_requests, public.help_messages to service_role;

-- De que lado está quem chama: 'suporte', 'igreja' ou erro. Usa o cadastro da
-- pessoa, e não my_church_id(), para o modo suporte não misturar os lados.
create or replace function public.help_side(p_church uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.role = 'desenvolvedor' then return 'suporte'; end if;
  if me.church_id = p_church and me.role in ('pastor', 'admin') then return 'igreja'; end if;
  raise exception 'Pedido não encontrado.' using errcode = '42501';
end;
$$;

-- Grava a mensagem e avisa o outro lado.
create or replace function public.help_add_message(p_request uuid, p_support boolean, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.help_requests;
  msg text := btrim(coalesce(p_body, ''), E' \n\r\t');
begin
  if char_length(msg) not between 1 and 2000 then
    raise exception 'Escreva uma mensagem de até 2000 letras.';
  end if;
  if not p_support and (select count(*) from public.help_messages where author_id = auth.uid() and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Muitas mensagens em pouco tempo. Tente de novo daqui a pouco.';
  end if;
  insert into public.help_messages (request_id, author_id, from_support, body) values (p_request, auth.uid(), p_support, msg);
  update public.help_requests set waiting_support = not p_support, updated_at = now(), closed_at = null where id = p_request returning * into r;

  if p_support then
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    select p.id, r.church_id, 'ajuda_resposta', 'O suporte respondeu: ' || r.subject, left(msg, 120), '/suporte?pedido=' || r.id, r.id
      from public.profiles p where p.church_id = r.church_id and p.role in ('pastor', 'admin');
  else
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    select p.id, p.church_id, 'ajuda_pedido', 'Pedido de ajuda: ' || (select name from public.churches where id = r.church_id), r.subject, '/admin?aba=ajuda&pedido=' || r.id, r.id
      from public.profiles p where p.role = 'desenvolvedor';
  end if;
end;
$$;

create or replace function public.help_open(p_kind text, p_subject text, p_body text, p_allow_support boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
  title text := btrim(coalesce(p_subject, ''));
  new_id uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.church_id is null or me.role not in ('pastor', 'admin') then
    raise exception 'Só o pastor ou administrador pede ajuda ao suporte.' using errcode = '42501';
  end if;
  if char_length(title) not between 3 and 80 then
    raise exception 'O assunto precisa ter de 3 a 80 letras.';
  end if;
  -- Trava a igreja: dois envios juntos não passam do limite.
  perform 1 from public.churches where id = me.church_id for update;
  if (select count(*) from public.help_requests where church_id = me.church_id and closed_at is null) >= 10 then
    raise exception 'Sua igreja já tem 10 pedidos abertos. Continue a conversa em um deles.';
  end if;
  insert into public.help_requests (church_id, kind, subject) values (me.church_id, p_kind, title) returning id into new_id;
  perform public.help_add_message(new_id, false, p_body);
  if p_allow_support then
    perform public.allow_support(true);
  end if;
  return new_id;
end;
$$;

-- Responder um pedido resolvido abre ele de novo.
create or replace function public.help_reply(p_request uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.help_add_message(p_request,
    public.help_side((select church_id from public.help_requests where id = p_request)) = 'suporte', p_body);
end;
$$;

create or replace function public.help_close(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.help_requests;
  side text;
begin
  select * into r from public.help_requests where id = p_request for update;
  side := public.help_side(r.church_id);
  if r.id is null or r.closed_at is not null then return; end if;
  update public.help_requests set closed_at = now(), updated_at = now(), waiting_support = false where id = r.id;
  if side = 'suporte' then
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    select p.id, r.church_id, 'ajuda_resposta', 'Pedido resolvido: ' || r.subject, 'Se ainda não deu certo, responda no mesmo pedido.', '/suporte?pedido=' || r.id, r.id
      from public.profiles p where p.church_id = r.church_id and p.role in ('pastor', 'admin');
  end if;
end;
$$;

-- Uma lista só para os dois lados. A igreja recebe os dela; o suporte, todos.
create or replace function public.help_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.profiles;
  support boolean;
begin
  select * into me from public.profiles where id = auth.uid();
  support := coalesce(me.role = 'desenvolvedor', false);
  if not support and (me.church_id is null or me.role not in ('pastor', 'admin')) then
    raise exception 'Só o pastor ou administrador vê os pedidos de ajuda.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'church_id', r.church_id, 'church_name', c.name, 'kind', r.kind, 'subject', r.subject,
      'waiting_support', r.waiting_support, 'closed', r.closed_at is not null, 'created_at', r.created_at, 'updated_at', r.updated_at,
      'messages', (select jsonb_agg(jsonb_build_object('id', m.id, 'from_support', m.from_support, 'body', m.body, 'at', m.created_at,
          'author', case when m.from_support and not support then null else p.full_name end) order by m.id)
        from public.help_messages m left join public.profiles p on p.id = m.author_id where m.request_id = r.id)
    ) order by r.closed_at is not null, r.updated_at desc)
      from (select * from public.help_requests h where support or h.church_id = me.church_id
             order by h.closed_at is not null, h.updated_at desc limit 200) r
      join public.churches c on c.id = r.church_id), '[]'::jsonb);
end;
$$;

-- LGPD: o que a pessoa escreveu vai na cópia dos dados dela.
create or replace function public.export_my_help()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('assunto', r.subject, 'texto', m.body, 'criada_em', m.created_at) order by m.id), '[]'::jsonb)
    from public.help_messages m join public.help_requests r on r.id = m.request_id where m.author_id = auth.uid();
$$;

do $$
declare f text;
begin
  foreach f in array array['help_open(text, text, text, boolean)', 'help_reply(uuid, text)', 'help_close(uuid)', 'help_list()', 'export_my_help()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['help_side(uuid)', 'help_add_message(uuid, boolean, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
