-- Pedidos de ajuda: quem abre, quem lê, avisos, resposta, encerramento e limites.
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

-- 1 admin da plataforma · 2 pastor A · 3 membro A · 4 pastor B · 5 admin A · 6 pessoa sem igreja
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('e8888888-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.a() returns uuid language sql immutable as $$ select 'e0000000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.b() returns uuid language sql immutable as $$ select 'e0000000-0000-0000-0000-000000000002'::uuid $$;
create function pg_temp.login(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.req() returns uuid language sql as $$ select nullif(current_setting('t.req', true), '')::uuid $$;

insert into auth.users (id, email, raw_user_meta_data, aud, role)
select pg_temp.u(n), 'aju' || n || '@t.com', jsonb_build_object('full_name', 'Pessoa ' || n, 'gender', 'M'), 'authenticated', 'authenticated' from generate_series(1, 6) n;
insert into public.churches (id, name) values (pg_temp.a(), 'Igreja A'), (pg_temp.b(), 'Igreja B');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set role = 'desenvolvedor' where id = pg_temp.u(1);
update public.profiles set church_id = pg_temp.a(), role = 'pastor' where id = pg_temp.u(2);
update public.profiles set church_id = pg_temp.a() where id = pg_temp.u(3);
update public.profiles set church_id = pg_temp.b(), role = 'pastor' where id = pg_temp.u(4);
update public.profiles set church_id = pg_temp.a(), role = 'admin' where id = pg_temp.u(5);
select set_config('app.trusted_assignment', 'off', true);

-- quem não pode
select pg_temp.login(3);
select throws_ok($$ select public.help_open('duvida', 'Assunto', 'Texto') $$, '42501', null, 'membro não abre pedido');
select throws_ok($$ select public.help_list() $$, '42501', null, 'nem vê os pedidos');
select pg_temp.login(6);
select throws_ok($$ select public.help_open('duvida', 'Assunto', 'Texto') $$, '42501', null, 'pessoa sem igreja não abre');
select throws_ok($$ select public.help_list() $$, '42501', null, 'nem vê');
select throws_ok($$ select * from public.help_requests $$, '42501', null, 'tabela de pedidos fechada');
select throws_ok($$ select * from public.help_messages $$, '42501', null, 'tabela de mensagens fechada');
select throws_ok($$ select public.help_add_message(gen_random_uuid(), true, 'x') $$, '42501', null, 'função interna fechada');

-- abrir
select pg_temp.login(2);
select throws_ok($$ select public.help_open('duvida', 'ab', 'Texto') $$, null, 'O assunto precisa ter de 3 a 80 letras.', 'assunto curto');
select throws_ok($$ select public.help_open('duvida', 'Assunto', E'  \n ') $$, null, 'Escreva uma mensagem de até 2000 letras.', 'mensagem vazia');
select throws_ok($$ select public.help_open('duvida', 'Assunto', repeat('a', 2001)) $$, null, 'Escreva uma mensagem de até 2000 letras.', 'mensagem longa');
select throws_ok($$ select public.help_open('outro', 'Assunto', 'Texto') $$, '23514', null, 'tipo desconhecido');
select is(public.help_list(), '[]'::jsonb, 'erro não deixa pedido pela metade');
select lives_ok($$ select set_config('t.req', public.help_open('problema', ' Escala sumiu ', 'Não acho a escala')::text, true) $$, 'pastor abre');
select is(public.help_list()->0->>'subject', 'Escala sumiu', 'e vê o pedido');
select is(public.support_info()->>'allowed_until', null, 'sem marcar, o suporte não ganha acesso');

-- outros da mesma igreja e de outra
select pg_temp.login(5);
select is(jsonb_array_length(public.help_list()), 1, 'o admin da igreja também vê');
select pg_temp.login(4);
select is(public.help_list(), '[]'::jsonb, 'outra igreja não vê');
select throws_ok($$ select public.help_reply(pg_temp.req(), 'oi') $$, '42501', null, 'nem responde');
select throws_ok($$ select public.help_close(pg_temp.req()) $$, '42501', null, 'nem encerra');
select pg_temp.login(3);
select throws_ok($$ select public.help_reply(pg_temp.req(), 'oi') $$, '42501', null, 'membro da igreja não responde');

-- suporte
select pg_temp.login(1);
select is((select link from public.notifications where kind = 'ajuda_pedido'), '/admin?aba=ajuda&pedido=' || pg_temp.req(), 'suporte é avisado');
select is((select x->>'church_name' from jsonb_array_elements(public.help_list()) x where x->>'id' = pg_temp.req()::text), 'Igreja A', 'e vê de qual igreja é');
select throws_ok($$ select public.help_open('duvida', 'Assunto', 'Texto') $$, '42501', null, 'suporte não abre pedido');
select throws_ok($$ select public.help_reply(gen_random_uuid(), 'oi') $$, null, null, 'pedido que não existe é recusado');
select lives_ok($$ select public.help_reply(pg_temp.req(), 'Pode liberar o acesso?') $$, 'suporte responde');

select pg_temp.login(2);
select is(public.help_list()->0->>'waiting_support', 'false', 'agora espera a igreja');
select is(public.help_list()->0->'messages'->1->>'author', null, 'sem mostrar o nome de quem respondeu');
select is((select link from public.notifications where kind = 'ajuda_resposta'), '/suporte?pedido=' || pg_temp.req(), 'pastor é avisado');
select is(jsonb_array_length(public.export_my_help()), 1, 'a cópia dos dados leva só o que a pessoa escreveu');

-- encerrar e reabrir
select pg_temp.login(1);
select lives_ok($$ select public.help_close(pg_temp.req()) $$, 'suporte marca como resolvido');
select pg_temp.login(2);
select is(public.help_list()->0->>'closed', 'true', 'aparece resolvido');
select lives_ok($$ select public.help_reply(pg_temp.req(), 'Ainda não deu') $$, 'pastor responde');
select is((public.help_list()->0->>'closed') || (public.help_list()->0->>'waiting_support'), 'falsetrue', 'e o pedido reabre esperando o suporte');

-- igreja na lixeira pede ajuda; liberar o suporte junto
reset role;
update public.churches set deleted_at = now() where id = pg_temp.a();
select pg_temp.login(2);
select lives_ok($$ select public.help_open('duvida', 'Foi engano', 'Queria a igreja de volta') $$, 'igreja na lixeira ainda pede ajuda');
reset role;
update public.churches set deleted_at = null where id = pg_temp.a();
select pg_temp.login(5);
select lives_ok($$ select public.help_open('problema', 'Com acesso', 'Pode entrar', true) $$, 'pedido liberando o acesso');
select isnt(public.support_info()->>'allowed_until', null, 'libera o suporte');

-- limite de pedidos abertos
select lives_ok($$ select public.help_open('duvida', 'Mais um ' || n, 'x') from generate_series(1, 7) n $$, 'até 10 abertos');
select throws_ok($$ select public.help_open('duvida', 'Onze', 'x') $$, null, 'Sua igreja já tem 10 pedidos abertos. Continue a conversa em um deles.', 'o 11º é recusado');

-- conta apagada: a conversa fica, sem o nome
reset role;
update public.help_messages set author_id = null where request_id = pg_temp.req() and not from_support;
select pg_temp.login(1);
select is((select x->'messages'->0->>'author' from jsonb_array_elements(public.help_list()) x where x->>'id' = pg_temp.req()::text), null, 'mensagem de conta apagada continua legível');

select * from finish();
rollback;
