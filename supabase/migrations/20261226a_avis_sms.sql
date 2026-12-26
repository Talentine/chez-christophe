-- Demande d'avis par SMS (choix de Paul, 26/12), 24 h après le retrait.
-- Le SMS est décompté du quota mensuel du commerçant (50 ou 100 SMS, packs compris) ;
-- quota épuisé ou SMS impossible → l'e-mail d'avis part comme avant.
-- Tout est éteint par défaut : tant que avis_sms_depuis est vide, rien ne change.

-- SMS d'avis allumés pour les commandes passées à partir de cette date (vide = e-mail seulement).
-- La date garantit que le client a vu la mention et la case de refus dans le panier.
alter table public.commercants add column if not exists avis_sms_depuis timestamptz;

-- Refus du client (case du panier ou lien STOP). Ne concerne que les demandes d'avis :
-- les SMS de commande (confirmation, prête) continuent.
alter table public.clients add column if not exists avis_sms_refus_at timestamptz;

-- Code des liens courts du SMS : /a/<code> (laisser un avis) et /s/<code> (STOP).
alter table public.commandes add column if not exists avis_code text;
create unique index if not exists commandes_avis_code_key on public.commandes (avis_code) where avis_code is not null;

-- Liens courts → données strictement nécessaires à la redirection.
create or replace function public.lien_avis_sms(p_code text)
returns table (nom_boutique text, google_place_id text, review_token text, unsubscribe_token text, refuse boolean)
language sql stable security definer set search_path to 'public'
as $$
  select m.nom_boutique::text, m.google_place_id, c.review_token, cl.unsubscribe_token, cl.avis_sms_refus_at is not null
  from commandes c
  join commercants m on m.id = c.commercant_id
  left join clients cl on cl.id = c.client_id
  where c.avis_code = p_code and p_code ~ '^[A-Za-z0-9]{8}$';
$$;

-- STOP depuis le SMS.
create or replace function public.refuser_avis_sms(p_code text)
returns boolean
language plpgsql security definer set search_path to 'public'
as $$
begin
  if p_code is null or p_code !~ '^[A-Za-z0-9]{8}$' then return false; end if;
  update clients set avis_sms_refus_at = coalesce(avis_sms_refus_at, now())
   where id = (select client_id from commandes where avis_code = p_code);
  return found;
end;
$$;

-- Case de refus du panier : la commande vient d'être créée (30 min max, comme send-sms).
create or replace function public.refuser_avis_sms_commande(p_commande_id uuid)
returns boolean
language plpgsql security definer set search_path to 'public'
as $$
begin
  update clients set avis_sms_refus_at = coalesce(avis_sms_refus_at, now())
   where id = (select client_id from commandes
                where id = p_commande_id and created_at > now() - interval '30 minutes');
  return found;
end;
$$;

revoke all on function public.lien_avis_sms(text) from public;
revoke all on function public.refuser_avis_sms(text) from public;
revoke all on function public.refuser_avis_sms_commande(uuid) from public;
grant execute on function public.lien_avis_sms(text) to anon, authenticated, service_role;
grant execute on function public.refuser_avis_sms(text) to anon, authenticated, service_role;
grant execute on function public.refuser_avis_sms_commande(uuid) to anon, authenticated, service_role;
