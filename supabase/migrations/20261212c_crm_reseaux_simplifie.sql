-- CRM réseaux sociaux, version simplifiée (12/12) :
--  * tendances de la semaine : 10 vidéos de la niche choisies chaque lundi, avec pourquoi ça marche et comment le refaire ;
--  * comptes surveillés pour la veille : les commerçants de bouche les plus suivis parmi ceux qu'on connaît ;
--  * les 3 vidéos YouTube en projets long format, avec leurs chapitres prêts à découper en réels ;
--  * le réel R001 (Saïd) fusionné avec sa version importée de Meta.

alter table public.social_tendances
  add column if not exists semaine date,
  add column if not exists rang int,
  add column if not exists compte text,
  add column if not exists couverture text,
  add column if not exists stats jsonb not null default '{}'::jsonb,
  add column if not exists pourquoi text,
  add column if not exists adaptation text;
create index if not exists social_tendances_semaine on public.social_tendances (semaine desc, rang);

-- Candidats de la semaine : réels récents des comptes surveillés, classés par « sur-performance »
-- (engagement de la publication / engagement habituel du compte). Utilisé par la tâche du lundi.
create or replace function social_prive.tendances_candidats(p_jours int default 21, p_limite int default 40)
returns table (compte text, abonnes numeric, lien text, type text, publie timestamptz, likes numeric, coms numeric,
               engagement numeric, surperf numeric, legende text)
language sql stable set search_path = public as $$
  with p as (
    select v.cle compte, (v.profil ->> 'abonnes')::numeric abonnes, x ->> 'lien' lien, x ->> 'type' type,
           (x ->> 't')::timestamptz publie, coalesce((x ->> 'likes')::numeric, 0) likes, coalesce((x ->> 'coms')::numeric, 0) coms,
           x ->> 'leg' legende
      from public.social_veille v, jsonb_array_elements(coalesce(v.publications, '[]'::jsonb)) x
     where v.actif and v.plateforme = 'instagram' and v.profil ? 'abonnes'
  ), m as (
    select compte, percentile_cont(0.5) within group (order by likes + 3 * coms) med from p group by compte
  )
  select p.compte, p.abonnes, p.lien, p.type, p.publie, p.likes, p.coms,
         round((p.likes + 3 * p.coms) / nullif(p.abonnes, 0) * 100, 2) engagement,
         round((p.likes + 3 * p.coms) / greatest(m.med, 1), 2) surperf, left(p.legende, 300)
    from p join m using (compte)
   where p.publie > now() - make_interval(days => p_jours)
     and not exists (select 1 from public.social_tendances t where t.lien = p.lien)
   order by (p.likes + 3 * p.coms) / greatest(m.med, 1) desc, p.likes desc
   limit p_limite;
$$;
revoke all on function social_prive.tendances_candidats(int, int) from public, anon, authenticated;

