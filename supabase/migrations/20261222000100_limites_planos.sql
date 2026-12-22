-- Novos limites de membros por plano (preços iguais): 50, 150, 400 e ilimitado.
update public.plans set member_limit = 50  where id = 'essencial';
update public.plans set member_limit = 150 where id = 'crescimento';
update public.plans set member_limit = 400 where id = 'expansao';
