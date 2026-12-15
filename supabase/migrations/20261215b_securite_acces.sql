-- Sécurité (15/12/2026, après l'intrusion de la nuit du 14 au 15)
-- 1. Boutiques : les visiteurs ne voient plus l'e-mail du compte, les identifiants
--    Stripe, le compte propriétaire ni les données internes. Un compte connecté
--    ne voit plus que ses propres boutiques (ou toutes, pour l'admin).
-- 2. Rôles : plus de lecture publique de qui gère quelle boutique.
-- 3. Abonnements aux notifications : plus de lecture ni de modification publiques.
-- 4. Photos : plus d'envoi, de remplacement ni de suppression par un inconnu.
-- 5. Fonctions internes : plus appelables depuis le navigateur.

create or replace function public.est_admin() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from roles_utilisateurs where user_id = auth.uid() and role = 'admin') $$;
revoke all on function public.est_admin() from public, anon;
grant execute on function public.est_admin() to authenticated;

-- ── 1. Boutiques ──────────────────────────────────────────────
alter table public.commercants
  add column if not exists a_compte boolean generated always as (auth_user_id is not null) stored;

revoke select on public.commercants from anon;
grant select (id,created_at,nom_boutique,slug,telephone,adresse,ville,code_postal,latitude,longitude,description,slogan,logo_url,photo_banniere_url,couleur_principale,couleur_accent,photos_boutique,horaires,option_click_collect,option_livraison,zone_livraison_km,frais_livraison,minimum_commande_livraison,empreinte_active,empreinte_seuil,empreinte_frais_noshow,empreinte_delai_annulation_h,bandeau_actif,bandeau_texte,fermeture_exceptionnelle,fermeture_message,instagram,facebook,plan_id,abonnement_actif,abonnement_debut,abonnement_fin,stripe_connect_actif,actif,en_pause,zone_livraison,min_commande_livraison,rayon_livraison_km,adresse_latitude,adresse_longitude,seuil_livraison_gratuite,hero_photo_url,business_type,business_config,favicon_url,empreinte_obligatoire,no_show_pct,cgv_plateforme_acceptees,cgv_plateforme_version,charte_acceptee,offre,media_urls,business_types_secondaires,palette,texte_histoire,rayons_images_custom,cancellation_policy_hours,empreinte_couvert_cents,delai_min_retrait_min,delai_min_livraison_min,delai_min_reservation_min,supprime_at,rayons_config,is_fixture,est_demo_ambassadeur,ambassadeur_prenom,stripe_connect_charges_enabled,stripe_connect_payouts_enabled,stripe_connect_details_submitted,fidelite_active,fidelite_objectif,fidelite_recompense_cents,fidelite_min_commande_cents,recap_hebdo_actif,montant_min_commande,pays,points_retrait_affichage,four_max_par_creneau,four_categories,vente_retrait,vente_livraison,google_place_id,a_compte) on public.commercants to anon;

drop policy if exists commercants_lecture_publique on public.commercants;
create policy commercants_lecture_publique on public.commercants
  for select to anon using (supprime_at is null and actif is not false);
create policy commercants_lecture_membres on public.commercants
  for select to authenticated
  using (auth_user_id = auth.uid() or public.est_membre_boutique(id) or public.est_admin());

-- Les contrôles « boutique existante / ouverte » des commandes, clients,
-- réservations et abonnements passent par des fonctions serveur, pour rester
-- valables pour un client connecté qui ne voit plus la table des boutiques.
create or replace function public.boutique_existe(cid uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from commercants where id = cid) $$;
create or replace function public.boutique_ouverte(cid uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from commercants where id = cid and actif is not false) $$;
grant execute on function public.boutique_existe(uuid), public.boutique_ouverte(uuid) to anon, authenticated;

drop policy if exists clients_insert_public_guarded on public.clients;
create policy clients_insert_public_guarded on public.clients for insert
  with check (commercant_id is not null and public.boutique_ouverte(commercant_id));
drop policy if exists commandes_insert_anon_guarded on public.commandes;
create policy commandes_insert_anon_guarded on public.commandes for insert
  with check (commercant_id is not null and public.boutique_ouverte(commercant_id));
drop policy if exists reservations_insert_guarded on public.reservations;
create policy reservations_insert_guarded on public.reservations for insert
  with check (commercant_id is not null and public.boutique_ouverte(commercant_id));
drop policy if exists push_subs_insert_guarded on public.push_subscriptions;
create policy push_subs_insert_guarded on public.push_subscriptions for insert
  with check (commercant_id is not null and public.boutique_existe(commercant_id));

-- ── 2. Rôles ──────────────────────────────────────────────────
drop policy if exists roles_lecture_publique on public.roles_utilisateurs;
create policy roles_lecture on public.roles_utilisateurs
  for select to authenticated
  using (user_id = auth.uid() or public.est_membre_boutique(commercant_id) or public.est_admin());
-- Inscription ambassadeur : rôle « ambassadeur » sur soi-même, sans boutique.
create policy roles_insert_ambassadeur on public.roles_utilisateurs
  for insert to authenticated
  with check (user_id = auth.uid() and role = 'ambassadeur' and commercant_id is null);

-- ── 3. Abonnements aux notifications ──────────────────────────
drop policy if exists push_subs_select on public.push_subscriptions;
create policy push_subs_select_membres on public.push_subscriptions
  for select to authenticated using (public.est_membre_boutique(commercant_id));
drop policy if exists push_update_own on public.push_subscriptions;
create policy push_update_membres on public.push_subscriptions
  for update to authenticated using (public.est_membre_boutique(commercant_id));

-- Enregistrement d'un téléphone client ou commerçant (remplace l'upsert direct).
create or replace function public.push_enregistrer(
  p_endpoint text, p_p256dh text, p_auth text,
  p_client_id uuid default null, p_commercant_id uuid default null, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then
    raise exception 'endpoint invalide';
  end if;
  if p_commercant_id is not null and not exists (select 1 from commercants where id = p_commercant_id) then
    raise exception 'boutique inconnue';
  end if;
  if p_client_id is not null and not exists (select 1 from clients where id = p_client_id) then
    p_client_id := null;
  end if;
  if p_commercant_id is null and p_client_id is not null then
    select commercant_id into p_commercant_id from clients where id = p_client_id;
  end if;
  update push_subscriptions
     set p256dh = p_p256dh, auth = p_auth, actif = true,
         client_id = coalesce(p_client_id, client_id),
         user_agent = coalesce(left(p_user_agent, 300), user_agent)
   where endpoint = p_endpoint
     and commercant_id is not distinct from coalesce(p_commercant_id, commercant_id);
  if not found then
    insert into push_subscriptions (endpoint, p256dh, auth, client_id, commercant_id, user_agent, actif)
    values (p_endpoint, p_p256dh, p_auth, p_client_id, p_commercant_id, left(p_user_agent, 300), true);
  end if;
end $$;
revoke all on function public.push_enregistrer(text, text, text, uuid, uuid, text) from public;
grant execute on function public.push_enregistrer(text, text, text, uuid, uuid, text) to anon, authenticated;

-- ── 4. Photos ─────────────────────────────────────────────────
create or replace function public.peut_ecrire_media_boutique(p_slug text) returns boolean
  language sql stable security definer set search_path = public as
$$ select public.est_admin() or exists (
     select 1 from commercants c where c.slug = p_slug and public.est_membre_boutique(c.id)) $$;
revoke all on function public.peut_ecrire_media_boutique(text) from public, anon;
grant execute on function public.peut_ecrire_media_boutique(text) to authenticated;

create or replace function public.est_commercant_ou_admin() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from roles_utilisateurs where user_id = auth.uid() and role in ('commercant','salarie','admin'))
     or exists (select 1 from commercants where auth_user_id = auth.uid()) $$;
