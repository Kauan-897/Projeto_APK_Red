-- Testes das notificações: gatilhos, privacidade e lembretes diários.
-- Rodar com: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create function pg_temp.signup(uid uuid, mail text, nome text) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', mail,
          jsonb_build_object('full_name', nome), now(), now());
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.count_kind(uid uuid, k text) returns int language sql as $$
  select count(*)::int from public.notifications where profile_id = uid and kind = k;
$$;

-- igreja N com pastor, membro e líder de ministério; igreja X separada
insert into public.churches (id, name) values
  ('70000000-0000-0000-0000-000000000001', 'Igreja Notif'),
  ('70000000-0000-0000-0000-000000000002', 'Igreja Outra');
select pg_temp.signup('70000000-0000-0000-0000-0000000000a1', 'pastor.n@teste.com', 'Pastor N');
select pg_temp.signup('70000000-0000-0000-0000-0000000000a2', 'membro.n@teste.com', 'Membro N');
select pg_temp.signup('70000000-0000-0000-0000-0000000000a3', 'lider.n@teste.com', 'Lider N');
select pg_temp.signup('70000000-0000-0000-0000-0000000000b1', 'fora@teste.com', 'De Fora');
update public.profiles set church_id = '70000000-0000-0000-0000-000000000001', role = 'pastor' where id = '70000000-0000-0000-0000-0000000000a1';
update public.profiles set church_id = '70000000-0000-0000-0000-000000000001' where id in ('70000000-0000-0000-0000-0000000000a2', '70000000-0000-0000-0000-0000000000a3');
update public.profiles set church_id = '70000000-0000-0000-0000-000000000002' where id = '70000000-0000-0000-0000-0000000000b1';
insert into public.ministries (id, church_id, name, leader_id) values
  ('70000000-0000-0000-0000-0000000000d1', '70000000-0000-0000-0000-000000000001', 'Louvor', '70000000-0000-0000-0000-0000000000a3');
insert into public.schedules (id, church_id, title, date, time) values
  ('70000000-0000-0000-0000-0000000000c1', '70000000-0000-0000-0000-000000000001', 'Culto de domingo',
   (now() at time zone 'America/Sao_Paulo')::date + 1, '19:00');

-- ------------------------------------------------------------------ escala atribuída pela liderança
select pg_temp.login('70000000-0000-0000-0000-0000000000a1');
insert into public.schedule_members (schedule_id, profile_id, role_name, status)
values ('70000000-0000-0000-0000-0000000000c1', '70000000-0000-0000-0000-0000000000a2', 'Som', 'pendente');
select is((select count(*)::int from public.notifications where profile_id <> auth.uid()), 0, 'pastor não vê notificações dos outros');
select pg_temp.logout();
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000a2', 'escala_atribuida'), 1, 'membro escalado é avisado');
select pg_temp.login('70000000-0000-0000-0000-0000000000a1');

-- evento novo avisa todos, menos quem criou
insert into public.events (id, church_id, title, date, time) values
  ('70000000-0000-0000-0000-0000000000e1', '70000000-0000-0000-0000-000000000001', 'Vigília',
   (now() at time zone 'America/Sao_Paulo')::date + 1, '22:00');
select pg_temp.logout();
select is((select count(*)::int from public.notifications where kind = 'evento_novo' and church_id = '70000000-0000-0000-0000-000000000001'), 2, 'evento novo avisa os membros da igreja');
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000a1', 'evento_novo'), 0, 'quem criou o evento não é avisado');
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000b1', 'evento_novo'), 0, 'outra igreja não recebe o aviso');

-- ------------------------------------------------------------------ voluntário e recusa
delete from public.schedule_members;
select pg_temp.login('70000000-0000-0000-0000-0000000000a2');
insert into public.schedule_members (schedule_id, profile_id, role_name, status)
values ('70000000-0000-0000-0000-0000000000c1', '70000000-0000-0000-0000-0000000000a2', 'Participante', 'aguardando_lider');
select pg_temp.logout();
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000a1', 'escala_voluntario'), 1, 'liderança é avisada do voluntário');

select pg_temp.login('70000000-0000-0000-0000-0000000000a1');
update public.schedule_members set status = 'pendente' where profile_id = '70000000-0000-0000-0000-0000000000a2';
select pg_temp.logout();
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000a2', 'escala_aprovada'), 1, 'voluntário é avisado da aprovação');

select pg_temp.login('70000000-0000-0000-0000-0000000000a2');
update public.schedule_members set status = 'recusado' where profile_id = auth.uid();
select pg_temp.logout();
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000a1', 'escala_recusada'), 1, 'liderança é avisada da recusa');

-- ------------------------------------------------------------------ ministério
select pg_temp.login('70000000-0000-0000-0000-0000000000a2');
insert into public.profile_ministries (profile_id, ministry_id, status)
values (auth.uid(), '70000000-0000-0000-0000-0000000000d1', 'pendente');
select pg_temp.logout();
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000a3', 'ministerio_pedido'), 1, 'líder do ministério recebe o pedido');
select pg_temp.login('70000000-0000-0000-0000-0000000000a1');
update public.profile_ministries set status = 'ativo' where profile_id = '70000000-0000-0000-0000-0000000000a2';
select pg_temp.logout();
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000a2', 'ministerio_aprovado'), 1, 'membro é avisado da aprovação no ministério');

-- ------------------------------------------------------------------ privacidade e leitura
select pg_temp.login('70000000-0000-0000-0000-0000000000a2');
select ok((select bool_and(profile_id = auth.uid()) from public.notifications), 'cada um vê só as próprias notificações');
select throws_ok($$ insert into public.notifications (profile_id, kind, title) values (auth.uid(), 'x', 'falso') $$,
  '42501', null, 'app não cria notificações direto');
select ok(public.mark_notifications_read() >= 3, 'marca todas como lidas');
select is((select count(*)::int from public.notifications where read_at is null), 0, 'nenhuma não lida depois de marcar');
select pg_temp.logout();

-- ------------------------------------------------------------------ lembretes diários
update public.schedule_members set status = 'confirmado' where profile_id = '70000000-0000-0000-0000-0000000000a2';
select public.generate_daily_reminders();
select public.generate_daily_reminders(); -- rodar duas vezes não duplica
select results_eq(
  $$ select pg_temp.count_kind('70000000-0000-0000-0000-0000000000a2', 'lembrete_evento'),
            pg_temp.count_kind('70000000-0000-0000-0000-0000000000a2', 'lembrete_escala') $$,
  $$ values (1, 1) $$,
  'lembrete de evento e de escala de amanhã, sem duplicar');
update public.church_subscriptions set trial_ends_at = now() + interval '2 days'
 where church_id = '70000000-0000-0000-0000-000000000001';
select public.generate_daily_reminders();
select is(pg_temp.count_kind('70000000-0000-0000-0000-0000000000a1', 'teste_acabando'), 1, 'pastor é avisado do fim do teste');

select * from finish();
rollback;
