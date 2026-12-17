-- Commandes « sans garantie » (17/12, choix de Paul « La laisser passer, sans garantie ») :
-- quand la banque ou Stripe refuse la carte malgré le 3D Secure, stripe-empreinte (finalize) passe la
-- commande en 'nouvelle' avec empreinte_status = 'sans_garantie' et enregistre une ligne
-- erreurs_parcours (etape 'paiement_sans_garantie', gravite 'systeme').
--
-- Chaque commande de ce type compte (la boutique doit appeler le client) : l'alerte à Paul ne suit
-- pas la règle « une alerte par boutique toutes les 30 min », quand la ligne vient du serveur
-- (service_role). Garde-fou : au plus 5 alertes de ce type par boutique et par heure.
-- Seule la fonction d'alerte change ; tables, politiques et autres règles sont inchangées.

create or replace function public.alerte_erreur_parcours()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  payante boolean;
  n int;
  sans_garantie boolean;
begin
  if new.gravite = 'refus' or new.controle or new.commercant_id is null then return null; end if;
  select abonnement_actif into payante from public.commercants where id = new.commercant_id and supprime_at is null;
  if coalesce(payante, false) is not true then return null; end if;
  sans_garantie := new.etape = 'paiement_sans_garantie' and coalesce(auth.role(), '') = 'service_role';
  if new.gravite = 'client' then
    select count(*) into n from public.erreurs_parcours
     where commercant_id = new.commercant_id and etape = new.etape and gravite = 'client' and not controle
       and created_at > now() - interval '30 minutes';
    if n < 3 then return null; end if;
  end if;
  if sans_garantie then
    if (select count(*) from public.erreurs_parcours
         where commercant_id = new.commercant_id and etape = 'paiement_sans_garantie' and alerte is not null
           and id <> new.id and created_at > now() - interval '1 hour') >= 5 then
      return null;
    end if;
  elsif exists (select 1 from public.erreurs_parcours
              where commercant_id = new.commercant_id and alerte is not null and id <> new.id
                and created_at > now() - interval '30 minutes') then
    return null;
  end if;
  update public.erreurs_parcours set alerte = 'demandée' where id = new.id;
  begin
    perform net.http_post(
      url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/alerte-parcours',
      body := jsonb_build_object('type', 'erreur_client', 'erreur_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
      timeout_milliseconds := 15000);
  exception when others then
    raise warning 'alerte_erreur_parcours: %', sqlerrm;
  end;
  return null;
end $$;
