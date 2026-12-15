-- Demande d'avis : lien direct vers la fenêtre « Laisser un avis » de la fiche Google.
-- google_place_id (format ChIJ…) → https://search.google.com/local/writereview?placeid=…
-- Vide = l'email garde la page d'avis Marchéo ({site}/avis/{token}).
alter table public.commercants add column if not exists google_place_id text;

-- Envoi 24 h après le retrait : la fonction ne prend que les commandes remises depuis
-- au moins 24 h. Passage toutes les heures de 9 h à 19 h UTC (10 h-20 h Paris en hiver)
-- au lieu d'une fois par jour, pour coller aux 24 h sans envoyer la nuit.
select cron.alter_job(jobid, schedule := '0 9-19 * * *')
from cron.job where jobname = 'envoi-demandes-avis';
