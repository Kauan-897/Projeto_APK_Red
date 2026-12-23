-- Painel do admin: porta fechada por padrão, modo suporte, registro, igreja de teste e lixeira.
begin;
create extension if not exists pgtap with schema extensions;
select plan(71);

-- 1 admin da plataforma (sem igreja) · 2 pastor A · 3 membro A · 4 pastor B · 5 pessoa sem igreja · 6 admin da plataforma na igreja B
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('d8888888-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.a() returns uuid language sql immutable as $$ select 'd0000000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.b() returns uuid language sql immutable as $$ select 'd0000000-0000-0000-0000-000000000002'::uuid $$;
create function pg_temp.login(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  execute 'set local role authenticated';
end $$;

insert into auth.users (id, email, raw_user_meta_data, aud, role)
select pg_temp.u(n), 'adm' || n || '@t.com', jsonb_build_object('full_name', 'Pessoa ' || n, 'gender', 'M'), 'authenticated', 'authenticated' from generate_series(1, 6) n;
insert into public.churches (id, name) values (pg_temp.a(), 'Igreja A'), (pg_temp.b(), 'Igreja B');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set role = 'desenvolvedor' where id = pg_temp.u(1);
update public.profiles set church_id = pg_temp.a(), role = 'pastor' where id = pg_temp.u(2);
update public.profiles set church_id = pg_temp.a() where id = pg_temp.u(3);
update public.profiles set church_id = pg_temp.b(), role = 'pastor' where id = pg_temp.u(4);
update public.profiles set church_id = pg_temp.b(), role = 'desenvolvedor' where id = pg_temp.u(6);
select set_config('app.trusted_assignment', 'off', true);
insert into public.events (id, church_id, title, date, time) values ('d1111111-0000-0000-0000-000000000001', pg_temp.a(), 'Culto A', '2026-12-25', '19:00');
insert into public.small_groups (id, church_id, name) values ('d2222222-0000-0000-0000-000000000001', pg_temp.a(), 'Grupo A');
insert into public.church_invites (church_id, role) values (pg_temp.a(), 'pastor');
insert into public.personal_notes (profile_id, church_id, content) values (pg_temp.u(3), pg_temp.a(), 'Nota intima');

-- porta fechada por padrão
select pg_temp.login(1);
select is((select count(*)::int from public.events), 0, 'admin não vê eventos das igrejas');
select is((select count(*)::int from public.profiles where id <> auth.uid()), 0, 'nem as pessoas');
select is((select count(*)::int from public.consents where profile_id <> auth.uid()), 0, 'nem os consentimentos');
update public.events set title = 'Invadido' where id = 'd1111111-0000-0000-0000-000000000001';
select throws_ok($$ insert into public.events (church_id, title, date, time) values (pg_temp.a(), 'X', '2026-12-25', '19:00') $$, '42501', null, 'nem cria evento');
select is(public.church_groups(), '[]'::jsonb, 'nem os grupos');
select throws_ok($$ select public.admin_start_support(pg_temp.a()) $$, '42501', null, 'suporte sem permissão é recusado');
select is(public.support_status(), null, 'não está em nenhuma igreja');
select throws_ok($$ select * from public.support_sessions $$, '42501', null, 'sem acesso direto às sessões');
select throws_ok($$ select * from public.support_grants $$, '42501', null, 'nem às permissões');
select throws_ok($$ insert into public.support_grants (church_id) values (pg_temp.a()) $$, '42501', null, 'admin não cria a própria permissão');
select throws_ok($$ select public.allow_support(true) $$, '42501', null, 'nem pela função da igreja');
select throws_ok($$ update public.churches set is_test = true where id = pg_temp.a() $$, '42501', null, 'nem marca teste por fora');
select throws_ok($$ delete from public.churches where id = pg_temp.a() $$, '42501', null, 'nem apaga a igreja direto');

-- portas dos fundos
select throws_ok($$ update public.profiles set church_id = pg_temp.a() where id = auth.uid() $$, '42501', null, 'não se coloca na igreja');
select throws_ok($$ select public.admin_create_user('porta@t.com', 'SenhaForte123', 'Porta', 'pastor', pg_temp.a()) $$, '42501', null, 'não cria pastor em igreja que já tem responsável');
select is((select count(*)::int from public.admin_list_profiles() where id = pg_temp.u(3)), 0, 'não lista membros');

-- painel: números e liderança
select is(jsonb_array_length(public.admin_churches()) >= 2, true, 'painel lista as igrejas');
select is((select (x->>'members')::int from jsonb_array_elements(public.admin_churches()) x where x->>'name' = 'Igreja A'), 2, 'com o número de membros');
select is(jsonb_array_length(public.admin_church(pg_temp.a())->'leaders'), 1, 'e só a liderança');
select unalike(public.admin_church(pg_temp.a())::text, '%Pessoa 3%', 'sem o nome dos membros');
select is((public.admin_church(pg_temp.a())->'usage'->>'eventos')::int, 1, 'com números de uso');

-- quem permite
select pg_temp.login(3);
select throws_ok($$ select public.allow_support(true) $$, '42501', null, 'membro não permite suporte');
select throws_ok($$ select public.support_info() $$, '42501', null, 'nem vê a tela');
select throws_ok($$ select public.admin_churches() $$, '42501', null, 'nem o painel');
select throws_ok($$ select public.admin_start_support(pg_temp.a()) $$, '42501', null, 'nem entra em suporte');
select pg_temp.login(2);
select throws_ok($$ select public.admin_church(pg_temp.b()) $$, '42501', null, 'pastor não abre o painel');
select lives_ok($$ select public.allow_support(true) $$, 'pastor permite');
select is(public.support_info()->>'inside', 'false', 'ainda ninguém entrou');

-- em suporte
select pg_temp.login(1);
select is((select count(*)::int from public.notifications where kind = 'suporte_permitido'), 1, 'admin é avisado');
select is((select count(*)::int from public.events), 0, 'permitir não basta: precisa entrar');
select lives_ok($$ select public.admin_start_support(pg_temp.a()) $$, 'admin entra');
select is(public.my_church_id(), pg_temp.a(), 'passa a estar na igreja A');
select is((select title from public.events), 'Culto A', 'vê o evento, que ninguém tinha alterado');
select is((select count(*)::int from public.church_members()), 2, 'vê os membros');
select lives_ok($$ update public.events set title = 'Culto corrigido' where id = 'd1111111-0000-0000-0000-000000000001' $$, 'corrige um evento');
select is((select count(*)::int from public.church_invites), 0, 'não vê os convites');
select throws_ok($$ insert into public.church_invites (church_id, role) values (pg_temp.a(), 'pastor') $$, '42501', null, 'nem cria convite');
select is((select count(*)::int from public.personal_notes), 0, 'não vê anotações pessoais');
select throws_ok($$ select address, spouse_name, children_details from public.profiles $$, '42501', null, 'nem endereço, cônjuge e filhos');
select throws_ok($$ insert into public.events (church_id, title, date, time) values (pg_temp.b(), 'X', '2026-12-25', '19:00') $$, '42501', null, 'não mexe em outra igreja');
select throws_ok($$ select public.join_group('d2222222-0000-0000-0000-000000000001') $$, 'P0001', null, 'não vira participante de grupo');
select throws_like($$ select public.church_backup() $$, 'Só o pastor%', 'não baixa o backup da igreja');

-- a igreja vê e encerra
select pg_temp.login(2);
select is(public.support_info()->>'inside', 'true', 'pastor vê que o suporte está dentro');
select is((select count(*)::int from public.notifications where kind = 'suporte_entrou'), 1, 'e foi avisado');
select alike((select (public.support_info()->'history')::text), '%Culto corrigido%', 'e vê o que foi alterado');
select lives_ok($$ select public.allow_support(false) $$, 'pastor encerra antes');
select pg_temp.login(1);
select is((select count(*)::int from public.events), 0, 'a porta fecha na hora');
select is(public.support_status(), null, 'admin sai do suporte');

-- vencimento e saída
select pg_temp.login(2);
select public.allow_support(true);
select pg_temp.login(1);
select public.admin_start_support(pg_temp.a());
reset role;
update public.support_grants set expires_at = now() - interval '1 minute' where revoked_at is null;
select pg_temp.login(1);
select is((select count(*)::int from public.events), 0, 'permissão vencida fecha a porta');
select throws_ok($$ select public.admin_start_support(pg_temp.a()) $$, '42501', null, 'e não deixa voltar');

-- admin que também é de uma igreja
select pg_temp.login(6);
select lives_ok($$ insert into public.events (church_id, title, date, time) values (pg_temp.b(), 'Culto B', '2026-12-25', '19:00') $$, 'continua cuidando da própria igreja');
select is((select count(*)::int from public.events), 1, 'e só vê a própria');

-- igreja de teste
select pg_temp.login(1);
select lives_ok($$ select public.admin_set_test_church(pg_temp.b(), true) $$, 'marca igreja de teste');
select lives_ok($$ select public.admin_start_support(pg_temp.b()) $$, 'entra sem pedir');
select is((select count(*)::int from public.events), 1, 'vê a igreja de teste');
select pg_temp.login(4);
select is((select count(*)::int from public.notifications where kind = 'igreja_teste'), 1, 'pastor é avisado da marca');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(5), 'role', 'authenticated')::text, true);
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set church_id = pg_temp.b() where id = pg_temp.u(5);
select set_config('app.trusted_assignment', 'off', true);
select pg_temp.login(1);
select is((select count(*)::int from public.events), 0, 'entrou gente nova: deixa de ser teste');
select public.admin_end_support();

