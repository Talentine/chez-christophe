-- Alerte « nouvelle démo » (17/12/2026, demande de Paul) : à chaque boutique créée, SMS + e-mail à Paul
-- pour rappeler le prospect vite. Ajout seulement : aucun trigger existant n'est modifié.
-- Le tri (démos de Paul, comptes de test…) et l'envoi sont faits par la fonction edge alerte-demo.

create table if not exists public.alertes_demo (
  commercant_id uuid primary key references public.commercants(id) on delete cascade,
  envoye_at timestamptz not null default now(),
  resultat text
);
alter table public.alertes_demo enable row level security;
revoke all on public.alertes_demo from anon, authenticated;
comment on table public.alertes_demo is 'Une ligne par boutique pour laquelle l''alerte « nouvelle démo » est partie (SMS + e-mail à Paul).';

create or replace function public.alerte_nouvelle_demo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- pg_net part après la validation de l'insertion ; toute erreur ici est avalée pour ne jamais bloquer une inscription.
  begin
    perform net.http_post(
      url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/alerte-demo',
      body := jsonb_build_object('commercant_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
      timeout_milliseconds := 15000);
  exception when others then
    raise warning 'alerte_nouvelle_demo: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.alerte_nouvelle_demo() from public, anon, authenticated;

drop trigger if exists zz_alerte_nouvelle_demo on public.commercants;
create trigger zz_alerte_nouvelle_demo after insert on public.commercants
  for each row execute function public.alerte_nouvelle_demo();
