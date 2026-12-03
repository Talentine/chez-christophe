-- ============================================================
-- Poissonneries : préparation des poissons, ouverture des huîtres,
-- plateaux de fruits de mer composés (inspiré de L'Atelier des Poissonniers).
--
-- • options_poissonnerie_defaut() : options proposées par défaut selon le produit
-- • trigger catalogue : appliqué automatiquement à chaque nouvelle ligne
--   d'une poissonnerie (et quand un poisson passe en « pièce pesée »),
--   sans jamais écraser des options déjà réglées
-- • nouveau produit « Plateau à composer » (le client compose son plateau)
-- • application aux poissonneries existantes
-- ============================================================

create or replace function public.options_poissonnerie_defaut(p_nom text, p_categorie text, p_pi boolean)
returns jsonb
language plpgsql
immutable
as $$
declare
  n text := lower(coalesce(p_nom, ''));
  cat text := lower(coalesce(p_categorie, ''));
  info_plateau text := 'Préparé le jour même pour une fraîcheur parfaite. Commandez de préférence la veille ; retrait le jour même uniquement.';
  supp_plateau jsonb := '[
    {"label":"Mayonnaise maison","prix":3.5},
    {"label":"Aïoli maison","prix":3.5},
    {"label":"Pain de seigle et beurre demi-sel","prix":3.9},
    {"label":"6 huîtres en plus","prix":9},
    {"label":"6 langoustines en plus","prix":12}
  ]'::jsonb;
