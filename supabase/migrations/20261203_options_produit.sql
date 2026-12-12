-- ============================================================
-- Options produit (préparations, plateaux composés, suppléments payants)
--
-- Le panier envoie, pour chaque ligne, options = [{ g: "Groupe", c: "Choix" }].
-- Le serveur revérifie chaque option dans catalogue.custom_fields.formule
-- (libellés et prix pris en base, jamais du client), ajoute les suppléments
-- au prix unitaire et écrit les choix dans le nom de la ligne :
--   « Bar sauvage (Écaillé et vidé) », « Plateau Duo (Mayonnaise maison) ».
-- Les lignes sans options ne changent pas.
-- ============================================================

create or replace function public.checkout_create_order(p_client jsonb, p_commande jsonb, p_lignes jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_commercant uuid := (p_client->>'commercant_id')::uuid;
  v_email text := nullif(trim(p_client->>'email'), '');
  v_client_id uuid;
  v_commande_id uuid;
  v_l jsonb;
  v_now timestamptz := now();
  v_type text := coalesce(p_commande->>'type', 'retrait');
  v_pbid uuid;
  v_qte numeric;
  v_unit numeric;
  v_lot_qte int;
  v_lot_prix numeric;
  v_nom text;
  v_unite text;
  v_stock numeric;
  v_tva_base numeric;
  v_pi boolean;
  v_pi_g integer;
  v_pi_kg numeric;
  v_total_ligne numeric;
  v_sous_total numeric := 0;
  v_frais numeric := 0;
  v_total numeric := 0;
  v_computed jsonb := '[]'::jsonb;
  v_offre text;
  v_frais_base numeric;
  v_seuil numeric;
  v_min_liv numeric;
  -- Options produit
  v_cf jsonb;
  v_o jsonb;
  v_supp numeric;
  v_opt_txt text;
  v_op_prix numeric;
  v_op_label text;
begin
  if v_commercant is null or not exists (
    select 1 from commercants c where c.id = v_commercant and c.actif is not false
  ) then
    raise exception 'commercant invalide';
  end if;
  if v_email is null then
    raise exception 'email requis';
  end if;

  if p_lignes is not null then
    for v_l in select * from jsonb_array_elements(p_lignes)
    loop
      v_pbid := (v_l->>'produit_base_id')::uuid;
      v_qte  := coalesce((v_l->>'quantite')::numeric, 0);
      if v_pbid is null then
        raise exception 'produit invalide dans le panier';
      end if;
      if v_qte <= 0 then
        raise exception 'quantité invalide';
      end if;

      select coalesce(nullif(c.prix_vente, 0), pb.prix_marche_indicatif, 0),
             c.prix_lot_qte, c.prix_lot, pb.nom, pb.unite, c.stock_qte, pb.tva_pct,
             c.poids_indicatif, c.poids_piece_g, c.prix_kg, c.custom_fields
        into v_unit, v_lot_qte, v_lot_prix, v_nom, v_unite, v_stock, v_tva_base,
             v_pi, v_pi_g, v_pi_kg, v_cf
      from catalogue c
      join produits_base pb on pb.id = c.produit_base_id
      where c.commercant_id = v_commercant
        and c.produit_base_id = v_pbid
      limit 1;

      if not found then
        raise exception 'produit indisponible (%)', v_pbid;
      end if;

      if v_pi then
        -- Vendu à la pièce : quantité entière
        if v_qte <> trunc(v_qte) then
          raise exception 'Quantité invalide pour % : nombre de pièces entier attendu', v_nom;
        end if;
        v_unite := 'pièce';
        v_lot_qte := null;
        v_lot_prix := null;
      end if;

      if v_stock is not null and v_stock < v_qte then
        raise exception 'Stock insuffisant pour % : il reste % (demandé %)', v_nom, v_stock, v_qte;
      end if;

      -- ── Options choisies : revérifiées dans la fiche du commerçant ──
      v_supp := 0;
      v_opt_txt := null;
      if jsonb_typeof(v_l->'options') = 'array' and jsonb_array_length(v_l->'options') > 0 then
        if jsonb_array_length(v_l->'options') > 30
           or jsonb_typeof(v_cf->'formule'->'groupes') is distinct from 'array' then
          raise exception 'Options indisponibles pour %', v_nom;
        end if;
        for v_o in select * from jsonb_array_elements(v_l->'options')
        loop
          select greatest(coalesce(case when jsonb_typeof(ch) = 'object'
                                        then (ch->>'prix')::numeric end, 0), 0),
                 case when jsonb_typeof(ch) = 'object' then ch->>'label' else ch #>> '{}' end
            into v_op_prix, v_op_label
          from jsonb_array_elements(v_cf->'formule'->'groupes') g,
               jsonb_array_elements(case when jsonb_typeof(g->'choix') = 'array'
                                         then g->'choix' else '[]'::jsonb end) ch
          where g->>'label' = v_o->>'g'
            and (case when jsonb_typeof(ch) = 'object' then ch->>'label' else ch #>> '{}' end) = v_o->>'c'
          limit 1;
          if not found then
            raise exception 'Option indisponible pour % : %', v_nom, coalesce(v_o->>'c', '?');
          end if;
          v_supp := v_supp + v_op_prix;
          v_opt_txt := coalesce(v_opt_txt || ', ', '') || v_op_label;
        end loop;
        v_nom := v_nom || ' (' || v_opt_txt || ')';
        if v_supp > 0 then
          -- Supplément payant : prix unitaire = produit + suppléments, pas d'offre lot
          v_unit := v_unit + v_supp;
          v_lot_qte := null;
          v_lot_prix := null;
        end if;
      end if;

      if v_lot_qte is not null and v_lot_prix is not null and v_lot_qte > 0 and v_qte >= v_lot_qte then
        v_total_ligne := floor(v_qte / v_lot_qte) * v_lot_prix
                       + (v_qte - floor(v_qte / v_lot_qte) * v_lot_qte) * v_unit;
      else
        v_total_ligne := v_unit * v_qte;
      end if;

      v_sous_total := v_sous_total + v_total_ligne;
      v_computed := v_computed || jsonb_build_object(
        'produit_base_id', v_pbid,
        'nom_produit',     v_nom,
        'unite',           v_unite,
        'quantite',        v_qte,
        'prix_unitaire',   v_unit,
        'tva_pct',         public.tva_effective(v_commercant,
                             coalesce(v_tva_base, (v_l->>'tva_pct')::numeric, 5.50)),
        'total_ligne',     v_total_ligne,
        'poids_indicatif', coalesce(v_pi, false),
        'prix_kg',         case when v_pi then v_pi_kg end,
        'poids_estime_g',  case when v_pi then (v_pi_g * v_qte)::int end,
        'total_estime',    case when v_pi then v_total_ligne end
      );
    end loop;
  end if;

  -- Frais de livraison : réglages du commerçant, jamais la valeur envoyée par le client.
  if v_type = 'livraison' then
    select c.offre, c.frais_livraison, c.seuil_livraison_gratuite, c.min_commande_livraison
      into v_offre, v_frais_base, v_seuil, v_min_liv
    from commercants c where c.id = v_commercant;

    if coalesce(v_offre, '') <> 'livraison' then
      raise exception 'La livraison n''est pas proposée par cette boutique';
    end if;
    if coalesce(v_min_liv, 0) > 0 and v_sous_total < v_min_liv then
      raise exception 'Livraison possible dès % € d''achat', v_min_liv;
    end if;

    v_frais := greatest(coalesce(v_frais_base, 0), 0);
    if coalesce(v_seuil, 0) > 0 and v_sous_total >= v_seuil then
      v_frais := 0;
    end if;
  end if;
  v_total := v_sous_total + v_frais;

  select id into v_client_id from clients
   where commercant_id = v_commercant and lower(email) = lower(v_email)
   order by created_at asc limit 1;

  if v_client_id is null then
    insert into clients (commercant_id, email, nom, prenom, telephone,
      sms_marketing_consent, sms_marketing_consent_at,
      email_marketing_consent, email_marketing_consent_at)
    values (v_commercant, v_email,
      p_client->>'nom', p_client->>'prenom', p_client->>'telephone',
      coalesce((p_client->>'sms_marketing_consent')::boolean, false),
      case when (p_client->>'sms_marketing_consent')::boolean
           then coalesce((p_client->>'sms_marketing_consent_at')::timestamptz, v_now) end,
      coalesce((p_client->>'email_marketing_consent')::boolean, false),
      case when (p_client->>'email_marketing_consent')::boolean
           then coalesce((p_client->>'email_marketing_consent_at')::timestamptz, v_now) end)
    returning id into v_client_id;
  else
    update clients set
      sms_marketing_consent    = sms_marketing_consent or coalesce((p_client->>'sms_marketing_consent')::boolean, false),
      sms_marketing_consent_at = coalesce(sms_marketing_consent_at,
                                   case when (p_client->>'sms_marketing_consent')::boolean then v_now end),
      email_marketing_consent    = email_marketing_consent or coalesce((p_client->>'email_marketing_consent')::boolean, false),
      email_marketing_consent_at = coalesce(email_marketing_consent_at,
                                     case when (p_client->>'email_marketing_consent')::boolean then v_now end)
    where id = v_client_id;
  end if;

  insert into commandes (commercant_id, client_id, numero, type, creneau_id,
    date_retrait, retrait_date, statut, sous_total, frais_livraison, total_ttc,
    note_client, adresse_livraison, empreinte_status, cgv_acceptees, cgv_version, cgv_acceptees_at)
  values (v_commercant, v_client_id,
    p_commande->>'numero',
    v_type,
    (p_commande->>'creneau_id')::uuid,
    (p_commande->>'date_retrait')::timestamptz,
    (p_commande->>'retrait_date')::timestamptz,
    coalesce(p_commande->>'statut', 'nouvelle'),
    v_sous_total,
    v_frais,
    v_total,
    p_commande->>'note_client',
    p_commande->>'adresse_livraison',
    coalesce(p_commande->>'empreinte_status', 'none'),
    coalesce((p_commande->>'cgv_acceptees')::boolean, false),
    p_commande->>'cgv_version',
    (p_commande->>'cgv_acceptees_at')::timestamptz)
  returning id into v_commande_id;

  for v_l in select * from jsonb_array_elements(v_computed)
  loop
    insert into commande_lignes (commande_id, produit_base_id, nom_produit, unite,
      quantite, prix_unitaire, tva_pct, total_ligne,
      poids_indicatif, prix_kg, poids_estime_g, total_estime)
    values (v_commande_id,
      (v_l->>'produit_base_id')::uuid,
      v_l->>'nom_produit',
      v_l->>'unite',
      (v_l->>'quantite')::numeric,
      (v_l->>'prix_unitaire')::numeric,
      (v_l->>'tva_pct')::numeric,
      (v_l->>'total_ligne')::numeric,
      (v_l->>'poids_indicatif')::boolean,
      (v_l->>'prix_kg')::numeric,
      (v_l->>'poids_estime_g')::int,
      (v_l->>'total_estime')::numeric);
  end loop;

  return jsonb_build_object(
    'commande_id', v_commande_id,
    'client_id',   v_client_id,
    'sous_total',  v_sous_total,
    'frais_livraison', v_frais,
    'total_ttc',   v_total
  );
end;
$function$;
