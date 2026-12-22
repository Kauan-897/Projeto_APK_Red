-- Vídeos: quem vê, quem gerencia, links aceitos e avisos.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

insert into auth.users (id, email, raw_user_meta_data, aud, role)
select ('e1111111-0000-0000-0000-00000000000' || n)::uuid, 'video' || n || '@t.com',
       jsonb_build_object('full_name', 'Pessoa ' || n, 'gender', 'M'), 'authenticated', 'authenticated'
  from generate_series(1, 4) n;
insert into public.churches (id, name) values
  ('e0000000-0000-0000-0000-000000000001', 'Igreja Vídeo'), ('e0000000-0000-0000-0000-000000000002', 'Outra Igreja');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set church_id = 'e0000000-0000-0000-0000-000000000001', role = 'pastor' where id = 'e1111111-0000-0000-0000-000000000001';
update public.profiles set church_id = 'e0000000-0000-0000-0000-000000000001', role = 'membro' where id = 'e1111111-0000-0000-0000-000000000002';
update public.profiles set church_id = 'e0000000-0000-0000-0000-000000000002', role = 'pastor' where id = 'e1111111-0000-0000-0000-000000000003';
update public.profiles set church_id = 'e0000000-0000-0000-0000-000000000001', role = 'lider_mulher' where id = 'e1111111-0000-0000-0000-000000000004';
select set_config('app.trusted_assignment', 'off', true);

select pg_temp.login('e1111111-0000-0000-0000-000000000001');
select lives_ok($$ insert into public.videos (id, church_id, title, url) values
  ('e2222222-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Culto de domingo', 'https://www.youtube.com/watch?v=M7lc1UVf-VE') $$, 'pastor publica');
select throws_ok($$ insert into public.videos (church_id, title, url) values ('e0000000-0000-0000-0000-000000000001', 'x', 'javascript:alert(1)') $$, '23514', null, 'recusa javascript:');
select throws_ok($$ insert into public.videos (church_id, title, url) values ('e0000000-0000-0000-0000-000000000001', 'x', 'http://site.com/v') $$, '23514', null, 'recusa http');
select throws_ok($$ insert into public.videos (church_id, title, url) values ('e0000000-0000-0000-0000-000000000001', '  ', 'https://site.com/v') $$, '23514', null, 'recusa título vazio');
select throws_ok($$ insert into public.videos (church_id, title, url) values ('e0000000-0000-0000-0000-000000000002', 'x', 'https://site.com/v') $$, '42501', null, 'pastor não publica em outra igreja');

select pg_temp.login('e1111111-0000-0000-0000-000000000004');
select lives_ok($$ insert into public.videos (church_id, title, url, platform) values ('e0000000-0000-0000-0000-000000000001', 'Estudo', 'https://vimeo.com/76979871', 'vimeo') $$, 'líder publica');

select pg_temp.login('e1111111-0000-0000-0000-000000000002');
select is((select count(*)::int from public.videos), 2, 'membro vê os vídeos da igreja');
select throws_ok($$ insert into public.videos (church_id, title, url) values ('e0000000-0000-0000-0000-000000000001', 'x', 'https://site.com/v') $$, '42501', null, 'membro não publica');
delete from public.videos;
select is((select count(*)::int from public.videos), 2, 'membro não apaga');
select is((select count(*)::int from public.notifications where kind = 'video_novo'), 2, 'membro é avisado');
select is((select link from public.notifications where ref_id = 'e2222222-0000-0000-0000-000000000001'),
  '/videos?assistir=e2222222-0000-0000-0000-000000000001', 'aviso abre o vídeo');

select pg_temp.login('e1111111-0000-0000-0000-000000000003');
select is((select count(*)::int from public.videos), 0, 'outra igreja não vê');
select is((select count(*)::int from public.notifications where kind = 'video_novo'), 0, 'outra igreja não é avisada');

select pg_temp.login('e1111111-0000-0000-0000-000000000001');
select is((select count(*)::int from public.notifications where kind = 'video_novo'), 1, 'quem publica não recebe o próprio aviso');

reset role;
update public.church_subscriptions set trial_ends_at = now() - interval '1 day' where church_id = 'e0000000-0000-0000-0000-000000000001';
select pg_temp.login('e1111111-0000-0000-0000-000000000001');
select throws_like($$ insert into public.videos (church_id, title, url) values ('e0000000-0000-0000-0000-000000000001', 'x', 'https://site.com/v') $$, 'ASSINATURA_INATIVA%', 'assinatura vencida não publica');

select * from finish();
rollback;
