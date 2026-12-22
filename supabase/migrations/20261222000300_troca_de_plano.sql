-- =====================================================================
-- Trocas de plano no meio do mês pago e cobrança da diferença
-- ---------------------------------------------------------------------
-- A troca vale na hora. Quando o plano novo é mais caro, fica uma
-- diferença "pendente" para o admin da plataforma cobrar ou dispensar.
-- Quem grava aqui são as Edge Functions (service_role).
-- =====================================================================

create table if not exists public.plan_changes (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  from_plan text references public.plans(id),
  to_plan text not null references public.plans(id),
  changed_by uuid references public.profiles(id) on delete set null,
  by_platform boolean not null default false,
  suggested_cents integer not null default 0 check (suggested_cents >= 0),
  charged_cents integer check (charged_cents > 0),
  status text not null default 'sem_diferenca'
    check (status in ('sem_diferenca', 'pendente', 'gerando', 'cobrada', 'paga', 'dispensada')),
  asaas_payment_id text unique,
  invoice_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.plan_changes is
  'Trocas de plano com o mês já pago. A diferença nunca altera a validade da assinatura.';

create index if not exists plan_changes_church on public.plan_changes (church_id, created_at desc);

alter table public.plan_changes enable row level security;
revoke all on table public.plan_changes from public, anon, authenticated;
grant select on table public.plan_changes to authenticated;
grant all on table public.plan_changes to service_role;

create policy plan_changes_select on public.plan_changes for select to authenticated
  using (public.is_platform_admin() or public.is_church_admin(church_id));

drop trigger if exists plan_changes_touch on public.plan_changes;
create trigger plan_changes_touch
  before update on public.plan_changes
  for each row execute procedure public.touch_updated_at();

-- Avisa pastor/admin da igreja: troca feita pela plataforma e diferença cobrada.
create or replace function public.notify_plan_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cobrada' and old.status is distinct from 'cobrada' then
    insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
    select p.id, new.church_id, 'diferenca_plano', 'Fatura da diferença de plano',
           'R$ ' || replace(to_char(new.charged_cents / 100.0, 'FM999990.00'), '.', ',')
             || ' pela mudança para o plano ' || (select name from public.plans where id = new.to_plan) || '.',
           '/assinatura', new.id
      from public.profiles p
     where p.church_id = new.church_id and p.role in ('pastor', 'admin');
  end if;
  return new;
end;
$$;
revoke all on function public.notify_plan_change() from public, anon, authenticated;

drop trigger if exists plan_changes_notify on public.plan_changes;
create trigger plan_changes_notify
  after update on public.plan_changes
  for each row execute procedure public.notify_plan_change();

-- O admin da plataforma decide não cobrar.
create or replace function public.admin_waive_plan_change(change_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  update public.plan_changes set status = 'dispensada' where id = change_id and status = 'pendente';
  if not found then
    raise exception 'Esta diferença já foi cobrada ou dispensada.';
  end if;
end;
$$;
revoke all on function public.admin_waive_plan_change(uuid) from public, anon;
grant execute on function public.admin_waive_plan_change(uuid) to authenticated;
