-- Pequenos Grupos: permissões, endereço protegido, presença, LGPD e avisos.
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

-- 1 pastor · 2 líder do grupo (cargo membro) · 3 participante · 4 membro de fora · 5 pastor de outra igreja · 6 líder de homens sem grupo
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f1111111-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.login(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.g(gname text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.church_groups()) x where x->>'name' = gname $$;

insert into auth.users (id, email, raw_user_meta_data, aud, role)
select pg_temp.u(n), 'grupo' || n || '@t.com', jsonb_build_object('full_name', 'Pessoa ' || n, 'gender', 'M'), 'authenticated', 'authenticated' from generate_series(1, 6) n;
insert into public.churches (id, name) values
  ('f0000000-0000-0000-0000-000000000001', 'Igreja Grupos'), ('f0000000-0000-0000-0000-000000000002', 'Outra Igreja');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set church_id = 'f0000000-0000-0000-0000-000000000001', role = 'pastor' where id = pg_temp.u(1);
update public.profiles set church_id = 'f0000000-0000-0000-0000-000000000001', role = 'membro' where id in (pg_temp.u(2), pg_temp.u(3), pg_temp.u(4));
update public.profiles set church_id = 'f0000000-0000-0000-0000-000000000002', role = 'pastor' where id = pg_temp.u(5);
update public.profiles set church_id = 'f0000000-0000-0000-0000-000000000001', role = 'lider_homem' where id = pg_temp.u(6);
select set_config('app.trusted_assignment', 'off', true);

create temp table ids (gid uuid);
grant all on ids to authenticated;

select pg_temp.login(1);
select lives_ok($$ insert into ids select public.save_group(null, 'Grupo Centro', 'Estudo', 3, '19:30', 'Centro', 'Rua Secreta, 10', array[pg_temp.u(2)]) $$, 'pastor cria com líder');
select throws_ok($$ select public.save_group(null, 'X2', null, null, null, null, null, array[pg_temp.u(5)]) $$, 'P0001', null, 'líder de outra igreja é recusado');
select throws_ok($$ select public.save_group(null, ' ', null, null, null, null, null, '{}') $$, 'P0001', null, 'nome vazio é recusado');
select throws_ok($$ select * from public.small_groups $$, '42501', null, 'sem leitura direta dos grupos');
select throws_ok($$ select * from public.small_group_members $$, '42501', null, 'sem leitura direta dos participantes');
select throws_ok($$ select * from public.small_group_attendance $$, '42501', null, 'sem leitura direta da presença');

select pg_temp.login(4);
select is(pg_temp.g('Grupo Centro')->>'neighborhood', 'Centro', 'membro vê o bairro');
select is(pg_temp.g('Grupo Centro')->>'address', null, 'membro de fora não vê o endereço');
select is(pg_temp.g('Grupo Centro')->>'attendance', null, 'nem a frequência');
select throws_ok($$ select * from public.group_people((select gid from ids)) $$, '42501', null, 'nem os participantes');
select throws_ok($$ select public.group_meetings((select gid from ids)) $$, '42501', null, 'nem a presença');
select throws_ok($$ select public.save_group(null, 'Meu grupo', null, null, null, null, null, '{}') $$, '42501', null, 'membro não cria');
select throws_ok($$ select public.delete_group((select gid from ids)) $$, '42501', null, 'membro não remove');
select throws_ok($$ select public.add_group_member((select gid from ids), pg_temp.u(4)) $$, '42501', null, 'membro não se aprova');

select pg_temp.login(6);
select is(pg_temp.g('Grupo Centro')->>'address', null, 'líder de homens fora do grupo não vê o endereço');

select pg_temp.login(5);
select is(public.church_groups(), '[]'::jsonb, 'outra igreja não vê o grupo');
select throws_ok($$ select public.join_group((select gid from ids)) $$, '42501', null, 'nem pede para entrar');
select throws_ok($$ select public.delete_group((select gid from ids)) $$, '42501', null, 'nem remove');

select pg_temp.login(3);
select lives_ok($$ select public.join_group((select gid from ids)) $$, 'membro pede para participar');
select public.leave_group((select gid from ids));
select public.join_group((select gid from ids));
select is(pg_temp.g('Grupo Centro')->>'my_status', 'pendente', 'pedido fica pendente');
select is(pg_temp.g('Grupo Centro')->>'address', null, 'pendente ainda não vê o endereço');

select pg_temp.login(2);
select is((select count(*)::int from public.notifications where kind = 'grupo_pedido'), 1, 'líder é avisado uma vez só');
select is((pg_temp.g('Grupo Centro')->>'pending')::int, 1, 'líder vê o pedido');
select lives_ok($$ select public.add_group_member((select gid from ids), pg_temp.u(3)) $$, 'líder aprova');
select throws_ok($$ select public.add_group_member((select gid from ids), pg_temp.u(5)) $$, 'P0001', null, 'não adiciona gente de outra igreja');
select lives_ok($$ select public.save_group((select gid from ids), 'Grupo Centro', null, 4, '20:00', 'Centro', 'Rua Nova, 5', '{}') $$, 'líder edita o grupo dele');
select is(jsonb_array_length(pg_temp.g('Grupo Centro')->'leaders'), 1, 'líder não muda a liderança');
select throws_ok($$ select public.delete_group((select gid from ids)) $$, '42501', null, 'líder não remove o grupo');
select throws_ok($$ select public.save_group_meeting((select gid from ids), current_date + 5, 0, '{}') $$, 'P0001', null, 'não registra encontro futuro');
select lives_ok($$ select public.save_group_meeting((select gid from ids), current_date - 7, 2, array[pg_temp.u(2), pg_temp.u(3), pg_temp.u(4)]) $$, 'líder registra presença');
select is(jsonb_array_length(public.group_meetings((select gid from ids))->0->'people'), 2, 'só participantes entram na presença');
select public.add_group_member((select gid from ids), pg_temp.u(4));
select public.save_group_meeting((select gid from ids), current_date - 7, 1, array[pg_temp.u(2)]);
select is(jsonb_array_length(public.group_meetings((select gid from ids))->0->'people'), 2, 'corrigir não conta falta de quem entrou depois');
select is((pg_temp.g('Grupo Centro')->>'attendance')::int, 50, 'frequência calculada');

select pg_temp.login(3);
select is(pg_temp.g('Grupo Centro')->>'address', 'Rua Nova, 5', 'participante vê o endereço');
select is((select count(*)::int from public.group_people((select gid from ids))), 3, 'participante vê o grupo');
select throws_ok($$ select public.group_meetings((select gid from ids)) $$, '42501', null, 'participante não vê a presença dos outros');
select is(jsonb_array_length(public.export_my_groups()->'presencas'), 1, 'exporta a própria presença');

select pg_temp.login(4);
select throws_ok($$ select public.remove_group_member((select gid from ids), pg_temp.u(2)) $$, '42501', null, 'participante não retira ninguém');

reset role;
update public.small_groups set weekday = extract(dow from (now() at time zone 'America/Sao_Paulo')::date + 1);
select set_config('request.jwt.claims', '', true);
select is((select public.generate_group_reminders()), 3, 'lembrete para os 3 participantes');
select is((select public.generate_group_reminders()), 0, 'não repete no mesmo dia');

update public.church_subscriptions set trial_ends_at = now() - interval '1 day' where church_id = 'f0000000-0000-0000-0000-000000000001';
select pg_temp.login(2);
select throws_like($$ select public.save_group_meeting((select gid from ids), current_date, 0, '{}') $$, 'ASSINATURA_INATIVA%', 'assinatura vencida não grava');
select pg_temp.login(4);
select lives_ok($$ select public.leave_group((select gid from ids)) $$, 'mas sair do grupo continua valendo');

select pg_temp.login(3);
select public.leave_church();
reset role;
select is((select count(*)::int from public.small_group_members where profile_id = pg_temp.u(3))
        + (select count(*)::int from public.small_group_attendance where profile_id = pg_temp.u(3)), 0, 'sair da igreja apaga participação e presença');

update public.church_subscriptions set trial_ends_at = now() + interval '9 days' where church_id = 'f0000000-0000-0000-0000-000000000001';
select pg_temp.login(1);
select lives_ok($$ select public.delete_group((select gid from ids)) $$, 'pastor remove o grupo');
set local role anon;
select throws_ok($$ select public.church_groups() $$, '42501', null, 'sem login não lê');

select * from finish();
rollback;
