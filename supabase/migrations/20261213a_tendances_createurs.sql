-- Tendances : deux sources séparées (demande de Paul, 13/12/2026).
--  • social_veille.type = 'createur' : comptes qui donnent des conseils aux commerçants et patrons de TPE
--    (Marvin Ndiaye, Alex Hormozi, Philippe Etchebest…). Leurs vidéos vont dans la section
--    « Comptes conseils » de l'onglet Tendances (social_tendances.source = 'createurs').
--  • les autres comptes (commerçants de bouche, type 'niche') restent la source des tendances normales.

create or replace function social_prive.tendances_source(p_createurs boolean, p_jours int, p_limite int)
returns table(compte text, abonnes numeric, lien text, type text, publie timestamptz, likes numeric, coms numeric,
              engagement numeric, surperf numeric, legende text, img text)
language sql stable set search_path = public as $$
  with p as (
    select v.cle compte, (v.profil ->> 'abonnes')::numeric abonnes, x ->> 'lien' lien, x ->> 'type' type,
           (x ->> 't')::timestamptz publie, coalesce((x ->> 'likes')::numeric, 0) likes, coalesce((x ->> 'coms')::numeric, 0) coms,
           x ->> 'leg' legende, x ->> 'img' img
      from public.social_veille v, jsonb_array_elements(coalesce(v.publications, '[]'::jsonb)) x
     where v.actif and v.plateforme = 'instagram' and v.profil ? 'abonnes'
       and (v.type = 'createur') = p_createurs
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

create or replace function social_prive.tendances_candidats(p_jours int default 21, p_limite int default 60)
returns table(compte text, abonnes numeric, lien text, type text, publie timestamptz, likes numeric, coms numeric,
              engagement numeric, surperf numeric, legende text, img text)
language sql stable set search_path = public as $$
  select * from social_prive.tendances_source(false, p_jours, p_limite);
$$;

create or replace function social_prive.tendances_createurs(p_jours int default 30, p_limite int default 60)
returns table(compte text, abonnes numeric, lien text, type text, publie timestamptz, likes numeric, coms numeric,
              engagement numeric, surperf numeric, legende text, img text)
language sql stable set search_path = public as $$
  select * from social_prive.tendances_source(true, p_jours, p_limite);
$$;

revoke all on function social_prive.tendances_source(boolean, int, int) from public, anon, authenticated;
revoke all on function social_prive.tendances_candidats(int, int) from public, anon, authenticated;
revoke all on function social_prive.tendances_createurs(int, int) from public, anon, authenticated;
