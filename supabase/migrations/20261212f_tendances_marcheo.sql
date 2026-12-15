-- Tendances de la semaine recentrées sur Marchéo (12/12) :
--  * les candidats renvoient aussi l'image (couverture) et le type (réel ou publication photo/carrousel),
--    pour que la tâche du lundi puisse regarder chaque vidéo et écarter tout ce qui demande une facecam ;
--  * les publications photo / carrousel sont gardées : elles se refont « avec des photos ».
-- Le classement Marchéo (mode de reproduction, intérêt, modèle de nos réels) est rangé dans social_tendances.stats
-- (jsonb) : pas de nouvelle colonne.

drop function if exists social_prive.tendances_candidats(int, int);
create function social_prive.tendances_candidats(p_jours int default 21, p_limite int default 60)
returns table (compte text, abonnes numeric, lien text, type text, publie timestamptz, likes numeric, coms numeric,
               engagement numeric, surperf numeric, legende text, img text)
language sql stable set search_path = public as $$
  with p as (
    select v.cle compte, (v.profil ->> 'abonnes')::numeric abonnes, x ->> 'lien' lien, x ->> 'type' type,
           (x ->> 't')::timestamptz publie, coalesce((x ->> 'likes')::numeric, 0) likes, coalesce((x ->> 'coms')::numeric, 0) coms,
           x ->> 'leg' legende, x ->> 'img' img
      from public.social_veille v, jsonb_array_elements(coalesce(v.publications, '[]'::jsonb)) x
     where v.actif and v.plateforme = 'instagram' and v.profil ? 'abonnes'
       and lower(v.cle) not in ('marcheo.fr', 'mimsprimeur')
  ), m as (
    select compte, percentile_cont(0.5) within group (order by likes + 3 * coms) med from p group by compte
  )
  select p.compte, p.abonnes, p.lien, p.type, p.publie, p.likes, p.coms,
         round((p.likes + 3 * p.coms) / nullif(p.abonnes, 0) * 100, 2) engagement,
         round(((p.likes + 3 * p.coms) / greatest(m.med, 1))::numeric, 2) surperf, left(p.legende, 400), p.img
    from p join m using (compte)
   where p.publie > now() - make_interval(days => p_jours)
     and not exists (select 1 from public.social_tendances t where t.lien = p.lien)
   order by (p.likes + 3 * p.coms) / greatest(m.med, 1) desc, p.likes desc
   limit p_limite;
$$;
revoke all on function social_prive.tendances_candidats(int, int) from public, anon, authenticated;
