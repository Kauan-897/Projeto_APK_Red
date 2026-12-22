-- Trocas de plano: quem vê, quem decide e o aviso da fatura.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

create function pg_temp.signup(uid uuid, mail text) returns void language sql as $$
  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values (uid, mail, jsonb_build_object('full_name', mail, 'gender', 'M'), 'authenticated', 'authenticated');
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.signup(('d1111111-0000-0000-0000-00000000000' || n)::uuid, 'troca' || n || '@t.com') from generate_series(1, 4) n;
insert into public.churches (id, name) values
  ('d0000000-0000-0000-0000-000000000001', 'Igreja Troca'), ('d0000000-0000-0000-0000-000000000002', 'Outra Igreja');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set church_id = 'd0000000-0000-0000-0000-000000000001', role = 'pastor' where id = 'd1111111-0000-0000-0000-000000000001';
update public.profiles set church_id = 'd0000000-0000-0000-0000-000000000001', role = 'membro' where id = 'd1111111-0000-0000-0000-000000000002';
update public.profiles set church_id = 'd0000000-0000-0000-0000-000000000002', role = 'pastor' where id = 'd1111111-0000-0000-0000-000000000003';
update public.profiles set role = 'desenvolvedor' where id = 'd1111111-0000-0000-0000-000000000004';
select set_config('app.trusted_assignment', 'off', true);
insert into public.plan_changes (id, church_id, from_plan, to_plan, suggested_cents, status) values
  ('d2222222-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'essencial', 'crescimento', 3000, 'pendente'),
  ('d2222222-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'crescimento', 'expansao', 6000, 'pendente');

select pg_temp.login('d1111111-0000-0000-0000-000000000001');
select is((select count(*)::int from public.plan_changes), 2, 'pastor vê as trocas da própria igreja');
select throws_ok($$ update public.plan_changes set status = 'paga' $$, '42501', null, 'pastor não altera');
select throws_ok($$ insert into public.plan_changes (church_id, to_plan) values ('d0000000-0000-0000-0000-000000000001', 'ilimitado') $$, '42501', null, 'pastor não cria');
select throws_ok($$ select public.admin_waive_plan_change('d2222222-0000-0000-0000-000000000001') $$, '42501', null, 'pastor não dispensa');

select pg_temp.login('d1111111-0000-0000-0000-000000000002');
select is((select count(*)::int from public.plan_changes), 0, 'membro não vê');
select pg_temp.login('d1111111-0000-0000-0000-000000000003');
select is((select count(*)::int from public.plan_changes), 0, 'outra igreja não vê');

select pg_temp.login('d1111111-0000-0000-0000-000000000004');
select is((select count(*)::int from public.plan_changes where church_id = 'd0000000-0000-0000-0000-000000000001'), 2, 'admin da plataforma vê');
select lives_ok($$ select public.admin_waive_plan_change('d2222222-0000-0000-0000-000000000001') $$, 'admin dispensa');
select throws_ok($$ select public.admin_waive_plan_change('d2222222-0000-0000-0000-000000000001') $$, 'P0001', null, 'não dispensa duas vezes');

reset role;
update public.plan_changes set status = 'cobrada', charged_cents = 5990 where id = 'd2222222-0000-0000-0000-000000000002';
update public.plan_changes set status = 'paga' where id = 'd2222222-0000-0000-0000-000000000002';
select is((select count(*)::int from public.notifications where ref_id = 'd2222222-0000-0000-0000-000000000002'), 1, 'só o pastor é avisado, uma vez');
select is((select body from public.notifications where ref_id = 'd2222222-0000-0000-0000-000000000002'),
  'R$ 59,90 pela mudança para o plano Expansão.', 'aviso com o valor');
set local role anon;
select throws_ok($$ select * from public.plan_changes $$, '42501', null, 'sem login não lê');

select * from finish();
rollback;
