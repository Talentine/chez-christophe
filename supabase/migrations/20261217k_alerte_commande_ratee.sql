-- 17/12 (Pantalacci) : quand l'empreinte d'une commande échoue dans une boutique payante,
-- la surveillance est lancée tout de suite (au lieu d'attendre le passage horaire xx:52),
-- pour que Paul reçoive le SMS pendant que le client est encore là.
-- Appliquée en ligne le 17/12 (migration alerte_commande_ratee_20261217).
create or replace function public.alerte_commande_ratee()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if exists (select 1 from public.commercants m where m.id = new.commercant_id
             and m.abonnement_actif and m.supprime_at is null
             and coalesce(m.is_fixture, false) = false and coalesce(m.est_demo_ambassadeur, false) = false) then
    begin
      perform net.http_post(
        url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/surveillance-auto',
        body := jsonb_build_object('declencheur', 'commande_ratee', 'commande_id', new.id),
        headers := jsonb_build_object('Content-Type', 'application/json',
          'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
        timeout_milliseconds := 10000);
    exception when others then
      raise warning 'alerte_commande_ratee: %', sqlerrm;
    end;
  end if;
  return new;
end $$;

revoke all on function public.alerte_commande_ratee() from public, anon, authenticated;

drop trigger if exists zz_alerte_commande_ratee on public.commandes;
create trigger zz_alerte_commande_ratee
  after update of statut, empreinte_status on public.commandes
  for each row
  when (new.statut = 'annulee' and new.empreinte_status = 'failed'
        and (old.statut is distinct from new.statut or old.empreinte_status is distinct from new.empreinte_status))
  execute function public.alerte_commande_ratee();
