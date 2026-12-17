-- Tâches répétitives sorties de l'abonnement Claude de Paul (17/12/2026).
-- 1. Réglages de la surveillance automatique (numéro des SMS d'alerte : renseigné en base, jamais dans le dépôt).
create table if not exists surveillance.reglages (
  cle text primary key,
  valeur jsonb not null default '{}'::jsonb,
  maj timestamptz not null default now()
);
alter table surveillance.reglages enable row level security;
revoke all on surveillance.reglages from anon, authenticated;

-- 2. Conso API des tâches automatiques (surveillance, tendances…), à côté de social_api_conso et ia_conso.
create table if not exists public.taches_api_conso (
  id bigserial primary key,
  jour date not null default (now() at time zone 'Europe/Paris')::date,
  tache text not null,
  appels integer not null default 0,
  entree bigint not null default 0,
  sortie bigint not null default 0,
  cout_usd numeric not null default 0,
  bilan text,
  created_at timestamptz not null default now()
);
create index if not exists taches_api_conso_jour_idx on public.taches_api_conso (jour);
alter table public.taches_api_conso enable row level security;
revoke all on public.taches_api_conso from anon, authenticated;
comment on table public.taches_api_conso is 'Coût API Claude des tâches automatiques (surveillance-auto, tendances-api).';

-- 3. Cron horaire (xx:52). La fonction répond tout de suite et fait le passage en arrière-plan. Le secret est créé à part dans le vault :
--    select vault.create_secret(encode(gen_random_bytes(24), 'hex'), 'surveillance_secret');
select cron.unschedule('surveillance-auto') where exists (select 1 from cron.job where jobname = 'surveillance-auto');
select cron.schedule('surveillance-auto', '52 * * * *', $$
  select net.http_post(
    url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/surveillance-auto',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 10000)
$$);

-- 4. Contrôle SEO/IA du soir, sans IA : 17 h 21 UTC (18 h 21 à Paris en hiver). E-mail seulement s'il y a une anomalie.
select cron.unschedule('controle-seo') where exists (select 1 from cron.job where jobname = 'controle-seo');
select cron.schedule('controle-seo', '21 17 * * *', $$
  select net.http_post(
    url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/controle-seo',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 150000)
$$);

-- 5. Tendances du lundi (API), après la veille Meta quotidienne (6 h 43 UTC) : niche à 6 h 55 UTC, comptes conseils à 7 h 10 UTC.
select cron.unschedule('tendances-niche') where exists (select 1 from cron.job where jobname = 'tendances-niche');
select cron.schedule('tendances-niche', '55 6 * * 1', $$
  select net.http_post(
    url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/tendances-api',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
    body := '{"partie":"niche"}'::jsonb, timeout_milliseconds := 10000)
$$);
select cron.unschedule('tendances-createurs') where exists (select 1 from cron.job where jobname = 'tendances-createurs');
select cron.schedule('tendances-createurs', '10 7 * * 1', $$
  select net.http_post(
    url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/tendances-api',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
    body := '{"partie":"createurs"}'::jsonb, timeout_milliseconds := 10000)
$$);
