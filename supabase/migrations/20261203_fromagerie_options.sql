-- ============================================================
-- Fromageries : coupe du fromage, plateau de fromages à composer,
-- raclette et fondue « pour X personnes ».
-- Même mécanique que les poissonneries (custom_fields.formule) :
-- options par défaut posées automatiquement, jamais d'écrasement.
-- ============================================================

create or replace function public.options_fromagerie_defaut(p_nom text, p_categorie text, p_unite text, p_pi boolean)
returns jsonb
language plpgsql
immutable
as $$
declare
  n text := lower(coalesce(p_nom, ''));
  cat text := lower(coalesce(p_categorie, ''));
  u text := lower(coalesce(p_unite, ''));
  entier boolean := (u like '%pièce%' or u like '%piece%') and not coalesce(p_pi, false);
  pers text := '[
    {"label":"2 personnes","prix":0},{"label":"4 personnes","prix":%s},
    {"label":"6 personnes","prix":%s},{"label":"8 personnes","prix":%s}]';
begin
  -- ── Paniers ──
  if n = 'plateau de fromages à composer' then
    return jsonb_build_object('type', 'plateau',
      'composition_titre', 'Bon à savoir',
      'composition', jsonb_build_array('Plateau dressé, prêt à servir',
        'Environ 100 g de fromage par personne en fin de repas, 200 g en plat'),
      'info', 'Choisissez vos fromages selon la taille du plateau : s''il en manque, on complète avec nos coups de cœur du moment. À commander la veille.',
      'groupes', jsonb_build_array(
        jsonb_build_object('label', 'Taille du plateau', 'choix', '[
          {"label":"4 personnes · 5 fromages","prix":0},{"label":"6 personnes · 6 fromages","prix":14},
          {"label":"8 personnes · 7 fromages","prix":28},{"label":"10 personnes · 8 fromages","prix":42}]'::jsonb),
        jsonb_build_object('label', 'Vos fromages', 'multiple', true, 'choix', '[
          "Comté 24 mois","Beaufort d''été","Brie de Meaux","Camembert de Normandie","Saint-Nectaire",
          "Roquefort","Fourme d''Ambert","Sainte-Maure de Touraine","Crottin de Chavignol","Ossau-Iraty","Munster","Mont-d''Or"]'::jsonb),
        jsonb_build_object('label', 'Accompagnements', 'multiple', true, 'choix', '[
          {"label":"Confiture de cerises noires","prix":4.5},{"label":"Cerneaux de noix","prix":3},
          {"label":"Pain aux figues","prix":4.9},{"label":"Raisin frais","prix":3.5}]'::jsonb),
        jsonb_build_object('label', 'Finition', 'multiple', true, 'choix', '["Petite carte avec le nom des fromages"]'::jsonb)));
  end if;
  if n = 'raclette pour votre soirée' then
    return jsonb_build_object('type', 'plateau',
      'composition', jsonb_build_array('Raclette de Savoie tranchée, 200 g par personne'),
      'info', 'Tranchée le jour même. Pour les grandes tablées, commandez la veille.',
      'groupes', jsonb_build_array(
        jsonb_build_object('label', 'Nombre de personnes', 'choix', format(pers, 12, 24, 36)::jsonb),
        jsonb_build_object('label', 'Le fromage', 'choix', '["100 % nature","Moitié nature, moitié fumée","Moitié nature, moitié au poivre"]'::jsonb),
        jsonb_build_object('label', 'Accompagnements', 'multiple', true, 'choix', '[
          {"label":"Assiette de charcuterie (pour 2)","prix":9.5},{"label":"Pommes de terre (1 kg)","prix":3},
          {"label":"Cornichons et petits oignons","prix":3.5}]'::jsonb),
        jsonb_build_object('label', 'Matériel', 'multiple', true, 'choix', '["Prêt de l''appareil à raclette (à rendre sous 48 h)"]'::jsonb)));
  end if;
  if n = 'fondue savoyarde' then
    return jsonb_build_object('type', 'plateau',
      'composition', jsonb_build_array('Mélange Beaufort, Comté et Emmental de Savoie râpé', '200 g par personne, prêt à fondre'),
      'info', 'Râpé le jour même. Pour les grandes tablées, commandez la veille.',
      'groupes', jsonb_build_array(
        jsonb_build_object('label', 'Nombre de personnes', 'choix', format(pers, 14, 28, 42)::jsonb),
        jsonb_build_object('label', 'Accompagnements', 'multiple', true, 'choix', '[
          {"label":"Vin blanc de Savoie (75 cl)","prix":9.5},{"label":"Pain de campagne","prix":3.2},
          {"label":"Mignonnette de kirsch","prix":4}]'::jsonb),
        jsonb_build_object('label', 'Matériel', 'multiple', true, 'choix', '["Prêt du caquelon (à rendre sous 48 h)"]'::jsonb)));
  end if;
  if n like 'plateau%' or entier then return null; end if;

  -- ── Coupe ──
  if n like '%raclette%' then
    return jsonb_build_object('type', 'preparation', 'groupes', jsonb_build_array(jsonb_build_object('label', 'Coupe',
      'choix', '["En tranches pour raclette","En morceau","Moitié tranches, moitié morceau"]'::jsonb)));
  end if;
  if cat = 'pâtes persillées' or n ~ '(roquefort|bleu|fourme|gorgonzola)' then
    return jsonb_build_object('type', 'preparation', 'groupes', jsonb_build_array(jsonb_build_object('label', 'Coupe',
      'choix', '["En morceau","Émietté pour cuisiner"]'::jsonb)));
  end if;
  if (cat in ('pâtes pressées', 'brebis') and n not like '%frais%')
     or n ~ '(comté|comte|beaufort|cantal|ossau|pecorino|tomme|emmental|gruy|abondance|mimolette|salers|laguiole)' then
    return jsonb_build_object('type', 'preparation', 'groupes', jsonb_build_array(jsonb_build_object('label', 'Coupe',
      'choix', '["En morceau","En tranches fines","En tranches épaisses","Râpé"]'::jsonb)));
  end if;
  return null;
