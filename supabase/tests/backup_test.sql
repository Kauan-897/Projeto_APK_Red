-- Backup: quem baixa, o que vai no arquivo, senha recente, lembrete e aparelho novo.
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

-- 1 pastor · 2 supervisor · 3 membro · 4 pastor de outra igreja · 5 líder de homens · 6 desenvolvedor na igreja
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('b2222222-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.login(n int, ago int default 30, method text default 'password') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', method, 'timestamp', extract(epoch from now())::bigint - ago)))::text, true);
  execute 'set local role authenticated';
end $$;

insert into auth.users (id, email, raw_user_meta_data, aud, role)
select pg_temp.u(n), 'backup' || n || '@t.com', jsonb_build_object('full_name', 'Pessoa ' || n, 'gender', 'M'), 'authenticated', 'authenticated' from generate_series(1, 6) n;
insert into public.churches (id, name) values
  ('b0000000-0000-0000-0000-000000000001', 'Igreja Backup'), ('b0000000-0000-0000-0000-000000000002', 'Igreja Vizinha');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set church_id = 'b0000000-0000-0000-0000-000000000001',
  role = (array['pastor', 'supervisor', 'membro', '', 'lider_homem', 'desenvolvedor'])[right(id::text, 1)::int],
  address = 'Rua Particular, 7', spouse_name = 'Conjuge Secreto' where id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(5), pg_temp.u(6));
update public.profiles set church_id = 'b0000000-0000-0000-0000-000000000002', role = 'pastor' where id = pg_temp.u(4);
select set_config('app.trusted_assignment', 'off', true);
insert into public.events (church_id, title, date, time) values
  ('b0000000-0000-0000-0000-000000000001', 'Culto Nosso', '2026-12-25', '19:00'),
  ('b0000000-0000-0000-0000-000000000002', 'Culto Vizinho', '2026-12-25', '19:00');
insert into public.schedules (id, church_id, title, date, time) values ('b3333333-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Som', '2026-12-25', '18:00');
insert into public.schedule_members (schedule_id, profile_id, role_name, status) values ('b3333333-0000-0000-0000-000000000001', pg_temp.u(3), 'Som', 'confirmado');
insert into public.small_groups (id, church_id, name, weekday, address) values ('b4444444-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Grupo Sul', 3, 'Casa Fechada, 9');
insert into public.small_group_members (group_id, profile_id, status) values ('b4444444-0000-0000-0000-000000000001', pg_temp.u(3), 'ativo');
insert into public.personal_notes (profile_id, church_id, content) values (pg_temp.u(3), 'b0000000-0000-0000-0000-000000000001', 'Nota Intima');

create temp table b (who text, j json);
grant all on b to authenticated;

-- quem pode
select pg_temp.login(3);
select throws_ok($$ select public.church_backup() $$, '42501', null, 'membro não baixa');
select is(public.backup_status(), null, 'membro não vê a tela');
select throws_ok($$ select public.set_backup_frequency('mensal') $$, '42501', null, 'membro não configura lembrete');
select throws_ok($$ select * from public.backup_prefs $$, '42501', null, 'sem leitura direta das preferências');
select throws_ok($$ select * from public.known_devices $$, '42501', null, 'sem leitura direta dos aparelhos');
select pg_temp.login(5);
select throws_ok($$ select public.church_backup() $$, '42501', null, 'líder de homens não baixa');
select pg_temp.login(6);
select throws_ok($$ select public.church_backup() $$, '42501', null, 'admin da plataforma não baixa dados da igreja');

-- senha recente
select pg_temp.login(1, 3600);
select throws_like($$ select public.church_backup() $$, 'SENHA_NECESSARIA%', 'senha antiga é recusada');
select pg_temp.login(1, 10, 'otp');
select throws_like($$ select public.church_backup() $$, 'SENHA_NECESSARIA%', 'entrar por link não vale como senha');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated')::text, true);
select throws_like($$ select public.church_backup() $$, 'SENHA_NECESSARIA%', 'token sem a hora da senha é recusado');

