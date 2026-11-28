-- Droits des comptes salariés / gérants (appliqué en production le 27-28/11/2026)
-- Testé avec 3 profils (patron, gérant rôle commercant, salarié) sur 23 actions.

-- Créer un produit : membres de la boutique (avant : propriétaire uniquement)
drop policy if exists produits_base_commercant_insert on public.produits_base;
create policy produits_base_commercant_insert on public.produits_base
for insert to authenticated
with check (
  global = false and commercant_id is not null and (
    commercant_id in (
      select ru.commercant_id from public.roles_utilisateurs ru
      where ru.user_id = (select auth.uid()) and ru.role in ('commercant','salarie')
    )
    or exists (
      select 1 from public.commercants c
      where c.id = produits_base.commercant_id and c.auth_user_id = (select auth.uid())
    )
  )
);

-- Supprimer un produit du catalogue : salariés inclus (avant : commercant/admin)
drop policy if exists catalogue_delete_own on public.catalogue;
create policy catalogue_delete_own on public.catalogue for delete to public
using (commercant_id in (select ru.commercant_id from public.roles_utilisateurs ru
  where ru.user_id = (select auth.uid()) and ru.role in ('commercant','salarie','admin')));