revoke all on function public.est_commercant_ou_admin() from public, anon;
grant execute on function public.est_commercant_ou_admin() to authenticated;

-- galerie-boutique et canva-import : plus utilisés depuis mai 2026, écriture fermée.
drop policy if exists "delete_public 19aqu1i_0" on storage.objects;
drop policy if exists "uplaud_public 19aqu1i_0" on storage.objects;
drop policy if exists "update_public 19aqu1i_0" on storage.objects;
drop policy if exists canva_import_insert on storage.objects;
-- produits-media : réservé à l'admin (politiques admin déjà en place).
drop policy if exists "Upload produits-media" on storage.objects;
drop policy if exists "Update produits-media" on storage.objects;
-- photos-produits : commerçants connectés seulement.
drop policy if exists upload_public on storage.objects;
drop policy if exists update_public on storage.objects;
create policy photos_produits_insert_commercants on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos-produits' and public.est_commercant_ou_admin());
create policy photos_produits_update_commercants on storage.objects
  for update to authenticated
  using (bucket_id = 'photos-produits' and public.est_commercant_ou_admin() and (owner_id = auth.uid()::text or public.est_admin()));
-- boutiques-media : seulement dans le dossier de sa boutique.
drop policy if exists "Upload boutiques-media" on storage.objects;
drop policy if exists "Update boutiques-media" on storage.objects;
create policy boutiques_media_insert_membres on storage.objects
  for insert to authenticated
  with check (bucket_id = 'boutiques-media' and public.peut_ecrire_media_boutique((storage.foldername(name))[1]));
create policy boutiques_media_update_membres on storage.objects
  for update to authenticated
  using (bucket_id = 'boutiques-media' and public.peut_ecrire_media_boutique((storage.foldername(name))[1]));

-- ── 5. Fonctions internes ─────────────────────────────────────
revoke execute on function public._audit_pin_ok(text) from public, anon, authenticated;
revoke execute on function public.incrementer_quota_notif(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.recalculer_client_crm(uuid) from public, anon, authenticated;
revoke execute on function public.recalculer_segments_client(uuid) from public, anon, authenticated;
