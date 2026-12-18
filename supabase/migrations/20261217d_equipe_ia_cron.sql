-- Équipe IA (17/12/2026) : réveil du moteur chaque minute.
-- public.ia_appel() n'appelle la fonction equipe-ia que s'il y a une tâche prête ou en cours :
-- sans travail, ce cron ne coûte rien (aucun appel à Claude, aucune requête HTTP).
select cron.unschedule('equipe-ia') where exists (select 1 from cron.job where jobname = 'equipe-ia');
select cron.schedule('equipe-ia', '* * * * *', $$select public.ia_appel()$$);