-- Comptes surveillés : commerçants de bouche très suivis (relevés par l'outil), sans les médias ni l'immobilier.
insert into public.social_veille (plateforme, cle, type, notes)
select 'instagram', c, 'niche', 'commerçant de bouche très suivi'
  from unnest(array[
    'levergerdepanamebio', 'boulangejctradition', 'fromage_morbier', 'boucheriemolati', 'so.bio_officiel',
    'poissonneriechezchristophe', 'fermentationgenerale', 'boucherie_zagora_pau', 'fromagerie_du_mont_dor', 'tout1fromage44',
    'laboitedufromager', 'ferme_ametzalde', 'boulangerie.lamauvaiseherbe', 'lemondedusaucisson', 'fromagerieduberger',
    'fromagerieemilie', 'lacriee', 'chez_martine_primeur', 'la_calinerie_fromagerie', 'lesnouvellesfermes',
    'pomponboulangerie', 'fromagerielefortdebelleville', 'maisonyvonne.fr', 'bienepicerie', 'benatfromageraffineur',
    'cavevinosapiens', 'fromagerie_deruelle', 'maisonconquet', 'leshallesdetours', 'traiteurauxfinsgourmets',
    'annabellemaine_patisserie', 'lafromageriegoncourt', 'lesvergersdevendee', 'lefournildemonpere', 'brasier.primeurs',
    'levergerdupointdujour', 'coutumecafe', 'boucherie_pantalacci'
  ]) c
on conflict (plateforme, cle) do nothing;

-- R001 (Saïd) : on garde la version importée de Meta (lien, date, couverture) et on y reporte code + statistiques.
do $$
declare v_seed bigint; v_meta bigint; v_stats jsonb;
begin
  select id, stats into v_seed, v_stats from public.social_contenus where code = 'R001' and ig_media_id is null;
  select id into v_meta from public.social_contenus
   where ig_media_id is not null and legende ilike 'Lui, c''est Saïd%' and publie_le::date = date '2026-11-29' limit 1;
  if v_seed is not null and v_meta is not null then
    delete from public.social_contenus where id = v_seed;
    update public.social_contenus set code = 'R001', gagnant = true, stats = stats || v_stats, accroche = 'Saïd, boucher corse : inscrit il y a 3 jours'
     where id = v_meta;
    update public.social_contenus set parent_id = v_meta
     where ig_media_id is not null and legende ilike 'Lui, c''est Saïd%' and id <> v_meta;
  end if;
end $$;

-- Les 3 vidéos YouTube en projets long format, chapitres = extraits à tirer.
insert into public.social_projets (titre, type, statut, promesse, cible, lien, fichier, notes, plan)
select * from (values
  ('8 actions concrètes pour vendre plus grâce à internet', 'long_format', 'publie',
   '8 techniques de terrain applicables dès demain matin, sans jargon', 'boucher, boulanger, primeur, fromager',
   'https://www.youtube.com/watch?v=6pzB6mVq1J8', 'https://i.ytimg.com/vi/6pzB6mVq1J8/hqdefault.jpg', 'Publiée le 01/11 sur YouTube (Marchéo). 8 min 30.',
   '[{"titre":"Le constat : vos clients ont changé","accroche":"Commerçant, ton client a changé. Toi, non.","debut":"0:26","fin":"0:55"},
     {"titre":"Votre fiche Google et vos avis","accroche":"Commerçant, ta fiche Google te fait perdre des clients tous les jours.","debut":"0:57","fin":"1:47"},
     {"titre":"Une vraie boutique en ligne","accroche":"Une page Facebook, ce n''est pas une boutique.","debut":"1:47","fin":"2:19"},
     {"titre":"Le click & collect","accroche":"Boucher, ton client veut commander à 22 h. Tu es fermé.","debut":"2:21","fin":"3:17"},
     {"titre":"La livraison","accroche":"La livraison, c''est rentable si tu fais ça.","debut":"3:17","fin":"4:10"},
     {"titre":"Facebook et Instagram, 10 min par jour","accroche":"10 minutes par jour sur Instagram. Pas une de plus.","debut":"4:14","fin":"4:59"},
     {"titre":"Fichier clients et SMS","accroche":"Un SMS, c''est lu dans les 3 minutes. Tes clients l''attendent.","debut":"4:59","fin":"5:34"},
     {"titre":"Augmenter le panier moyen","accroche":"Primeur, +4 € par panier sans augmenter tes prix.","debut":"5:34","fin":"6:36"},
     {"titre":"Les précommandes de fin d''année","accroche":"Noël : prends les commandes maintenant, pas le 23.","debut":"6:37","fin":"7:12"},
     {"titre":"« Je n''ai pas le temps »","accroche":"« Je n''ai pas le temps. » Moi non plus, j''étais primeur.","debut":"7:33","fin":"8:06"}]'::jsonb),
  ('Quoi filmer en boutique pour que vos clients réagissent (et commandent)', 'long_format', 'publie',
   'Savoir quoi filmer demain matin avec son téléphone pour faire réagir et commander', 'commerçants de bouche',
   'https://www.youtube.com/watch?v=WZfmjqYi9tQ', 'https://i.ytimg.com/vi/WZfmjqYi9tQ/hqdefault.jpg', 'Publiée le 03/11 sur YouTube (Marchéo). 6 min 30.',
   '[{"titre":"Le constat","accroche":"Tu postes et personne ne like ? Ce n''est pas toi, c''est ce que tu filmes.","debut":"0:26","fin":"0:55"},
     {"titre":"L''arrivage","accroche":"Filme ton arrivage. C''est ta meilleure vidéo de la semaine.","debut":"0:55","fin":"1:27"},
     {"titre":"Vos mains","accroche":"Tes mains vendent mieux que ton visage.","debut":"1:27","fin":"2:00"},
     {"titre":"Le produit inconnu","accroche":"Le produit que tes clients ne connaissent pas, c''est celui qu''il faut filmer.","debut":"2:00","fin":"2:33"},
     {"titre":"La rupture","accroche":"« Plus que 3. » La vidéo qui fait venir les clients avant midi.","debut":"2:33","fin":"3:02"},
     {"titre":"Vous, avec un conseil","accroche":"Un conseil de 15 secondes vaut mieux qu''une promo.","debut":"3:02","fin":"3:36"},
     {"titre":"Le texte et le bon moment","accroche":"Poste à cette heure-là, pas à une autre.","debut":"3:36","fin":"4:18"},
     {"titre":"Vos produits en photo","accroche":"Ta photo produit, refais-la comme ça.","debut":"4:18","fin":"5:11"},
     {"titre":"Le lien pour commander","accroche":"Ta vidéo marche. Et après ? Ton client clique où ?","debut":"5:11","fin":"5:49"}]'::jsonb),
  ('Comment poster un produit qui donne faim (photo, texte, horaires)', 'long_format', 'publie',
   'Poster un produit qui donne faim et fait venir des clients en boutique, avec son téléphone', 'commerçants de bouche',
   'https://www.youtube.com/watch?v=9tV2l0kfLno', 'https://i.ytimg.com/vi/9tV2l0kfLno/hqdefault.jpg', 'Publiée le 03/11 sur YouTube (Marchéo). 5 min.',
   '[{"titre":"Intro : 3 likes sur ton plus beau produit","accroche":"Ton plus beau produit, 3 likes. Le problème, c''est la façon de le montrer.","debut":"0:00","fin":"0:23"},
     {"titre":"La photo (lumière, fond, cadrage, angles, matière)","accroche":"Boucher, ta viande paraît grise ? C''est la lumière.","debut":"0:23","fin":"1:50"},
     {"titre":"La mise en valeur (carrousel, retouches, vidéo, story)","accroche":"Une photo, c''est bien. Trois, c''est une vente.","debut":"1:50","fin":"2:39"},
     {"titre":"Comment en parler (accroche, prix, hashtags locaux)","accroche":"Mets ton prix. Oui, sur Instagram aussi.","debut":"2:39","fin":"3:23"},
     {"titre":"Le bon moment pour publier","accroche":"Poste ton produit à 11 h 30, pas à 15 h.","debut":"3:23","fin":"4:01"},
     {"titre":"À faire / à ne pas faire","accroche":"Les 5 erreurs qui tuent ta photo produit.","debut":"4:01","fin":"4:16"},
     {"titre":"Le lien en bio","accroche":"Ton lien en bio, il mène où ? Vérifie maintenant.","debut":"4:16","fin":"4:42"}]'::jsonb)
) v(titre, type, statut, promesse, cible, lien, fichier, notes, plan)
where not exists (select 1 from public.social_projets p where p.lien = v.lien);
