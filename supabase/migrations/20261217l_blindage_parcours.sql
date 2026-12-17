-- Blindage du parcours de commande (17/12, demande de Paul après l'incident Pantalacci).
--
-- 1. erreurs_parcours : chaque erreur vue par un client pendant la commande (compte, panier, carte,
--    paiement) est enregistrée par la page (assets/core/erreurs-parcours.js, clé publique, insert seul).
--    Boutique payante → alerte SMS + mail tout de suite via la fonction alerte-parcours :
--      gravite 'systeme' : le site ou un service a échoué → alerte immédiate ;
--      gravite 'client'  : saisie du client (carte incomplète, mot de passe…) → alerte seulement si
--                          3 fois la même étape en 30 min sur la même boutique (signe d'un bug) ;
--      gravite 'refus'   : carte refusée → rien ici (la commande annulée déclenche déjà zz_alerte_commande_ratee).
--    Au plus une alerte par boutique toutes les 30 min. Les erreurs du robot de contrôle (controle=true)
--    n'alertent pas : le robot envoie lui-même son résultat.
-- 2. controles_parcours : résultats du robot GitHub (parcours client complet, chaque matin et après
--    chaque mise en ligne), reçus par alerte-parcours.
-- 3. cron 'veille-parcours' (6 h 45 UTC) : SMS si le robot du matin n'a pas tourné ou si un compte
--    Stripe de boutique payante ne peut plus encaisser, et mail récapitulatif du matin.

create table if not exists public.erreurs_parcours (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  commercant_id uuid references public.commercants(id) on delete set null,
  slug text check (char_length(slug) <= 80),
  etape text not null check (char_length(etape) <= 40),
  gravite text not null default 'systeme' check (gravite in ('systeme', 'client', 'refus')),
  message text check (char_length(message) <= 300),
  page text check (char_length(page) <= 200),
  appareil text check (char_length(appareil) <= 160),
  controle boolean not null default false,
  alerte text
);
create index if not exists erreurs_parcours_boutique_date on public.erreurs_parcours (commercant_id, created_at desc);
create index if not exists erreurs_parcours_date on public.erreurs_parcours (created_at desc);

alter table public.erreurs_parcours enable row level security;
drop policy if exists erreurs_parcours_insert on public.erreurs_parcours;
create policy erreurs_parcours_insert on public.erreurs_parcours
  for insert to anon, authenticated with check (alerte is null);
drop policy if exists erreurs_parcours_admin on public.erreurs_parcours;
create policy erreurs_parcours_admin on public.erreurs_parcours
  for select to authenticated using (public.est_admin());
grant insert on public.erreurs_parcours to anon, authenticated;
grant select on public.erreurs_parcours to authenticated;

-- Avant insertion : boutique retrouvée par son slug, champs nettoyés, garde-fou anti-inondation.
create or replace function public.erreurs_parcours_avant()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.alerte := null;
  new.created_at := now();
  if new.slug is not null then
    select id into new.commercant_id from public.commercants where slug = new.slug and supprime_at is null limit 1;
  elsif new.commercant_id is not null and not exists (select 1 from public.commercants where id = new.commercant_id) then
    new.commercant_id := null;
  end if;
  -- Au-delà de 200 erreurs en 10 minutes, on n'enregistre plus (robot malveillant ou boucle).
  if (select count(*) from public.erreurs_parcours where created_at > now() - interval '10 minutes') >= 200 then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists aa_erreurs_parcours_avant on public.erreurs_parcours;
create trigger aa_erreurs_parcours_avant before insert on public.erreurs_parcours
  for each row execute function public.erreurs_parcours_avant();

-- Après insertion : faut-il prévenir Paul tout de suite ?
create or replace function public.alerte_erreur_parcours()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  payante boolean;
  n int;
begin
  if new.gravite = 'refus' or new.controle or new.commercant_id is null then return null; end if;
  select abonnement_actif into payante from public.commercants where id = new.commercant_id and supprime_at is null;
  if coalesce(payante, false) is not true then return null; end if;
  if new.gravite = 'client' then
    select count(*) into n from public.erreurs_parcours
     where commercant_id = new.commercant_id and etape = new.etape and gravite = 'client' and not controle
       and created_at > now() - interval '30 minutes';
    if n < 3 then return null; end if;
  end if;
  if exists (select 1 from public.erreurs_parcours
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

drop trigger if exists zz_alerte_erreur_parcours on public.erreurs_parcours;
create trigger zz_alerte_erreur_parcours after insert on public.erreurs_parcours
  for each row execute function public.alerte_erreur_parcours();

revoke execute on function public.erreurs_parcours_avant() from public, anon, authenticated;
revoke execute on function public.alerte_erreur_parcours() from public, anon, authenticated;

-- Résultats du robot de contrôle (écrits seulement par la fonction alerte-parcours).
create table if not exists public.controles_parcours (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ok boolean not null,
  declencheur text,
  run_url text,
  run_id text,
  details jsonb not null default '{}'::jsonb,
  alerte text
);
create index if not exists controles_parcours_date on public.controles_parcours (created_at desc);
alter table public.controles_parcours enable row level security;
drop policy if exists controles_parcours_admin on public.controles_parcours;
create policy controles_parcours_admin on public.controles_parcours
  for select to authenticated using (public.est_admin());
grant select on public.controles_parcours to authenticated;

-- Veille du matin (7 h 45 heure d'hiver) : le robot a-t-il tourné ? Stripe encaisse-t-il ?
do $$
begin
  perform cron.unschedule('veille-parcours') where exists (select 1 from cron.job where jobname = 'veille-parcours');
  perform cron.schedule('veille-parcours', '45 6 * * *', $cmd$
    select net.http_post(
      url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/alerte-parcours',
      body := '{"type":"veille"}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
      timeout_milliseconds := 60000);
  $cmd$);
end $$;
