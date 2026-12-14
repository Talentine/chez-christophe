-- File des posts LinkedIn tirés du pack de réels (publiés par la fonction linkedin-pack).
create table if not exists public.linkedin_file (
  id bigserial primary key,
  ordre int not null,
  fiche_id bigint,
  theme text not null unique,
  contenu text not null,
  statut text not null default 'a_publier' check (statut in ('a_publier','publie','erreur','retire')),
  linkedin_urn text,
  erreur text,
  publie_le timestamptz,
  cree_le timestamptz not null default now()
);
alter table public.linkedin_file enable row level security;

create or replace function public.linkedin_pack_appel() returns void language sql security definer set search_path to '' as $$
  select net.http_post(
    url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/linkedin-pack',
    body := jsonb_build_object('action', 'publier'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-agent-secret', public.agent_prospection_secret()),
    timeout_milliseconds := 60000);
$$;
revoke all on function public.linkedin_pack_appel() from public, anon, authenticated;

-- Cron (heures UTC : 8 h 30 et 12 h 30 à Paris en hiver, rattrapage 15 min après) :
--   agent-linkedin     '30,45 7,11 * * 1-5'  → linkedin_pack_appel()
--   linkedin-week-end  '0,15 9 * * 0,6'      → linkedin_pack_appel()
-- Contenu de la file : docs/linkedin/posts-pack.json
