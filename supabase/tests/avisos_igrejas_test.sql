-- Avisos da plataforma: quem envia, quem recebe, destaque, contagem e cancelamento.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- 1 admin da plataforma · 2 pastor A · 3 membro A · 4 pastor B (teste) · 5 pastor C (lixeira) · 6 sem igreja
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f7777777-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('f0000000-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.login(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.got(n int, t text) returns bigint language sql as $$
  select count(*) from public.notifications where profile_id = pg_temp.u(n) and kind = 'aviso_plataforma' and title = t $$;

insert into auth.users (id, email, raw_user_meta_data, aud, role)
select pg_temp.u(n), 'avi' || n || '@t.com', jsonb_build_object('full_name', 'Pessoa ' || n, 'gender', 'M'), 'authenticated', 'authenticated' from generate_series(1, 6) n;
insert into public.churches (id, name) values (pg_temp.c(1), 'Igreja A'), (pg_temp.c(2), 'Igreja B'), (pg_temp.c(3), 'Igreja C');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set role = 'desenvolvedor', church_id = pg_temp.c(1) where id = pg_temp.u(1);
update public.profiles set church_id = pg_temp.c(1), role = 'pastor' where id = pg_temp.u(2);
update public.profiles set church_id = pg_temp.c(1) where id = pg_temp.u(3);
update public.profiles set church_id = pg_temp.c(2), role = 'pastor' where id = pg_temp.u(4);
update public.profiles set church_id = pg_temp.c(3), role = 'pastor' where id = pg_temp.u(5);
select set_config('app.trusted_assignment', 'off', true);
update public.churches set is_test = true where id = pg_temp.c(2);
update public.churches set is_active = false where id = pg_temp.c(1);
update public.churches set deleted_at = now() where id = pg_temp.c(3);

-- quem não pode
select pg_temp.login(2);
select throws_ok($$ select public.announce_send('novidade', 'Título', 'Texto', 'todos', false, 0) $$, '42501', null, 'pastor não envia');
select throws_ok($$ select public.announce_list() $$, '42501', null, 'pastor não vê os enviados');
select throws_ok($$ select public.announce_cancel(gen_random_uuid()) $$, '42501', null, 'pastor não cancela');
select throws_ok($$ select * from public.announcements $$, '42501', null, 'tabela fechada');
select throws_ok($$ select * from public.announce_targets('todos', false) $$, '42501', null, 'lista de quem recebe fechada');

-- validação
select pg_temp.login(1);
select throws_ok($$ select public.announce_send('novidade', 'Oi', 'Texto', 'todos', false, 0) $$, 'P0001', null, 'título curto');
select throws_ok($$ select public.announce_send('novidade', 'Título', '  ', 'todos', false, 0) $$, 'P0001', null, 'texto vazio');
select throws_ok($$ select public.announce_send('novidade', 'Título', 'Texto', 'todos', false, 31) $$, 'P0001', null, 'destaque longo demais');
select throws_ok($$ select public.announce_send('novidade', 'Título', 'Texto', 'todos', false, null) $$, 'P0001', null, 'destaque vazio');
select throws_ok($$ select public.announce_send('novidade', 'Título', 'Texto', 'outros', false, 0) $$, '23514', null, 'público inválido');
select throws_ok($$ select public.announce_send('outro', 'Título', 'Texto', 'todos', false, 0) $$, '23514', null, 'tipo inválido');

-- só teste
select lives_ok($$ select public.announce_send('novidade', 'Só teste', 'Texto', 'lideranca', true, 3) $$, 'envia para as igrejas de teste');
reset role;
select is(pg_temp.got(4, 'Só teste'), 1::bigint, 'pastor da igreja de teste recebe');
select is(pg_temp.got(2, 'Só teste'), 0::bigint, 'pastor de outra igreja não recebe');

-- liderança
select pg_temp.login(1);
select lives_ok($$ select public.announce_send('manutencao', 'Liderança', 'Texto', 'lideranca', false, 3) $$, 'envia para a liderança');
select throws_ok($$ select public.announce_send('manutencao', 'Liderança', 'Texto', 'lideranca', false, 3) $$, 'P0001', 'Este aviso acabou de ser enviado.', 'não repete o mesmo aviso');
reset role;
select is(pg_temp.got(2, 'Liderança'), 1::bigint, 'pastor de igreja pausada recebe');
select is(pg_temp.got(3, 'Liderança'), 0::bigint, 'membro não recebe');
select is(pg_temp.got(5, 'Liderança'), 0::bigint, 'igreja na lixeira não recebe');

-- todos, sem destaque
select pg_temp.login(1);
select lives_ok($$ select public.announce_send('importante', 'Para todos', 'Texto', 'todos', false, 0) $$, 'envia para todos');
reset role;
select is(pg_temp.got(3, 'Para todos'), 1::bigint, 'membro recebe');
select is(pg_temp.got(1, 'Para todos') + pg_temp.got(6, 'Para todos'), 0::bigint, 'nem o admin nem pessoa sem igreja recebem');

-- destaque
select pg_temp.login(2);
select results_eq($$ select title from public.announce_active() $$, $$ values ('Liderança') $$, 'destaque mostra só o que foi marcado');
select public.mark_notifications_read((select array_agg(notification_id) from public.announce_active()));
select is_empty($$ select * from public.announce_active() $$, 'lido sai do destaque');
reset role;
update public.announcements set highlight_until = now() - interval '1 minute' where title = 'Só teste';
select pg_temp.login(4);
select results_eq($$ select title from public.announce_active() $$, $$ values ('Liderança') $$, 'destaque vencido some');

-- contagem e cancelamento
select pg_temp.login(1);
select ok((select (i ->> 'recipients')::int - (i ->> 'seen')::int = (i ->> 'recipients')::int - 1
  from jsonb_array_elements(public.announce_list() -> 'items') i where i ->> 'title' = 'Liderança'), 'conta uma pessoa que já viu');
select ok((public.announce_list() -> 'reach' -> 'todos' ->> 'people')::int > (public.announce_list() -> 'reach' -> 'lideranca' ->> 'people')::int, 'mostra quantos receberiam');
select public.announce_cancel((select (i ->> 'id')::uuid from jsonb_array_elements(public.announce_list() -> 'items') i where i ->> 'title' = 'Liderança'));
reset role;
select is(pg_temp.got(2, 'Liderança') + pg_temp.got(4, 'Liderança'), 0::bigint, 'cancelar apaga as notificações');
select is(pg_temp.got(3, 'Para todos'), 1::bigint, 'os outros avisos continuam');

select * from finish();
rollback;
