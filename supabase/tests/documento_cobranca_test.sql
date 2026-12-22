-- Documento de cobrança: registrado uma vez, protegido e corrigível só pelo admin.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

create function pg_temp.signup(uid uuid, mail text) returns void language sql as $$
  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values (uid, mail, jsonb_build_object('full_name', mail, 'gender', 'M'), 'authenticated', 'authenticated');
$$;
create function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select ok(public.is_valid_cpf_cnpj('529.982.247-25'), 'CPF válido');
select ok(public.is_valid_cpf_cnpj('11.222.333/0001-81'), 'CNPJ válido');
select ok(not public.is_valid_cpf_cnpj('529.982.247-24'), 'CPF com dígito errado');
select ok(not public.is_valid_cpf_cnpj('11.222.333/0001-80'), 'CNPJ com dígito errado');
select ok(not public.is_valid_cpf_cnpj('111.111.111-11'), 'dígitos repetidos');
select ok(not public.is_valid_cpf_cnpj(null), 'vazio');

select pg_temp.signup('c1111111-0000-0000-0000-000000000001', 'pastor.doc@t.com');
select pg_temp.signup('c1111111-0000-0000-0000-000000000002', 'membro.doc@t.com');
select pg_temp.signup('c1111111-0000-0000-0000-000000000003', 'admin.doc@t.com');
insert into public.churches (id, name) values ('c0000000-0000-0000-0000-000000000001', 'Igreja Doc');
select set_config('app.trusted_assignment', 'on', true);
update public.profiles set church_id = 'c0000000-0000-0000-0000-000000000001', role = 'pastor' where id = 'c1111111-0000-0000-0000-000000000001';
update public.profiles set church_id = 'c0000000-0000-0000-0000-000000000001', role = 'membro' where id = 'c1111111-0000-0000-0000-000000000002';
update public.profiles set role = 'desenvolvedor' where id = 'c1111111-0000-0000-0000-000000000003';
select set_config('app.trusted_assignment', 'off', true);

select pg_temp.login('c1111111-0000-0000-0000-000000000002');
select throws_ok($$ select public.my_billing_doc() $$, '42501', null, 'membro não vê o documento');
select throws_ok($$ select public.set_my_billing_doc('52998224725') $$, '42501', null, 'membro não define o documento');

select pg_temp.login('c1111111-0000-0000-0000-000000000001');
select is(public.my_billing_doc()->>'locked', 'false', 'começa sem documento');
select throws_ok($$ select public.set_my_billing_doc('123') $$, 'P0001', null, 'recusa documento inválido');
select lives_ok($$ select public.set_my_billing_doc('529.982.247-25') $$, 'pastor registra uma vez');
select is(public.my_billing_doc(), '{"locked": true, "masked": "***.982.247-**"}'::jsonb, 'CPF volta mascarado');
select throws_ok($$ select public.set_my_billing_doc('11222333000181') $$, 'P0001', null, 'pastor não troca depois');
select throws_ok($$ select doc from public.church_billing $$, '42501', null, 'sem leitura direta da tabela');
select throws_ok($$ select public.admin_set_billing_doc('c0000000-0000-0000-0000-000000000001', '11222333000181') $$, '42501', null, 'pastor não usa a função do admin');

select pg_temp.login('c1111111-0000-0000-0000-000000000003');
select lives_ok($$ select public.admin_set_billing_doc('c0000000-0000-0000-0000-000000000001', '11222333000181') $$, 'admin da plataforma corrige');
select is((select masked from public.admin_billing_docs() where church_id = 'c0000000-0000-0000-0000-000000000001'), '11.222.333/0001-81', 'admin vê o CNPJ');

reset role;
delete from public.church_billing where church_id = 'c0000000-0000-0000-0000-000000000001';
update public.church_subscriptions set asaas_customer_id = 'cus_doc_teste' where church_id = 'c0000000-0000-0000-0000-000000000001';
select pg_temp.login('c1111111-0000-0000-0000-000000000001');
select is(public.my_billing_doc()->>'locked', 'true', 'quem já é cliente no Asaas fica travado');
select throws_ok($$ select public.set_my_billing_doc('11222333000181') $$, 'P0001', null, 'e não consegue registrar outro');

select * from finish();
rollback;
