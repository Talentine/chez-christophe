-- Dépôt des vidéos depuis le PC (session Cowork « Reels d'essai sur Instagram ») :
-- 1. social-meta { action: 'depot' } renvoie une adresse d'envoi et crée/complète la fiche (statut « prêt »),
-- 2. le PC envoie le fichier (PUT sur l'adresse),
-- 3. select social_prive.reel_programmer(<id>) vérifie que le fichier est bien arrivé et passe le réel en « programmé »
--    (publication automatique à la date prévue par social-meta { action: 'publier' }).
create or replace function social_prive.reel_programmer(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public, pg_catalog as $$
declare c record; v_chemin text;
begin
  select id, statut, date_prevue, legende, ig_media_id, publication into c from public.social_contenus where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'fiche introuvable'); end if;
  if c.ig_media_id is not null then return jsonb_build_object('ok', false, 'erreur', 'déjà publié'); end if;
  v_chemin := c.publication ->> 'chemin';
  if v_chemin is null or not exists (select 1 from storage.objects o where o.bucket_id = 'social-videos' and o.name = v_chemin) then
    return jsonb_build_object('ok', false, 'erreur', 'le fichier n''est pas arrivé');
  end if;
  if c.date_prevue is null or coalesce(c.legende, '') = '' then
    update public.social_contenus set statut = 'pret', publication = jsonb_build_object('etat', 'video_recue', 'chemin', v_chemin, 'le', now()) where id = p_id;
    return jsonb_build_object('ok', true, 'statut', 'pret', 'note', 'vidéo reçue ; il manque la date ou la légende pour programmer');
  end if;
  update public.social_contenus set statut = 'programme', publication = jsonb_build_object('etat', 'programme', 'chemin', v_chemin, 'le', now()), maj = now() where id = p_id;
  return jsonb_build_object('ok', true, 'statut', 'programme', 'date_prevue', c.date_prevue);
end $$;
revoke all on function social_prive.reel_programmer(bigint) from public, anon, authenticated;
