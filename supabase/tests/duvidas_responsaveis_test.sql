-- Dúvidas para os responsáveis: idade, quem lê, resposta, denúncia, saída da igreja.
begin;
create extension if not exists pgtap with schema extensions;
select plan(78);

-- 1 admin da plataforma · 2 pastor A · 3 membro adulto · 4 menor · 5 sem data · 6 líder A · 7 organizador (membro) · 8 pastor B · 9 outro membro
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('e9999999-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('e1000000-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.e(n int) returns uuid language sql immutable as $$ select ('e2000000-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.login(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.q() returns uuid language sql as $$ select nullif(current_setting('t.q', true), '')::uuid $$;
create function pg_temp.msg(i int) returns bigint language sql as $$ select (public.question_list()->0->'messages'->i->>'id')::bigint $$;

insert into auth.users (id, email, raw_user_meta_data, aud, role)
select pg_temp.u(n), 'duv' || n || '@t.com', jsonb_build_object('full_name', 'Pessoa ' || n, 'gender', 'M'), 'authenticated', 'authenticated' from generate_series(1, 9) n;
insert into public.churches (id, name) values (pg_temp.c(1), 'Igreja A'), (pg_temp.c(2), 'Igreja B');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set church_id = pg_temp.c(1), birth_date = '1990-01-01' where id in (pg_temp.u(2), pg_temp.u(3), pg_temp.u(6), pg_temp.u(7), pg_temp.u(9));
update public.profiles set role = 'desenvolvedor' where id = pg_temp.u(1);
update public.profiles set role = 'pastor' where id = pg_temp.u(2);
update public.profiles set role = 'lider_homem' where id = pg_temp.u(6);
update public.profiles set church_id = pg_temp.c(1), birth_date = (now() at time zone 'America/Sao_Paulo')::date - interval '18 years' + interval '1 day' where id = pg_temp.u(4);
update public.profiles set church_id = pg_temp.c(1) where id = pg_temp.u(5);
update public.profiles set church_id = pg_temp.c(2), role = 'pastor', birth_date = '1980-01-01' where id = pg_temp.u(8);
select set_config('app.trusted_assignment', 'off', true);
insert into public.events (id, church_id, title, date, time) values
  (pg_temp.e(1), pg_temp.c(1), 'Retiro', current_date + 5, '19:00'), (pg_temp.e(2), pg_temp.c(2), 'Culto B', current_date + 5, '19:00');

select is(public.adult_status(((now() at time zone 'America/Sao_Paulo')::date - interval '18 years')::date), 'sim', 'faz 18 hoje: já pode');

-- organizadores
select pg_temp.login(3);
select throws_ok($$ select public.set_event_organizers(pg_temp.e(1), array[pg_temp.u(3)]) $$, '42501', null, 'membro não escolhe organizador');
select is((select count(*)::int from public.organizer_candidates()), 0, 'nem vê os candidatos');
select pg_temp.login(8);
select throws_ok($$ select public.set_event_organizers(pg_temp.e(1), '{}') $$, '42501', null, 'pastor de outra igreja também não');
select pg_temp.login(6);
select throws_ok($$ select public.set_event_organizers(pg_temp.e(1), array[pg_temp.u(4)]) $$, null, 'O organizador precisa ser da igreja e ter 18 anos ou mais.', 'menor não organiza');
select throws_ok($$ select public.set_event_organizers(pg_temp.e(1), array[pg_temp.u(5)]) $$, null, 'O organizador precisa ser da igreja e ter 18 anos ou mais.', 'membro sem data também não');
select throws_ok($$ select public.set_event_organizers(pg_temp.e(1), array[pg_temp.u(8)]) $$, null, 'O organizador precisa ser da igreja e ter 18 anos ou mais.', 'nem pessoa de outra igreja');
select lives_ok($$ select public.set_event_organizers(pg_temp.e(1), array[pg_temp.u(7)]) $$, 'líder escolhe');
select lives_ok($$ select public.set_event_organizers(pg_temp.e(1), array[pg_temp.u(7)]) $$, 'salvar de novo não falha');
select pg_temp.login(7);
select is((select count(*)::int from public.notifications where kind = 'evento_organizador'), 1, 'organizador avisado uma vez');
select is(public.event_organizers_list(pg_temp.e(1))->0->>'name', 'Pessoa 7', 'todos veem quem organiza');
select pg_temp.login(8);
select is(public.event_organizers_list(pg_temp.e(1)), '[]'::jsonb, 'outra igreja não vê');

-- quem pode perguntar
select pg_temp.login(4);
select is(public.question_info()->>'adult', 'nao', 'menor é reconhecido');
select throws_ok($$ select public.question_open('igreja', null, 'Oi') $$, '42501', null, 'menor não envia');
select pg_temp.login(5);
select is(public.question_info()->>'adult', 'sem_data', 'sem data é reconhecido');
select throws_ok($$ select public.question_open('igreja', null, 'Oi') $$, '42501', null, 'sem data não envia');
select pg_temp.login(8);
select throws_ok($$ select public.question_open('igreja', null, 'Oi') $$, null, 'A igreja precisa de pelo menos dois responsáveis para receber dúvidas.', 'um responsável só não basta');
select pg_temp.login(3);
select throws_ok($$ select public.question_open('evento', pg_temp.e(2), 'Oi') $$, '42501', null, 'evento de outra igreja');
select throws_ok($$ select public.question_info(pg_temp.e(2)) $$, '42501', null, 'nem consulta');
select throws_ok($$ select public.question_open('xx', null, 'Oi') $$, null, 'Escolha o assunto.', 'assunto inválido');
select throws_ok($$ select public.question_open('igreja', null, E' \n') $$, null, 'Escreva uma mensagem de até 1000 letras.', 'vazia');
select throws_ok($$ select * from public.church_questions $$, '42501', null, 'tabela fechada');
select throws_ok($$ select * from public.church_question_reports $$, '42501', null, 'denúncias fechadas');
select throws_ok($$ select public.question_add_message(gen_random_uuid(), true, 'x') $$, '42501', null, 'função interna fechada');
select throws_ok($$ select public.question_people(pg_temp.c(1), 'igreja', null, null) $$, '42501', null, 'lista interna fechada');

-- dúvida de evento
select is(jsonb_array_length(public.question_info(pg_temp.e(1))->'people'), 2, 'mostra pastor e organizador');
select lives_ok($$ select set_config('t.q', public.question_open('evento', pg_temp.e(1), 'Posso levar barraca?')::text, true) $$, 'adulto pergunta');
select is(public.question_list()->0->>'title', 'Retiro', 'e vê a dúvida');
select pg_temp.login(9);
select is(public.question_list(), '[]'::jsonb, 'outro membro não vê');
select throws_ok($$ select public.question_reply(pg_temp.q(), 'oi') $$, '42501', null, 'nem responde');
select pg_temp.login(6);
select is(public.question_list(), '[]'::jsonb, 'líder que não organiza não vê');
select pg_temp.login(8);
select is(public.question_list(), '[]'::jsonb, 'outra igreja não vê');
select pg_temp.login(2);
select is(public.question_list()->0->>'side', 'responsavel', 'pastor vê');
select is((select link from public.notifications where kind = 'duvida_nova'), '/duvidas?duvida=' || pg_temp.q(), 'e é avisado');

-- suporte dentro da igreja não lê
select public.allow_support(true);
select pg_temp.login(1);
select public.admin_start_support(pg_temp.c(1));
select is(public.my_church_id(), pg_temp.c(1), 'admin da plataforma está em suporte');
select is(public.question_list(), '[]'::jsonb, 'e não lê as dúvidas');
select throws_ok($$ select public.question_reply(pg_temp.q(), 'oi') $$, '42501', null, 'nem responde');

-- resposta e encerramento
select pg_temp.login(7);
select lives_ok($$ select public.question_reply(pg_temp.q(), 'Pode sim') $$, 'organizador responde');
select pg_temp.login(3);
select is((select count(*)::int from public.notifications where kind = 'duvida_resposta'), 1, 'membro avisado');
select is(public.question_list()->0->'messages'->1->>'author', 'Pessoa 7', 'e vê quem respondeu');
select is(jsonb_array_length(public.export_my_questions()), 1, 'cópia leva só o que a pessoa escreveu');
select lives_ok($$ select public.question_close(pg_temp.q()) $$, 'membro encerra');
select pg_temp.login(7);
select throws_ok($$ select public.question_reply(pg_temp.q(), 'Mais uma coisa') $$, null, 'Dúvida encerrada. Só quem perguntou pode reabrir.', 'responsável não puxa conversa');
select pg_temp.login(3);
select lives_ok($$ select public.question_reply(pg_temp.q(), 'E colchão?') $$, 'membro reabre');

-- denúncia
select set_config('t.m', pg_temp.msg(1)::text, true);
select throws_ok($$ select public.question_report(pg_temp.msg(0), null) $$, null, 'Esta mensagem é sua.', 'não denuncia a própria');
select lives_ok($$ select public.question_report(pg_temp.msg(1), 'Grosseiro') $$, 'membro denuncia');
select lives_ok($$ select public.question_report(pg_temp.msg(1), 'Grosseiro') $$, 'repetir não falha');
select is(public.question_list()->0->'messages'->1->>'reported', 'true', 'fica marcada para quem denunciou');
select throws_ok($$ select public.question_review(current_setting('t.m')::bigint) $$, '42501', null, 'membro não analisa');
select pg_temp.login(7);
select is(public.question_list()->0->'messages'->1->>'reports', null, 'quem escreveu não fica sabendo');
select is((select count(*)::int from public.notifications where kind = 'duvida_denuncia'), 0, 'nem é avisado');
select pg_temp.login(9);
select throws_ok($$ select public.question_report(current_setting('t.m')::bigint, null) $$, '42501', null, 'quem não lê não denuncia');
select pg_temp.login(2);
select is((select count(*)::int from public.notifications where kind = 'duvida_denuncia'), 1, 'pastor avisado uma vez');
select is(public.question_list()->0->'messages'->1->'reports'->0->>'reason', 'Grosseiro', 'e vê o motivo');
select lives_ok($$ select public.question_review(current_setting('t.m')::bigint) $$, 'marca como analisada');
select is(public.question_list()->0->'messages'->1->'reports'->0->>'reviewed', 'true', 'fica analisada');
-- mensagem do único pastor: a liderança analisa
select lives_ok($$ select public.question_reply(pg_temp.q(), 'Leve sim') $$, 'pastor responde');
select pg_temp.login(3);
select lives_ok($$ select public.question_report(pg_temp.msg(3), null) $$, 'membro denuncia o pastor');
select pg_temp.login(2);
select is(public.question_list()->0->'messages'->3->>'reports', null, 'o pastor não vê a denúncia contra ele');
select throws_ok($$ select public.question_review(pg_temp.msg(3)) $$, '42501', null, 'nem a encerra');
select pg_temp.login(6);
select is(public.question_list()->0->>'side', 'analise', 'o líder passa a ver para analisar');
select throws_ok($$ select public.question_reply(pg_temp.q(), 'oi') $$, '42501', null, 'mas não entra na conversa');

-- sem outra liderança, a denúncia vai para o organizador que já lê
reset role;
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set role = 'membro' where id = pg_temp.u(6);
select set_config('app.trusted_assignment', 'off', true);
select pg_temp.login(7);
select isnt(public.question_list()->0->'messages'->3->>'reports', null, 'organizador analisa quando não há mais ninguém');
select pg_temp.login(3);
select is(public.question_list()->0->'messages'->3->>'reports', null, 'quem perguntou nunca analisa');
select pg_temp.login(6);
select is(public.question_list(), '[]'::jsonb, 'ex-líder deixa de ver');
reset role;
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set role = 'lider_homem' where id = pg_temp.u(6);
select set_config('app.trusted_assignment', 'off', true);

-- geral, limite e igreja sem acesso
select pg_temp.login(9);
select lives_ok($$ select public.question_open('grupos', null, 'Dúvida ' || n) from generate_series(1, 5) n $$, 'até 5 abertas');
select throws_ok($$ select public.question_open('grupos', null, 'x') $$, null, 'Você já tem 5 dúvidas abertas. Continue em uma delas.', 'a 6ª é recusada');
select pg_temp.login(6);
select is((select count(*)::int from jsonb_array_elements(public.question_list()) x where x->>'side' = 'responsavel'), 5, 'dúvida geral chega a toda a liderança');
select pg_temp.login(7);
select is(jsonb_array_length(public.question_list()), 1, 'mas não ao organizador do evento');
reset role;
update public.churches set is_active = false where id = pg_temp.c(1);
select pg_temp.login(3);
select throws_like($$ select public.question_reply(pg_temp.q(), 'x') $$, 'ASSINATURA_INATIVA%', 'igreja pausada não envia');
select is(jsonb_array_length(public.question_list()), 1, 'mas lê');
reset role;
update public.churches set is_active = true where id = pg_temp.c(1);

-- evento apagado: a conversa continua
delete from public.events where id = pg_temp.e(1);
select pg_temp.login(3);
select is(public.question_list()->0->>'title', 'Retiro', 'evento apagado não some com a dúvida');

-- sair da igreja
select pg_temp.login(9);
select lives_ok($$ select public.leave_church() $$, 'membro sai');
reset role;
select is((select count(*)::int from public.church_questions where topic = 'grupos'), 0, 'as dúvidas dele somem');
select is((select count(*)::int from public.notifications where kind = 'duvida_nova' and title = 'Dúvida: Pequenos Grupos'), 0, 'e os avisos delas');
select pg_temp.login(3);
select lives_ok($$ select public.delete_my_account() $$, 'conta excluída');
reset role;
select is((select asker_id from public.church_questions where id = pg_temp.q()), null, 'dúvida denunciada fica, sem o nome');

select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select public.question_list() $$, '42501', null, 'sem login não lista');
reset role;
select * from finish();
rollback;