-- completo
select pg_temp.login(1);
select lives_ok($$ insert into b select 'pastor', public.church_backup() $$, 'pastor baixa');
select is((select j->>'igreja' from b where who = 'pastor'), 'Igreja Backup', 'nome da igreja');
select is((select json_array_length(j->'planilhas'->'membros') from b where who = 'pastor'), 5, 'todos os membros da igreja');
select is((select j->'planilhas'->'eventos'->0->>'Data' from b where who = 'pastor'), '25/12/2026', 'datas em formato brasileiro');
select unalike((select j::text from b where who = 'pastor'), '%Vizinh%', 'nada da outra igreja');
select unalike((select j::text from b where who = 'pastor'), '%Rua Particular%', 'sem endereço dos membros');
select unalike((select j::text from b where who = 'pastor'), '%Secreto%', 'sem cônjuge');
select unalike((select j::text from b where who = 'pastor'), '%Intima%', 'sem anotações pessoais');
select alike((select j::text from b where who = 'pastor'), '%Casa Fechada%', 'com o endereço dos grupos');
select is((select string_agg(k, ',') from (select json_object_keys(j->'planilhas'->'membros'->0) k from b where who = 'pastor') x),
  'Nome,E-mail,Cargo,Filial,Gênero,Nascimento,Cadastro', 'colunas na ordem certa');

-- parcial
select pg_temp.login(2);
insert into b select 'supervisor', public.church_backup();
select is((select j->>'escopo' from b where who = 'supervisor'), 'parcial', 'supervisor recebe o parcial');
select is((select json_array_length(j->'planilhas'->'eventos') from b where who = 'supervisor'), 1, 'com eventos');
select is((select j->'planilhas'->>'membros' from b where who = 'supervisor'), null, 'sem a lista de membros');
select unalike((select j::text from b where who = 'supervisor'), '%@t.com%', 'sem e-mails');
select unalike((select j::text from b where who = 'supervisor'), '%Casa Fechada%', 'sem endereço do grupo');
select is(public.backup_status()->>'history', null, 'sem histórico para supervisor');

-- registro
select pg_temp.login(1);
select is(jsonb_array_length(public.backup_status()->'history'), 2, 'pastor vê quem baixou');
select pg_temp.login(4);
select is(jsonb_array_length(public.backup_status()->'history'), 0, 'outra igreja não vê');

-- lembrete
reset role;
create function pg_temp.lembretes(n int) returns int language sql as $$
  select count(*)::int from public.notifications where profile_id = pg_temp.u(n) and kind = 'lembrete_backup' $$;
update public.backup_prefs set last_backup_at = now() - interval '8 days';
select pg_temp.login(2);
select public.set_backup_frequency('mensal');
reset role;
select public.generate_backup_reminders();
select public.generate_backup_reminders();
select is(pg_temp.lembretes(1), 1, 'pastor lembrado uma vez após 7 dias');
select is(pg_temp.lembretes(2), 0, 'mensal ainda não venceu');
select is(pg_temp.lembretes(3), 0, 'membro não recebe');
select is(pg_temp.lembretes(4), 0, 'igreja recém-criada não recebe no primeiro dia');
update public.church_subscriptions set trial_ends_at = now() - interval '1 day' where church_id = 'b0000000-0000-0000-0000-000000000001';
select pg_temp.login(1);
select lives_ok($$ select public.church_backup() $$, 'baixa mesmo com a assinatura vencida');

-- aparelho novo
select pg_temp.login(3);
select is(public.register_device('b5555555-0000-0000-0000-000000000001', 'Chrome no Windows'), false, 'primeiro aparelho não avisa');
select is(public.register_device('b5555555-0000-0000-0000-000000000001', 'Chrome no Windows'), false, 'o mesmo não avisa de novo');
select is(public.register_device('b5555555-0000-0000-0000-000000000002', 'Safari no iPhone'), true, 'aparelho novo avisa');
select is((select count(*)::int from public.notifications where kind = 'aparelho_novo' and body like 'Safari no iPhone%'), 1, 'aviso criado');
select is(jsonb_array_length(public.export_my_devices()), 2, 'aparelhos entram na exportação LGPD');
set local role anon;
select throws_ok($$ select public.church_backup() $$, '42501', null, 'sem login não baixa');

select * from finish();
rollback;
