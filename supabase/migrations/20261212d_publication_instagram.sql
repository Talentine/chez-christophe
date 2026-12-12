-- Publication automatique des réels sur Instagram depuis le Studio (API officielle Meta).
-- 1. Stockage des vidéos (lecture publique : Meta va chercher le fichier lui-même).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social-videos', 'social-videos', true, 524288000, array['video/mp4', 'video/quicktime'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists social_videos_admin_insert on storage.objects;
drop policy if exists social_videos_admin_update on storage.objects;
drop policy if exists social_videos_admin_delete on storage.objects;
drop policy if exists social_videos_lecture on storage.objects;
create policy social_videos_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'social-videos' and public.social_crm_est_admin());
create policy social_videos_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'social-videos' and public.social_crm_est_admin());
create policy social_videos_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'social-videos' and public.social_crm_est_admin());
create policy social_videos_lecture on storage.objects for select
  using (bucket_id = 'social-videos');

-- 2. Suivi de la publication : { etat: conteneur | publication | publie | erreur, conteneur, erreur, le }
alter table public.social_contenus add column if not exists publication jsonb not null default '{}'::jsonb;

-- 3. Passage toutes les 5 minutes : publie les réels « programmé » dont l'heure est passée.
select cron.unschedule('marcheo_meta_publier') where exists (select 1 from cron.job where jobname = 'marcheo_meta_publier');
select cron.schedule('marcheo_meta_publier', '*/5 * * * *', $c$
select net.http_post(url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/social-meta',
  headers := jsonb_build_object('Content-Type','application/json','x-cle-cron',(select cle_cron from public.social_meta_connexion where id=1)),
  body := '{"action":"publier"}'::jsonb, timeout_milliseconds := 120000)
where exists (select 1 from public.social_contenus where statut = 'programme' and date_prevue <= now() and ig_media_id is null
              and coalesce(publication->>'etat','') not in ('publie','erreur','publication'))
  and exists (select 1 from public.social_meta_connexion where id=1 and jeton is not null and ig_user_id is not null);
$c$);
