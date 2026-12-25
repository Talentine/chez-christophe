-- Réservation de table sans carte bancaire (demande de Paul, 25/12/2026)
-- Réglage fait par Marchéo (admin) à l'installation, boutique par boutique.
-- false par défaut : les boutiques existantes gardent leur comportement actuel.
-- À appliquer AVANT de publier les pages et la fonction stripe-reservation, qui lisent cette colonne.
alter table public.commercants
  add column if not exists reservation_sans_carte boolean not null default false;

grant select (reservation_sans_carte) on public.commercants to anon, authenticated;

-- Seul un admin (ou le serveur) peut changer ce réglage : pour un compte
-- commerçant, la valeur est remise à l'ancienne, sans erreur.
create or replace function public.proteger_reservation_sans_carte()
returns trigger
language plpgsql security definer set search_path to 'public'
as $$
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;
  if exists (select 1 from roles_utilisateurs where user_id = auth.uid() and role = 'admin') then return new; end if;
  new.reservation_sans_carte := case when tg_op = 'UPDATE' then old.reservation_sans_carte else false end;
  return new;
end;
$$;
revoke all on function public.proteger_reservation_sans_carte() from public, anon, authenticated;

create or replace trigger ab_proteger_reservation_sans_carte
  before insert or update on public.commercants
  for each row execute function public.proteger_reservation_sans_carte();
