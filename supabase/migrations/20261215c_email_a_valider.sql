-- Comptes clients (15/12/2026) : les données d'un client (fiche, commandes,
-- fidélité) ne sont visibles par e-mail que pour un compte dont l'adresse est
-- prouvée. Les comptes créés par la fonction compte-email (commerçants,
-- ambassadeurs, salariés, sans attente de confirmation) portent
-- app_metadata.email_a_valider = true jusqu'au clic sur le lien de validation.
-- Les comptes existants n'ont pas ce drapeau : rien ne change pour eux.
create or replace function public.email_jeton_prouve() returns boolean
  language sql stable set search_path = public as
$$ select coalesce((auth.jwt() -> 'app_metadata' ->> 'email_a_valider'), 'false') <> 'true' $$;
grant execute on function public.email_jeton_prouve() to anon, authenticated;

drop policy if exists clients_select_self on public.clients;
create policy clients_select_self on public.clients for select to authenticated
  using (public.email_jeton_prouve() and lower(email::text) = lower((select auth.jwt() ->> 'email')));
drop policy if exists clients_update_self on public.clients;
create policy clients_update_self on public.clients for update to authenticated
  using (public.email_jeton_prouve() and lower(email::text) = lower((select auth.jwt() ->> 'email')))
  with check (lower(email::text) = lower((select auth.jwt() ->> 'email')));
drop policy if exists commandes_select_client on public.commandes;
create policy commandes_select_client on public.commandes for select to authenticated
  using (public.email_jeton_prouve() and client_id in (
    select clients.id from clients where lower(clients.email::text) = lower((select auth.jwt() ->> 'email'))));
drop policy if exists commande_lignes_select_client on public.commande_lignes;
create policy commande_lignes_select_client on public.commande_lignes for select to authenticated
  using (public.email_jeton_prouve() and commande_id in (
    select c.id from commandes c join clients cl on cl.id = c.client_id
    where lower(cl.email::text) = lower((select auth.jwt() ->> 'email'))));
drop policy if exists fidelite_rec_select_client on public.fidelite_recompenses;
create policy fidelite_rec_select_client on public.fidelite_recompenses for select to authenticated
  using (public.email_jeton_prouve() and client_id in (
    select clients.id from clients where lower(clients.email::text) = lower((select auth.jwt() ->> 'email'))));
