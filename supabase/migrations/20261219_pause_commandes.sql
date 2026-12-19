-- Bouton PAUSE de l'app commerçant : jusqu'ici purement visuel.
-- Désormais commercants.en_pause = true refuse toute nouvelle commande
-- (retrait ou livraison), quel que soit le chemin d'insertion.
create or replace function public.commandes_refuser_si_pause()
returns trigger
language plpgsql security definer set search_path to 'public'
as $$
begin
  if exists (select 1 from commercants where id = new.commercant_id and en_pause = true) then
    raise exception 'BOUTIQUE_EN_PAUSE: la boutique a mis ses commandes en pause'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.commandes_refuser_si_pause() from public, anon, authenticated;

drop trigger if exists trg_commandes_refuser_si_pause on public.commandes;
create trigger trg_commandes_refuser_si_pause
  before insert on public.commandes
  for each row execute function public.commandes_refuser_si_pause();