end;
$$;

-- Le trigger des poissonneries gère désormais aussi les fromageries
create or replace function public.catalogue_options_poissonnerie()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_type text;
  v_nom text;
  v_cat text;
  v_unite text;
  v_f jsonb;
begin
  if coalesce(new.custom_fields, '{}'::jsonb) ? 'formule' then return new; end if;
  if tg_op = 'UPDATE' and new.poids_indicatif is not distinct from old.poids_indicatif then return new; end if;
  select m.business_type into v_type from commercants m where m.id = new.commercant_id;
  if v_type not in ('poissonnerie', 'fromagerie') then return new; end if;
  select coalesce(new.nom_custom, pb.nom), cat.nom, pb.unite into v_nom, v_cat, v_unite
    from produits_base pb left join categories cat on cat.id = pb.categorie_id
   where pb.id = new.produit_base_id;
  v_f := case v_type
           when 'poissonnerie' then public.options_poissonnerie_defaut(v_nom, v_cat, new.poids_indicatif)
           else public.options_fromagerie_defaut(v_nom, v_cat, v_unite, new.poids_indicatif) end;
  if v_f is not null then
    new.custom_fields := coalesce(new.custom_fields, '{}'::jsonb) || jsonb_build_object('formule', v_f);
  end if;
  return new;
end;
$$;

-- Nouveaux produits du catalogue général des fromageries (rayon Paniers)
insert into public.produits_base (categorie_id, nom, slug, unite, description, photo_url, prix_marche_indicatif, tva_pct, actif, global)
select '228ddce7-bfa8-4163-a45a-ab6417816a38', v.nom, v.slug, v.unite, v.descr,
       (select photo_url from public.produits_base where slug = v.photo or (v.photo = 'beaufort-d-ete' and nom = 'Beaufort d''été' and global) limit 1), v.prix, 5.50, true, true
  from (values
    ('Plateau de fromages à composer', 'plateau-fromages-a-composer', 'le plateau',
     'Choisissez la taille, vos fromages et vos accompagnements : on dresse le plateau pour vous.', 'plateau-aop', 32.00),
    ('Raclette pour votre soirée', 'raclette-soiree', 'pour 2 personnes',
     'Raclette de Savoie tranchée, 200 g par personne, avec ou sans accompagnements.', 'raclette-de-savoie', 12.00)
  ) as v(nom, slug, unite, descr, photo, prix)
 where not exists (select 1 from public.produits_base p where p.slug = v.slug);

-- Ajout dans les fromageries existantes (le trigger pose les options)
insert into public.catalogue (commercant_id, produit_base_id, prix_vente, actif, en_stock, ordre_affichage)
select m.id, pb.id, pb.prix_marche_indicatif, true, true, 0
  from public.commercants m
  join public.produits_base pb on pb.slug in ('plateau-fromages-a-composer', 'raclette-soiree')
 where m.business_type = 'fromagerie'
   and m.supprime_at is null
   and not exists (select 1 from public.catalogue c where c.commercant_id = m.id and c.produit_base_id = pb.id);

-- Coupe par défaut sur les fromages existants (sans écraser l'existant)
with cibles as (
  select c.id,
         public.options_fromagerie_defaut(coalesce(c.nom_custom, pb.nom), cat.nom, pb.unite, c.poids_indicatif) as f
    from public.catalogue c
    join public.produits_base pb on pb.id = c.produit_base_id
    join public.commercants m on m.id = c.commercant_id
    left join public.categories cat on cat.id = pb.categorie_id
   where m.business_type = 'fromagerie'
     and not (coalesce(c.custom_fields, '{}'::jsonb) ? 'formule')
)
update public.catalogue c
   set custom_fields = coalesce(c.custom_fields, '{}'::jsonb) || jsonb_build_object('formule', t.f)
  from cibles t
 where t.id = c.id and t.f is not null;

-- Fondue savoyarde retirée (pas de photo de fondue au catalogue) : désactivée et sortie du rayon
update public.catalogue set actif = false, en_stock = false
 where produit_base_id in (select id from public.produits_base where slug = 'fondue-savoyarde');
update public.produits_base set actif = false, global = false, categorie_id = null where slug = 'fondue-savoyarde';
