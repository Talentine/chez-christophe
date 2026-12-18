-- Relance supplémentaire des associations de commerçants (demande de Paul, 17/12/2026).
-- Ne modifie ni agent-prospection ni prospection-partenaires : table + fonction + cron à part.
create table if not exists public.prospection_relances_extra (
  id bigint generated always as identity primary key,
  prospect_id uuid references public.agent_prospects(id) on delete cascade,
  partenaire_id uuid references public.prospection_partenaires(id) on delete cascade,
  envoyer_le timestamptz not null,
  envoye_le timestamptz,
  resend_id text,
  annule text,
  erreur text,
  cree_le timestamptz not null default now(),
  constraint relance_une_source check ((prospect_id is null) <> (partenaire_id is null))
);
alter table public.prospection_relances_extra enable row level security;
revoke all on public.prospection_relances_extra from anon, authenticated;

-- Calendrier : 10 h (heure de Paris) puis une relance toutes les 5 minutes.
with jours_robot(n, jour) as (values (0, date '2026-12-18'), (1, date '2026-12-21'), (2, date '2026-12-22')),
robot as (
  select id, (row_number() over (order by dernier_envoi_at, id) - 1) as rang
  from public.agent_prospects
  where type = 'association' and statut = 'termine' and email is not null
),
robot_cal as (
  select r.id, j.jour, (r.rang % 7) as pos
  from robot r join jours_robot j on j.n = r.rang / 7
),
jours_part(n, jour) as (values (0, date '2026-12-18'), (1, date '2026-12-21'), (2, date '2026-12-22'),
                               (3, date '2026-12-23'), (4, date '2026-12-24'), (5, date '2026-12-28')),
part as (
  select id, (row_number() over (order by ordre, id) - 1) as rang
  from public.prospection_partenaires
  where type = 'ASSO' and statut = 'envoye' and email is not null
),
part_cal as (
  select p.id, j.jour, (p.rang % 25) as pos
  from part p join jours_part j on j.n = p.rang / 25
)
insert into public.prospection_relances_extra (prospect_id, partenaire_id, envoyer_le)
select id, null, (jour + time '10:00') at time zone 'Europe/Paris' + make_interval(mins => 5 * pos::int)
from robot_cal
union all
select null, p.id, (p.jour + time '10:00') at time zone 'Europe/Paris'
  + make_interval(mins => 5 * (p.pos::int + coalesce((select count(*) from robot_cal rc where rc.jour = p.jour), 0)::int))
from part_cal p;

-- Passage toutes les 5 minutes en semaine entre 9 h et 13 h (heure de Paris en hiver).
select cron.unschedule('prospection-relance-extra')
where exists (select 1 from cron.job where jobname = 'prospection-relance-extra');
select cron.schedule('prospection-relance-extra', '*/5 8-11 * * 1-5', $$
  select net.http_post(
    url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/prospection-relance-extra',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-agent-secret', public.agent_prospection_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);
