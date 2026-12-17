-- Robot de prospection par e-mail (agent-prospection) : suivi de la dépense API et plafonds (17/12, accord de Paul).
-- La fonction agent-prospection v12 lit prospection_budget() avant chaque appel à Claude
-- et écrit chaque appel dans prospection_api_conso.
create table if not exists public.prospection_api_conso (
  id bigint generated always as identity primary key,
  cree_le timestamptz not null default now(),
  jour date not null default (now() at time zone 'Europe/Paris')::date,
  action text,
  modele text,
  entree integer not null default 0,
  sortie integer not null default 0,
  recherches integer not null default 0,
  cout_usd numeric(10,6) not null default 0
);
alter table public.prospection_api_conso enable row level security;
create index if not exists prospection_api_conso_jour on public.prospection_api_conso (jour);

insert into public.prospection_etat (cle, valeur)
values ('plafonds', '{"jour_usd": 0.75, "mois_usd": 15, "total_api_mois_usd": 90}'::jsonb)
on conflict (cle) do nothing;

create or replace function public.prospection_budget()
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select date_trunc('month', (now() at time zone 'Europe/Paris')::date) d)
  select jsonb_build_object(
    'jour', coalesce((select sum(cout_usd) from prospection_api_conso where jour = (now() at time zone 'Europe/Paris')::date), 0),
    'mois', coalesce((select sum(cout_usd) from prospection_api_conso, m where date_trunc('month', jour) = m.d), 0),
    'total_mois',
        coalesce((select sum(cout_usd) from prospection_api_conso, m where date_trunc('month', jour) = m.d), 0)
      + coalesce((select sum(cout_usd) from ia_conso, m where date_trunc('month', jour) = m.d), 0)
      + coalesce((select sum(cout_usd) from social_api_conso, m where date_trunc('month', jour) = m.d), 0),
    'plafonds', coalesce((select valeur from prospection_etat where cle = 'plafonds'), '{}'::jsonb));
$$;
revoke all on function public.prospection_budget() from public, anon, authenticated;
grant execute on function public.prospection_budget() to service_role;
