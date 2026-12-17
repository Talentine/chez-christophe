-- Sécurité (17/12, accord de Paul) : un commerçant ne peut plus s'activer lui-même sans payer.
--
-- Avant : les politiques commercants_insert_self / commercants_update_own laissaient un compte connecté
-- écrire abonnement_actif = true, mois_offerts, frais_acquisition_paye… directement par l'API.
--
-- Après : pour un compte connecté qui n'est pas admin, ces champs sont calculés par la base.
--   - À la création (inscription.html) : valeurs par défaut, sauf code promo valide (codes_promo), appliqué
--     exactement comme le faisait la page (mois offerts, réduction des frais, test gratuit = boutique active
--     en offre livraison).
--   - Ensuite : ces champs ne bougent plus (on garde l'ancienne valeur, sans erreur).
-- Inchangé : les admins (admin.html, CRM), les fonctions Edge et webhooks Stripe (service_role), le SQL direct.

create or replace function public.proteger_champs_payants_commercant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code codes_promo%rowtype;
  v_base numeric;
begin
  -- Seulement pour les appels de l'API faits avec un compte connecté ou anonyme, hors admin.
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;
  if exists (select 1 from roles_utilisateurs where user_id = auth.uid() and role = 'admin') then return new; end if;

  if tg_op = 'UPDATE' then
    new.abonnement_actif := old.abonnement_actif;
    new.abonnement_debut := old.abonnement_debut;
    new.abonnement_fin := old.abonnement_fin;
    new.plan_id := old.plan_id;
    new.offre := old.offre;
    new.mois_offerts := old.mois_offerts;
    new.frais_acquisition_paye := old.frais_acquisition_paye;
    new.code_promo_id := old.code_promo_id;
    new.code_promo_utilise := old.code_promo_utilise;
    new.engagement := old.engagement;
    new.engagement_fin := old.engagement_fin;
    new.stripe_customer_id := old.stripe_customer_id;
    new.stripe_subscription_id := old.stripe_subscription_id;
    new.stripe_setup_session_id := old.stripe_setup_session_id;
    new.stripe_connect_id := old.stripe_connect_id;
    new.stripe_connect_actif := old.stripe_connect_actif;
    new.stripe_connect_charges_enabled := old.stripe_connect_charges_enabled;
    new.stripe_connect_payouts_enabled := old.stripe_connect_payouts_enabled;
    new.stripe_connect_details_submitted := old.stripe_connect_details_submitted;
    new.stripe_connect_updated_at := old.stripe_connect_updated_at;
    new.is_fixture := old.is_fixture;
    new.est_demo_ambassadeur := old.est_demo_ambassadeur;
    new.ambassadeur_user_id := old.ambassadeur_user_id;
    return new;
  end if;

  -- INSERT : tout repart des valeurs par défaut…
  new.abonnement_actif := false;
  new.abonnement_debut := null;
  new.abonnement_fin := null;
  new.plan_id := null;
  new.mois_offerts := 0;
  new.frais_acquisition_paye := null;
  new.engagement := null;
  new.engagement_fin := null;
  new.stripe_customer_id := null;
  new.stripe_subscription_id := null;
  new.stripe_setup_session_id := null;
  new.stripe_connect_id := null;
  new.stripe_connect_actif := false;
  new.stripe_connect_charges_enabled := false;
  new.stripe_connect_payouts_enabled := false;
  new.stripe_connect_details_submitted := false;
  new.stripe_connect_updated_at := null;
  new.is_fixture := false;
  new.est_demo_ambassadeur := false;
  new.ambassadeur_user_id := null;
  if new.offre is null or new.offre not in ('vitrine', 'clickcollect', 'livraison') then
    new.offre := 'clickcollect';
  end if;

  -- … puis on applique le code promo, seulement s'il est valide (mêmes règles que valider_code_promo_v2).
  if new.code_promo_id is not null then
    select * into v_code from codes_promo
     where id = new.code_promo_id and actif = true
       and (valide_depuis is null or valide_depuis <= now())
       and (valide_jusque is null or valide_jusque >= now())
       and (max_utilisations is null or coalesce(utilisations, 0) < max_utilisations);
  end if;

  if v_code.id is null then
    new.code_promo_id := null;
    new.code_promo_utilise := null;
    return new;
  end if;

  new.code_promo_utilise := v_code.code;
  if v_code.type = 'mois_offert' then
    new.mois_offerts := coalesce(v_code.valeur, 0)::int;
  end if;
  if v_code.type = 'frais_acquisition_pct' then
    v_base := case new.offre when 'vitrine' then 249 when 'livraison' then 549 else 399 end;
    new.frais_acquisition_paye := floor(v_base - v_base * coalesce(v_code.valeur, 0) / 100);
  end if;
  if coalesce(v_code.mois_offerts, 0) > 0 and v_code.type <> 'test_gratuit' then
    new.mois_offerts := v_code.mois_offerts;
  end if;
  if v_code.type = 'test_gratuit' then
    new.frais_acquisition_paye := 0;
    new.mois_offerts := 999;
    new.abonnement_actif := true;
    new.abonnement_debut := current_date;
    new.offre := 'livraison';
  end if;
  return new;
end;
$$;

revoke all on function public.proteger_champs_payants_commercant() from public, anon, authenticated;

drop trigger if exists aa_proteger_champs_payants on public.commercants;
create trigger aa_proteger_champs_payants
  before insert or update on public.commercants
  for each row execute function public.proteger_champs_payants_commercant();

-- Politique inutile (WITH CHECK false, n'autorisait rien) laissée par un ancien import.
drop policy if exists import_temporaire on public.campagne_mails_commercants;
