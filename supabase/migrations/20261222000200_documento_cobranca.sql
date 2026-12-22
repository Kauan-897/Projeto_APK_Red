-- =====================================================================
-- Documento de cobrança (CPF/CNPJ) fixo por igreja
-- ---------------------------------------------------------------------
-- O pastor informa uma única vez (no cadastro da igreja ou na primeira
-- assinatura). Depois disso só o admin da plataforma pode corrigir.
-- A tabela não tem acesso direto pelo app: tudo passa pelas funções, que
-- devolvem o CPF mascarado.
-- =====================================================================

create table if not exists public.church_billing (
  church_id uuid primary key references public.churches(id) on delete cascade,
  doc text not null check (doc ~ '^(\d{11}|\d{14})$'),
  set_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.church_billing enable row level security;
revoke all on table public.church_billing from public, anon, authenticated;
grant all on table public.church_billing to service_role;

drop trigger if exists church_billing_touch on public.church_billing;
create trigger church_billing_touch
  before update on public.church_billing
  for each row execute procedure public.touch_updated_at();

-- Dígitos verificadores oficiais (espelha src/lib/documentos.js).
create or replace function public.is_valid_cpf_cnpj(value text)
returns boolean language plpgsql immutable set search_path = public as $$
declare
  d text := regexp_replace(coalesce(value, ''), '\D', '', 'g');
  n int := length(d);
  len int;
  total int;
  weight int;
  digit int;
begin
  if n not in (11, 14) or d = repeat(left(d, 1), n) then
    return false;
  end if;
  for len in n - 2 .. n - 1 loop
    total := 0;
    for i in 1 .. len loop
      weight := len + 2 - i;
      if n = 14 then weight := (weight - 2) % 8 + 2; end if;
      total := total + substr(d, i, 1)::int * weight;
    end loop;
    digit := case when total % 11 < 2 then 0 else 11 - total % 11 end;
    if digit <> substr(d, len + 1, 1)::int then return false; end if;
  end loop;
  return true;
end;
$$;

-- CNPJ é público e aparece inteiro; do CPF só aparece o miolo.
create or replace function public.mask_cpf_cnpj(d text)
returns text language sql immutable set search_path = public as $$
  select case length(d)
    when 14 then regexp_replace(d, '^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$', '\1.\2.\3/\4-\5')
    when 11 then regexp_replace(d, '^\d{3}(\d{3})(\d{3})\d{2}$', '***.\1.\2-**')
  end;
$$;

-- Situação do documento da minha igreja (só pastor/admin).
create or replace function public.my_billing_doc()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.profiles;
  current_doc text;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.church_id is null or me.role not in ('pastor', 'admin') then
    raise exception 'Apenas o pastor ou admin da igreja vê os dados de cobrança.' using errcode = '42501';
  end if;
  select doc into current_doc from public.church_billing where church_id = me.church_id;
  return jsonb_build_object(
    -- Igrejas que assinaram antes desta tabela já têm o documento no Asaas.
    'locked', current_doc is not null or exists (
      select 1 from public.church_subscriptions s
       where s.church_id = me.church_id and s.asaas_customer_id is not null),
    'masked', public.mask_cpf_cnpj(current_doc)
  );
end;
$$;

-- Registra o documento uma única vez.
create or replace function public.set_my_billing_doc(new_doc text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.church_id is null or me.role not in ('pastor', 'admin') then
    raise exception 'Apenas o pastor ou admin da igreja informa os dados de cobrança.' using errcode = '42501';
  end if;
  if not public.is_valid_cpf_cnpj(new_doc) then
    raise exception 'CPF ou CNPJ inválido. Confira os números.';
  end if;
  if exists (select 1 from public.church_subscriptions s
              where s.church_id = me.church_id and s.asaas_customer_id is not null) then
    raise exception 'O CPF/CNPJ de cobrança já está definido. Fale com o suporte para corrigir.';
  end if;
  insert into public.church_billing (church_id, doc, set_by)
  values (me.church_id, regexp_replace(new_doc, '\D', '', 'g'), me.id)
  on conflict (church_id) do nothing;
  if not found then
    raise exception 'O CPF/CNPJ de cobrança já está definido. Fale com o suporte para corrigir.';
  end if;
end;
$$;

-- Painel do admin da plataforma: ver (mascarado) e corrigir.
create or replace function public.admin_billing_docs()
returns table (church_id uuid, masked text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  return query select b.church_id, public.mask_cpf_cnpj(b.doc) from public.church_billing b;
end;
$$;

create or replace function public.admin_set_billing_doc(target_church uuid, new_doc text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if not public.is_valid_cpf_cnpj(new_doc) then
    raise exception 'CPF ou CNPJ inválido. Confira os números.';
  end if;
  insert into public.church_billing (church_id, doc, set_by)
  values (target_church, regexp_replace(new_doc, '\D', '', 'g'), auth.uid())
  on conflict (church_id) do update set doc = excluded.doc, set_by = excluded.set_by;
end;
$$;

revoke all on function public.my_billing_doc() from public, anon;
revoke all on function public.set_my_billing_doc(text) from public, anon;
revoke all on function public.admin_billing_docs() from public, anon;
revoke all on function public.admin_set_billing_doc(uuid, text) from public, anon;
grant execute on function public.my_billing_doc() to authenticated;
grant execute on function public.set_my_billing_doc(text) to authenticated;
grant execute on function public.admin_billing_docs() to authenticated;
grant execute on function public.admin_set_billing_doc(uuid, text) to authenticated;