begin
  -- ── Plateaux ─────────────────────────────────────────────
  if n = 'plateau à composer' then
    return jsonb_build_object(
      'type', 'plateau',
      'composition_titre', 'La base',
      'composition', jsonb_build_array('Plateau dressé sur glace pilée et algues', 'Citrons, vinaigre à l''échalote'),
      'info', 'Composez votre plateau : ajoutez les produits de votre choix, le prix se met à jour. ' || info_plateau,
      'groupes', jsonb_build_array(
        jsonb_build_object('label', 'Huîtres', 'multiple', true, 'choix', '[
          {"label":"6 fines de claire n°3 ouvertes","prix":9},
          {"label":"6 spéciales n°2 ouvertes","prix":12}]'::jsonb),
        jsonb_build_object('label', 'Crustacés', 'multiple', true, 'choix', '[
          {"label":"6 langoustines cuites","prix":12},
          {"label":"8 crevettes roses cuites","prix":7},
          {"label":"100 g de crevettes grises","prix":4.5},
          {"label":"1/2 tourteau cuit","prix":9},
          {"label":"1/2 homard cuit","prix":25}]'::jsonb),
        jsonb_build_object('label', 'Coquillages', 'multiple', true, 'choix', '[
          {"label":"250 g de bulots cuits","prix":4},
          {"label":"200 g de bigorneaux cuits","prix":4},
          {"label":"6 palourdes","prix":5}]'::jsonb),
        jsonb_build_object('label', 'Accompagnements', 'multiple', true, 'choix', '[
          {"label":"Mayonnaise maison","prix":3.5},
          {"label":"Aïoli maison","prix":3.5},
          {"label":"Pain de seigle et beurre demi-sel","prix":3.9}]'::jsonb)
      ));
  end if;
  if n = 'plateau de fruits de mer' then
    return jsonb_build_object('type', 'plateau', 'personnes', 2, 'info', info_plateau,
      'composition', jsonb_build_array(
        '12 huîtres fines de claire n°3', '6 langoustines cuites', '8 crevettes roses cuites',
        '100 g de crevettes grises', '1/2 tourteau cuit', 'Bulots et bigorneaux',
        'Citrons et vinaigre à l''échalote'),
      'groupes', jsonb_build_array(
        jsonb_build_object('label', 'Huîtres', 'choix', '["Ouvertes par nos soins","Non ouvertes"]'::jsonb),
        jsonb_build_object('label', 'Suppléments', 'multiple', true, 'choix', supp_plateau)));
  end if;
  if n = 'plateau crustacés' then
    return jsonb_build_object('type', 'plateau', 'personnes', 2, 'info', info_plateau,
      'composition', jsonb_build_array(
        '1/2 homard cuit', '1 tourteau cuit', '6 langoustines cuites', '10 crevettes roses cuites',
        '100 g de crevettes grises', 'Mayonnaise maison et citrons'),
      'groupes', jsonb_build_array(
        jsonb_build_object('label', 'Suppléments', 'multiple', true,
          'choix', '[
            {"label":"Aïoli maison","prix":3.5},
            {"label":"Pain de seigle et beurre demi-sel","prix":3.9},
            {"label":"6 langoustines en plus","prix":12},
            {"label":"1/2 homard en plus","prix":25}]'::jsonb)));
  end if;
  if n = 'plateau huîtres' then
    return jsonb_build_object('type', 'plateau', 'personnes', 2, 'info', info_plateau,
      'composition', jsonb_build_array(
        '12 huîtres fines de claire n°3', '12 huîtres spéciales n°2',
        'Citrons et vinaigre à l''échalote'),
      'groupes', jsonb_build_array(
        jsonb_build_object('label', 'Huîtres', 'choix', '["Ouvertes par nos soins","Non ouvertes"]'::jsonb),
        jsonb_build_object('label', 'Suppléments', 'multiple', true, 'choix', '[
          {"label":"Pain de seigle et beurre demi-sel","prix":3.9},
          {"label":"6 huîtres en plus","prix":9},
          {"label":"100 g de crevettes grises","prix":4.5}]'::jsonb)));
  end if;
  if n like 'plateau%' then return null; end if;

  -- ── Huîtres et coquilles ─────────────────────────────────
  if n like 'huître%' or n like 'huitre%' then
    return jsonb_build_object('type', 'preparation',
      'info', 'Huîtres ouvertes : à déguster dans les 3 heures.',
      'groupes', jsonb_build_array(jsonb_build_object('label', 'Ouverture',
        'choix', '["Non ouvertes","Ouvertes par nos soins"]'::jsonb)));
  end if;
  if n like 'coquille%saint%jacques%' or n like 'coquille%st%jacques%' then
    return jsonb_build_object('type', 'preparation',
      'groupes', jsonb_build_array(jsonb_build_object('label', 'Préparation',
        'choix', '["En coquille","Décortiquées (noix et corail)","Noix seules"]'::jsonb)));
  end if;

  -- ── Poissons entiers (vendus à la pièce, pesés au retrait) ──
  if not coalesce(p_pi, false) then return null; end if;
  if n ~ '(pavé|pave|dos |darne|filet|longe|tranche|homard|tourteau|araignée|crabe)' then return null; end if;
  if n like '%raie%' then
    return jsonb_build_object('type', 'preparation',
      'groupes', jsonb_build_array(jsonb_build_object('label', 'Préparation',
        'choix', '["Sans peau, prête à cuire","Avec peau"]'::jsonb)));
  end if;
  if n like '%saumon%' then
    return jsonb_build_object('type', 'preparation',
      'groupes', jsonb_build_array(jsonb_build_object('label', 'Préparation',
        'choix', '["Écaillé et vidé","En pavés","En filets sans peau","Entier, sans préparation"]'::jsonb)));
  end if;
  if n ~ '(sole|turbot|barbue|limande|plie|saint-pierre|saint pierre|st pierre)' then
    return jsonb_build_object('type', 'preparation',
      'groupes', jsonb_build_array(jsonb_build_object('label', 'Préparation',
        'choix', '["Vidé, prêt à cuire","En filets","Entier, sans préparation"]'::jsonb)));
  end if;
  if cat like 'poisson%' or n ~ '(bar|loup|daurade|dorade|pageot|rouget|maquereau|merlan|lieu|cabillaud|sébaste|sebaste|truite|mulet|maigre|sar)' then
    return jsonb_build_object('type', 'preparation',
      'groupes', jsonb_build_array(jsonb_build_object('label', 'Préparation',
        'choix', '["Écaillé et vidé","En filets avec peau","En filets sans peau","En portefeuille","Vidé, non écaillé","Entier, sans préparation"]'::jsonb)));
  end if;
  return null;
end;
$$;

-- Trigger : applique les options par défaut aux lignes des poissonneries
create or replace function public.catalogue_options_poissonnerie()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_nom text;
  v_cat text;
  v_f jsonb;
begin
  if coalesce(new.custom_fields, '{}'::jsonb) ? 'formule' then return new; end if;
  if tg_op = 'UPDATE' and new.poids_indicatif is not distinct from old.poids_indicatif then return new; end if;
  if not exists (select 1 from commercants m where m.id = new.commercant_id and m.business_type = 'poissonnerie') then
    return new;
  end if;
  select coalesce(new.nom_custom, pb.nom), cat.nom into v_nom, v_cat
    from produits_base pb left join categories cat on cat.id = pb.categorie_id
   where pb.id = new.produit_base_id;
  v_f := public.options_poissonnerie_defaut(v_nom, v_cat, new.poids_indicatif);
  if v_f is not null then
    new.custom_fields := coalesce(new.custom_fields, '{}'::jsonb) || jsonb_build_object('formule', v_f);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_catalogue_zz_options_poissonnerie on public.catalogue;
create trigger trg_catalogue_zz_options_poissonnerie
  before insert or update of poids_indicatif on public.catalogue
  for each row execute function public.catalogue_options_poissonnerie();

-- Nouveau produit du catalogue général : « Plateau à composer »
insert into public.produits_base (categorie_id, nom, slug, unite, description, photo_url,
                                  prix_marche_indicatif, tva_pct, actif, global)
select cat.id, 'Plateau à composer', 'plateau-a-composer', 'le plateau',
       'Composez votre plateau de fruits de mer : huîtres, crustacés, coquillages, sauces maison. Le prix se met à jour à chaque ajout.',
       (select photo_url from public.produits_base where slug = 'plateau-de-fruits-de-mer' limit 1),
       5, 5.50, true, true
  from public.categories cat
 where cat.id = 'c18e83f2-287a-464d-a373-bc84c9179e02'
   and not exists (select 1 from public.produits_base where slug = 'plateau-a-composer');

-- Ajout du « Plateau à composer » dans les poissonneries existantes (le trigger pose les options)
insert into public.catalogue (commercant_id, produit_base_id, prix_vente, actif, en_stock, ordre_affichage)
select m.id, pb.id, 5, true, true, 0
  from public.commercants m
  join public.produits_base pb on pb.slug = 'plateau-a-composer'
 where m.business_type = 'poissonnerie'
   and m.supprime_at is null
   and not exists (select 1 from public.catalogue c where c.commercant_id = m.id and c.produit_base_id = pb.id);

-- Options par défaut sur les lignes existantes des poissonneries (sans écraser l'existant)
with cibles as (
  select c.id,
         public.options_poissonnerie_defaut(coalesce(c.nom_custom, pb.nom), cat.nom, c.poids_indicatif) as f
    from public.catalogue c
    join public.produits_base pb on pb.id = c.produit_base_id
    join public.commercants m on m.id = c.commercant_id
    left join public.categories cat on cat.id = pb.categorie_id
   where m.business_type = 'poissonnerie'
     and not (coalesce(c.custom_fields, '{}'::jsonb) ? 'formule')
)
update public.catalogue c
   set custom_fields = coalesce(c.custom_fields, '{}'::jsonb) || jsonb_build_object('formule', t.f)
  from cibles t
 where t.id = c.id and t.f is not null;
