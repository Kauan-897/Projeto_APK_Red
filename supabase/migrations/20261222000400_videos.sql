-- =====================================================================
-- Tela de Vídeos
-- ---------------------------------------------------------------------
-- A tabela e as permissões já existem (igreja vê, liderança gerencia).
-- Aqui: descrição, validação do link e aviso para a igreja.
-- =====================================================================

alter table public.videos add column if not exists description text;

delete from public.videos where church_id is null; -- vídeo sem igreja não aparece para ninguém
alter table public.videos alter column church_id set not null;

-- O link vira endereço clicável no app: só https (nunca javascript:, data: etc.).
-- "not valid" preserva linhas antigas; toda gravação nova é conferida.
alter table public.videos
  add constraint videos_url_https check (url ~* '^https://[^[:space:]"<>]+$' and length(url) <= 500) not valid,
  add constraint videos_title_size check (length(btrim(title)) between 1 and 120) not valid,
  add constraint videos_description_size check (length(description) <= 1000) not valid,
  add constraint videos_platform_known check (platform in ('youtube', 'vimeo', 'link')) not valid;

create index if not exists videos_church_created on public.videos (church_id, created_at desc);

create or replace function public.notify_new_video()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (profile_id, church_id, kind, title, body, link, ref_id)
  select p.id, new.church_id, 'video_novo', 'Novo vídeo: ' || new.title,
         left(new.description, 140), '/videos?assistir=' || new.id, new.id
    from public.profiles p
   where p.church_id = new.church_id and p.id is distinct from auth.uid();
  return new;
end;
$$;
revoke all on function public.notify_new_video() from public, anon, authenticated;

drop trigger if exists notify_new_video on public.videos;
create trigger notify_new_video
  after insert on public.videos
  for each row execute procedure public.notify_new_video();
