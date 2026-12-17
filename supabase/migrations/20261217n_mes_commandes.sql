-- « Mes commandes » pour les nouveaux clients (17/12, choix de Paul : « Oui, celles passées après le compte »).
--
-- Depuis le 15/12, les commandes d'un client ne sont lisibles qu'une fois son e-mail prouvé
-- (email_jeton_prouve()). Or depuis le 17/12 (PR 92) un client qui crée son compte dans le panier
-- est connecté tout de suite, avec app_metadata.email_a_valider = true, sans mail de validation :
-- sa liste « Mes commandes » restait vide.
--
-- mes_commandes(p_commercant_id) renvoie les commandes du compte connecté :
--   - e-mail prouvé (comptes existants) : toutes les commandes passées avec cet e-mail, comme avant ;
--   - e-mail pas encore prouvé : seulement les commandes passées DEPUIS la création du compte.
--     Quelqu'un qui crée un compte avec l'e-mail d'un autre ne voit donc pas ses anciennes commandes.
-- Aucune politique RLS existante n'est modifiée ; les fiches clients (adresse, téléphone) restent fermées.
-- Sans session (clé publique), la fonction renvoie une liste vide.

create or replace function public.mes_commandes(p_commercant_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with moi as (
    select lower(u.email) as email, u.created_at,
           coalesce(u.raw_app_meta_data ->> 'email_a_valider', 'false') = 'true' as a_valider
      from auth.users u
     where u.id = auth.uid() and u.email is not null
  ), cmds as (
    select c.id, c.created_at, c.numero, c.type, c.statut, c.date_retrait, c.total_ttc, c.sous_total,
           c.frais_livraison, c.adresse_livraison, c.commercant_id
      from public.commandes c
      join public.clients cl on cl.id = c.client_id
      join moi on lower(cl.email) = moi.email
     where (p_commercant_id is null or c.commercant_id = p_commercant_id)
       and (not moi.a_valider or c.created_at >= moi.created_at)
     order by c.created_at desc
     limit 20
  )
  select coalesce(jsonb_agg(
           to_jsonb(cmds) || jsonb_build_object('commande_lignes', coalesce((
             select jsonb_agg(jsonb_build_object('nom_produit', l.nom_produit, 'quantite', l.quantite, 'unite', l.unite,
                                                 'prix_unitaire', l.prix_unitaire, 'total_ligne', l.total_ligne))
               from public.commande_lignes l where l.commande_id = cmds.id), '[]'::jsonb))
           order by cmds.created_at desc), '[]'::jsonb)
    from cmds
$$;

grant execute on function public.mes_commandes(uuid) to authenticated;