-- pausar e lixeira
update public.churches set is_active = false where id = pg_temp.a();
reset role;
select is(public.church_has_access(pg_temp.a()), false, 'pausada fica somente leitura');
select pg_temp.login(1);
update public.churches set is_active = true where id = pg_temp.a();
select throws_ok($$ select public.admin_trash_church(pg_temp.a(), 'Igreja') $$, 'P0001', null, 'nome errado não exclui');
reset role;
update public.church_subscriptions set status = 'active', asaas_subscription_id = 'sub_x' where church_id = pg_temp.a();
select pg_temp.login(1);
select throws_like($$ select public.admin_trash_church(pg_temp.a(), 'Igreja A') $$, '%Asaas%', 'com cobrança ativa não exclui');
reset role;
update public.church_subscriptions set status = 'trialing', asaas_subscription_id = null where church_id = pg_temp.a();
select pg_temp.login(6);
select throws_ok($$ select public.admin_trash_church(pg_temp.b(), 'Igreja B') $$, 'P0001', null, 'não exclui a igreja de que faz parte');
select pg_temp.login(1);
select lives_ok($$ select public.admin_trash_church(pg_temp.a(), 'Igreja A') $$, 'vai para a lixeira');
select pg_temp.login(2);
select is((public.my_church_access()->>'has_access')::boolean, false, 'fica somente leitura');
select is((select count(*)::int from public.events), 1, 'sem perder nada');
select lives_ok($$ select public.church_backup() $$, 'e o pastor ainda baixa o backup');
reset role;
select is(public.purge_deleted_churches(), 0, 'não apaga antes de 30 dias');
select pg_temp.login(1);
select public.admin_restore_church(pg_temp.a());
select pg_temp.login(2);
select is((public.my_church_access()->>'has_access')::boolean, true, 'restaurar devolve o acesso');
select pg_temp.login(1);
select public.admin_trash_church(pg_temp.a(), 'Igreja A');
reset role;
select set_config('request.jwt.claims', '', true);
update public.churches set deleted_at = now() - interval '31 days' where id = pg_temp.a();
select is(public.purge_deleted_churches(), 1, 'apaga depois de 30 dias');
select is((select count(*)::int from public.events where church_id = pg_temp.a()), 0, 'com os dados da igreja');
select is((select role || coalesce(church_id::text, ' sem igreja') from public.profiles where id = pg_temp.u(2)), 'membro sem igreja', 'mas a conta da pessoa continua');
set local role anon;
select throws_ok($$ select public.admin_churches() $$, '42501', null, 'sem login não abre o painel');

select * from finish();
rollback;
