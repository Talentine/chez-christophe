-- CRM réseaux sociaux : point d'entrée unique de l'admin vers les données de l'outil Marchéo Social.
-- Lecture et actions limitées (liste blanche), réservées aux admins.

create or replace function public.social_crm(p_op text, p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog' as $f$
declare
  cfg jsonb; res jsonb; v_id bigint; v_txt text; ch text[]; v jsonb; debut timestamptz := social_prive.debut_jour();
  ok boolean;
begin
  if not public.social_crm_est_admin() then raise exception 'accès réservé à l''admin'; end if;
  select config into cfg from public.social_outil_config limit 1;
  p := coalesce(p, '{}'::jsonb);

  -- ───────── Tableau de bord ─────────
  if p_op = 'tableau' then
    with j as (
      select created_at, plateforme, action, statut, compte,
             case when plateforme = 'instagram' and action = 'like' and coalesce(note, '') ilike 'LIKE_STORY%' then 'ig_story'
                  when plateforme = 'instagram' and action = 'like' then 'ig_like'
                  when plateforme = 'instagram' and action = 'abonnement' then 'ig_abonnement'
                  when plateforme = 'facebook' and action = 'like' then 'fb_like'
                  when plateforme = 'facebook' and action = 'abonnement' then 'fb_abonnement'
                  when plateforme = 'facebook' and action = 'partage_groupe' then 'fb_partage'
                  when action in ('dm', 'reponse_story') then 'messages'
                  when action = 'commentaire' then 'commentaires'
                  else null end k
        from public.social_journal
       where created_at > now() - interval '31 days' and statut in ('fait', 'ok', 'envoye')
    )
    select jsonb_build_object(
      'kpi', (select jsonb_object_agg(q.k, jsonb_build_object('auj', q.auj, 'j7', q.j7, 'j30', q.j30, 'comptes7', q.comptes7)) from (
                 select k, count(*) filter (where created_at >= debut) auj,
                        count(*) filter (where created_at > now() - interval '7 days') j7,
                        count(*) j30,
                        count(distinct compte) filter (where created_at > now() - interval '7 days') comptes7
                   from j where k is not null group by k) q),
      'serie', (select coalesce(jsonb_agg(z order by z.jour), '[]'::jsonb) from (
                  select to_char(d, 'YYYY-MM-DD') jour,
                         (select jsonb_object_agg(k, n) from (select k, count(*) n from j
                            where k is not null and (created_at at time zone 'Europe/Paris')::date = d::date group by k) q) n
                    from generate_series((now() at time zone 'Europe/Paris')::date - 13, (now() at time zone 'Europe/Paris')::date, interval '1 day') d) z),
      'abonnes', jsonb_build_object(
          'total_releves', (select count(*) from public.social_abonnes),
          'j7', (select count(*) from public.social_abonnes where vu_le > now() - interval '7 days' and not premier_releve),
          'auj', (select count(*) from public.social_abonnes where vu_le >= debut and not premier_releve),
          'serie', (select coalesce(jsonb_agg(jsonb_build_object('jour', jour, 'n', n) order by jour), '[]'::jsonb) from (
              select to_char((vu_le at time zone 'Europe/Paris')::date, 'YYYY-MM-DD') jour, count(*) n from public.social_abonnes
               where vu_le > now() - interval '14 days' and not premier_releve group by 1) a)),
      'a_valider', (select count(*) from public.social_textes where statut = 'a_valider'),
      'alertes', (select count(*) from public.social_alertes where traitee_le is null and coalesce(statut, '') not in ('traitee', 'ignoree')),
      'blocages7', (select count(*) from public.social_journal where statut = 'blocage' and created_at > now() - interval '7 days'),
      'dernier_passage', (select jsonb_build_object('le', d.created_at, 'niveau', d.niveau, 'detail', d.detail)
                            from public.social_outil_diag d where d.etape = 'passage' order by d.created_at desc limit 1),
      'passages_auj', (select count(*) from public.social_outil_diag d where d.etape = 'passage' and d.created_at >= debut),
      'plan', social_prive.plan(cfg),
      'suivis', jsonb_build_object(
          'instagram', (select count(*) from public.social_cibles where plateforme = 'instagram' and statut in ('suivi', 'deja_suivi')),
          'facebook', (select count(*) from public.social_cibles where plateforme = 'facebook' and statut in ('suivi', 'deja_suivi')),
          'a_suivre', (select count(*) from public.social_cibles where statut = 'a_suivre')),
      'groupes', jsonb_build_object(
          'autorises', (select count(*) from public.social_groupes where partage = 'autorise'),
          'total', (select count(*) from public.social_groupes)),
      'contenus', jsonb_build_object(
          'total', (select count(*) from public.social_contenus),
          'publies30', (select count(*) from public.social_contenus where publie_le > now() - interval '30 days'),
          'vues30', (select coalesce(sum((stats ->> 'vues')::numeric), 0) from public.social_contenus where publie_le > now() - interval '30 days'),
          'programmes', (select count(*) from public.social_contenus where statut = 'programme'),
          'pipeline', (select coalesce(jsonb_object_agg(statut, n), '{}'::jsonb) from (select statut, count(*) n from public.social_contenus group by 1) s)),
      'silence', cfg -> 'silence'
    ) into res;
    return res;

  -- ───────── Réglages de l'outil ─────────
  elsif p_op = 'reglages' then
    return jsonb_build_object(
      'types', (select jsonb_object_agg(e.k, jsonb_strip_nulls(jsonb_build_object('nom', e.x ->> 'nom', 'plat', e.x ->> 'plat', 'actif', (e.x ->> 'actif')::boolean,
                   'plafond', e.x -> 'plafond', 'parPassage', e.x -> 'parPassage', 'desHeure', e.x ->> 'desHeure', 'journal', e.x ->> 'journal')))
                  from jsonb_each(coalesce(cfg -> 'types', '{}'::jsonb)) e(k, x)),
      'actif', cfg -> 'actif', 'plafonds', cfg -> 'plafonds', 'parPassage', cfg -> 'parPassage', 'creneaux', cfg -> 'creneaux',
      'debut', cfg -> 'debut', 'finAvant', cfg -> 'finAvant', 'pause', cfg -> 'pause', 'grosSoir', cfg -> 'grosSoir', 'storiesSoir', cfg -> 'storiesSoir',
      'soir', cfg -> 'soir', 'partage', cfg -> 'partage', 'conseil', cfg -> 'conseil', 'silence', cfg -> 'silence', 'fbLike', cfg -> 'fbLike',
      'plan', social_prive.plan(cfg),
      'sauvegardes', (select coalesce(jsonb_agg(s.sauve_le order by s.sauve_le desc), '[]'::jsonb) from (select sauve_le from public.social_outil_config_sauvegarde order by sauve_le desc limit 10) s));

  elsif p_op = 'reglage' then
    select array_agg(x) into ch from jsonb_array_elements_text(p -> 'chemin') x;
    v := p -> 'valeur';
    ok := ch is not null and (
         (array_length(ch, 1) = 3 and ch[1] = 'types' and cfg -> 'types' ? ch[2] and ch[3] in ('actif', 'plafond', 'parPassage', 'desHeure'))
      or (array_length(ch, 1) = 2 and ch[1] in ('actif', 'plafonds', 'parPassage') and ch[2] ~ '^[a-z_]+$')
      or (array_length(ch, 1) = 2 and ch[1] in ('partage', 'conseil', 'grosSoir', 'storiesSoir', 'soir', 'fbLike') and ch[2] ~ '^[A-Za-z]+$')
      or (array_length(ch, 1) = 4 and ch[1] = 'grosSoir' and ch[2] = 'types' and ch[4] in ('avant', 'plafond', 'parPassage'))
      or (array_length(ch, 1) = 1 and ch[1] in ('pause', 'finAvant', 'debut', 'creneaux')));
    if not ok then raise exception 'réglage non autorisé : %', array_to_string(ch, '.'); end if;
    if jsonb_typeof(v) not in ('number', 'boolean', 'string', 'array', 'object') then raise exception 'valeur invalide'; end if;
    insert into public.social_outil_config_sauvegarde (sauve_le, config) values (now(), cfg);
    update public.social_outil_config set config = jsonb_set(config, ch, v, true);
    return jsonb_build_object('ok', true);

  elsif p_op = 'restaurer' then
    select config into v from public.social_outil_config_sauvegarde where sauve_le = (p ->> 'le')::timestamptz;
    if v is null then raise exception 'sauvegarde introuvable'; end if;
    insert into public.social_outil_config_sauvegarde (sauve_le, config) values (now(), cfg);
    update public.social_outil_config set config = v;
    return jsonb_build_object('ok', true);

  -- ───────── Comptes (commerçants suivis sur Instagram et Facebook) ─────────
  elsif p_op = 'comptes' then
    v_txt := lower(coalesce(p ->> 'q', ''));
    with jj as (
      select j.plateforme,
             case when j.plateforme = 'instagram' then social_prive.cle_compte(j.compte) else lower(regexp_replace(coalesce(j.lien, ''), '/+$', '')) end k,
             count(*) filter (where j.action = 'like' and coalesce(j.note, '') not ilike 'LIKE_STORY%' and j.created_at > now() - interval '7 days') likes7,
             count(*) filter (where j.action = 'like' and coalesce(j.note, '') ilike 'LIKE_STORY%' and j.created_at > now() - interval '7 days') stories7,
             count(*) actions, max(j.created_at) dernier,
             (array_agg(j.action order by j.created_at desc))[1] derniere_action
        from public.social_journal j
       where j.statut in ('fait', 'ok', 'envoye')
       group by 1, 2
    ), z as (
      select c.id, c.plateforme, c.cle, c.nom, c.metier, c.ville, c.statut, c.source, c.priorite, c.note, c.created_at,
             x.profil ->> 'abonnes' abonnes, (x.connaissances is not null and x.connaissances <> '{}'::jsonb) fiche,
             a.likes7, a.stories7, a.actions, a.dernier, a.derniere_action,
             f.statut fil, f.a_lire,
             exists (select 1 from public.social_abonnes s where s.cle = c.cle) nous_suit
        from public.social_cibles c
        left join public.social_contexte x on x.plateforme = c.plateforme and x.cle = c.cle
        left join jj a on a.plateforme = c.plateforme
                      and a.k = case when c.plateforme = 'instagram' then c.cle else lower(regexp_replace(c.cle, '/+$', '')) end
        left join lateral (select f.statut, f.a_lire from public.social_fils f where f.plateforme = c.plateforme and f.compte = c.cle order by f.maj desc limit 1) f on true
       where (coalesce(p ->> 'plateforme', '') = '' or c.plateforme = p ->> 'plateforme')
         and (coalesce(p ->> 'statut', '') = '' or c.statut = p ->> 'statut')
         and (v_txt = '' or lower(c.cle || ' ' || coalesce(c.nom, '') || ' ' || coalesce(c.metier, '') || ' ' || coalesce(c.ville, '')) like '%' || v_txt || '%')
       order by a.dernier desc nulls last
       limit least(coalesce((p ->> 'limite')::int, 200), 1000))
    select jsonb_build_object('lignes', coalesce(jsonb_agg(z order by z.dernier desc nulls last), '[]'::jsonb)) into res from z;
    return coalesce(res, jsonb_build_object('lignes', '[]'::jsonb));

  elsif p_op = 'compte' then
    select to_jsonb(c) into v from public.social_cibles c where c.id = (p ->> 'id')::bigint;
    if v is null then raise exception 'compte introuvable'; end if;
    return jsonb_build_object(
      'cible', v,
      'contexte', (select jsonb_build_object('profil', x.profil, 'connaissances', x.connaissances, 'publications', x.publications, 'stories', x.stories,
                     'maj_profil', x.maj_profil, 'maj_stories', x.maj_stories)
                     from public.social_contexte x where x.plateforme = (v ->> 'plateforme') and x.cle = (v ->> 'cle')),
      'journal', (select coalesce(jsonb_agg(jsonb_build_object('le', j.created_at, 'action', j.action, 'statut', j.statut, 'texte', left(j.texte, 600), 'note', left(j.note, 160), 'lien', j.lien) order by j.created_at desc), '[]'::jsonb)
                    from (select * from public.social_journal j
                           where j.plateforme = (v ->> 'plateforme')
                             and (social_prive.cle_compte(j.compte) = (v ->> 'cle') or lower(regexp_replace(coalesce(j.lien, ''), '/+$', '')) = lower(regexp_replace((v ->> 'cle'), '/+$', '')))
                           order by j.created_at desc limit 80) j),
      'fils', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'statut', f.statut, 'raison', f.raison, 'apercu', f.apercu, 'messages', f.messages, 'maj', f.maj)), '[]'::jsonb)
                 from public.social_fils f where f.plateforme = (v ->> 'plateforme') and f.compte = (v ->> 'cle')),
      'textes', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'genre', t.genre, 'statut', t.statut, 'texte', t.texte, 'cree_le', t.cree_le, 'decision', t.decision) order by t.id desc), '[]'::jsonb)
                   from public.social_textes t where social_prive.cle_compte(t.compte) = (v ->> 'cle')));

  elsif p_op = 'cible_maj' then
    update public.social_cibles set
      priorite = coalesce((p ->> 'priorite')::int, priorite),
      statut = case when p ->> 'statut' in ('a_suivre', 'suivi', 'deja_suivi', 'ecarte') then p ->> 'statut' else statut end,
      note = case when p ? 'note' then left(p ->> 'note', 2000) else note end,
      updated_at = now()
     where id = (p ->> 'id')::bigint;
    return jsonb_build_object('ok', found);

  elsif p_op = 'cible_ajouter' then
    insert into public.social_cibles (plateforme, cle, nom, metier, ville, statut, source, priorite, note)
    values (coalesce(p ->> 'plateforme', 'instagram'),
            case when coalesce(p ->> 'plateforme', 'instagram') = 'instagram' then social_prive.cle_compte(p ->> 'cle') else p ->> 'cle' end,
            p ->> 'nom', p ->> 'metier', p ->> 'ville', 'a_suivre', 'admin (Paul)', coalesce((p ->> 'priorite')::int, 5), p ->> 'note')
    on conflict (plateforme, cle) do update set priorite = greatest(public.social_cibles.priorite, excluded.priorite), note = coalesce(excluded.note, public.social_cibles.note), updated_at = now()
    returning id into v_id;
    return jsonb_build_object('ok', true, 'id', v_id);

  -- ───────── Conseils stories à valider ─────────
  elsif p_op = 'conseils' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'compte', t.compte, 'nom', t.nom, 'lien', t.lien, 'statut', t.statut, 'texte', t.texte,
              'images', t.contexte -> 'images', 'stories', t.contexte -> 'stories', 'cree_le', t.cree_le, 'ecrit_le', t.ecrit_le, 'envoye_le', t.envoye_le, 'decision', t.decision)
              order by (t.statut = 'a_valider') desc, t.id desc), '[]'::jsonb)
              from (select * from public.social_textes where genre = 'conseil_stories' and cree_le > now() - interval '10 days' order by id desc limit 60) t);

  elsif p_op = 'conseil_valider' then
    v_id := (p ->> 'id')::bigint;
    update public.social_textes set
      texte = case when coalesce(p ->> 'texte', '') <> '' then jsonb_build_array(left(p ->> 'texte', 1000)) else texte end,
      statut = 'pret', ecrit_le = now(), decision = 'validé par Paul dans l''admin'
     where id = v_id and genre = 'conseil_stories' and statut in ('a_valider', 'refuse');
    if not found then raise exception 'conseil introuvable ou déjà traité'; end if;
    update public.social_alertes set traitee_le = now(), statut = 'traitee' where cle = 'conseil_valider:' || v_id;
    return jsonb_build_object('ok', true);

  elsif p_op = 'conseil_refuser' then
    v_id := (p ->> 'id')::bigint;
    update public.social_textes set statut = 'refuse', decision = coalesce(nullif(p ->> 'raison', ''), 'refusé par Paul')
     where id = v_id and genre = 'conseil_stories' and statut in ('a_valider', 'pret');
    update public.social_alertes set traitee_le = now(), statut = 'traitee' where cle = 'conseil_valider:' || v_id;
    return jsonb_build_object('ok', true);

  -- ───────── Conversations, alertes, journal ─────────
  elsif p_op = 'fils' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'plateforme', f.plateforme, 'nom', f.nom, 'compte', f.compte, 'statut', f.statut, 'raison', f.raison,
              'apercu', f.apercu, 'sens', f.sens, 'a_lire', f.a_lire, 'etape', f.etape, 'maj', f.maj, 'messages', f.messages) order by f.maj desc), '[]'::jsonb)
              from (select * from public.social_fils order by maj desc limit 150) f);

  elsif p_op = 'alertes' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'genre', a.genre, 'texte', a.texte, 'compte', a.compte, 'nom', a.nom, 'lien', a.lien,
              'plateforme', a.plateforme, 'cree_le', a.cree_le, 'traitee_le', a.traitee_le) order by a.cree_le desc), '[]'::jsonb)
              from (select * from public.social_alertes
                     where (coalesce((p ->> 'toutes')::boolean, false) or traitee_le is null)
                     order by cree_le desc limit 150) a);

  elsif p_op = 'alerte_traiter' then
    update public.social_alertes set traitee_le = now(), statut = 'traitee' where id = (p ->> 'id')::bigint;
    return jsonb_build_object('ok', true);

  elsif p_op = 'journal' then
    return (select coalesce(jsonb_agg(jsonb_build_object('le', j.created_at, 'plateforme', j.plateforme, 'compte', j.compte, 'nom', j.nom_commerce, 'action', j.action,
              'statut', j.statut, 'texte', left(j.texte, 300), 'note', left(j.note, 160), 'lien', j.lien) order by j.created_at desc), '[]'::jsonb)
              from (select * from public.social_journal j
                     where (coalesce(p ->> 'plateforme', '') = '' or j.plateforme = p ->> 'plateforme')
                       and (coalesce(p ->> 'action', '') = '' or j.action = p ->> 'action')
                     order by j.created_at desc limit least(coalesce((p ->> 'limite')::int, 200), 500)) j);

  elsif p_op = 'diag' then
    return (select coalesce(jsonb_agg(jsonb_build_object('le', d.created_at, 'niveau', d.niveau, 'etape', d.etape, 'detail', d.detail) order by d.created_at desc), '[]'::jsonb)
              from (select * from public.social_outil_diag where niveau in ('alerte', 'erreur') or etape = 'passage' order by created_at desc limit 80) d);

  -- ───────── Groupes Facebook ─────────
  elsif p_op = 'groupes' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'cle', g.cle, 'nom', g.nom, 'theme', g.theme, 'membres', g.membres, 'partage', g.partage,
              'avis', g.avis, 'validation_admin', g.validation_admin, 'dernier_partage_le', g.dernier_partage_le,
              'partages', (select count(*) from public.social_textes t where t.genre = 'partage_groupe' and (t.contexte ->> 'groupe_id')::bigint = g.id and t.statut = 'envoye'),
              'echecs', (select count(*) from public.social_textes t where t.genre = 'partage_groupe' and (t.contexte ->> 'groupe_id')::bigint = g.id and t.statut = 'echec'))
              order by (g.partage = 'autorise') desc, g.dernier_partage_le desc nulls last), '[]'::jsonb)
              from public.social_groupes g where g.plateforme = 'facebook');

  elsif p_op = 'groupe_maj' then
    if p ->> 'partage' not in ('autorise', 'interdit', 'a_juger', 'impossible') then raise exception 'statut de groupe invalide'; end if;
    update public.social_groupes set partage = p ->> 'partage', avis_source = 'admin (Paul)', maj = now() where id = (p ->> 'id')::bigint;
    return jsonb_build_object('ok', found);

  -- ───────── Statistiques des contenus ─────────
  elsif p_op = 'scores' then
    -- score sur 100 : percentiles pondérés (vues .25, portée .10, likes .15, commentaires .15, partages .15, enregistrements .15, abonnés .05)
    with s as (
      select id,
             percent_rank() over (order by coalesce((stats ->> 'vues')::numeric, 0)) pv,
             percent_rank() over (order by coalesce((stats ->> 'portee')::numeric, 0)) pp,
             percent_rank() over (order by coalesce((stats ->> 'likes')::numeric, 0)) pl,
             percent_rank() over (order by coalesce((stats ->> 'commentaires')::numeric, 0)) pc,
             percent_rank() over (order by coalesce((stats ->> 'partages')::numeric, 0)) ps,
             percent_rank() over (order by coalesce((stats ->> 'enregistrements')::numeric, 0)) pe,
             percent_rank() over (order by coalesce((stats ->> 'abonnes')::numeric, 0)) pa
        from public.social_contenus where stats <> '{}'::jsonb)
    update public.social_contenus c set score = round((100 * (.25 * pv + .10 * pp + .15 * pl + .15 * pc + .15 * ps + .15 * pe + .05 * pa))::numeric, 1)
      from s where s.id = c.id;
    get diagnostics v_id = row_count;
    return jsonb_build_object('ok', true, 'notes', v_id);

  -- ───────── Connexion Meta ─────────
  elsif p_op = 'connexion' then
    return (select jsonb_build_object('jeton', m.jeton is not null, 'jeton_fin', case when m.jeton is not null then '…' || right(m.jeton, 4) end,
              'ig_user_id', m.ig_user_id, 'page_id', m.page_id, 'statut', m.statut, 'detail', m.detail, 'expire_le', m.expire_le,
              'derniere_synchro', m.derniere_synchro, 'maj', m.maj,
              'extension', (select jsonb_build_object('version', e.valeur ->> 'v', 'vue_le', e.maj) from public.social_outil_etat e where e.cle = 'version'))
              from public.social_meta_connexion m where m.id = 1);

  elsif p_op = 'connexion_jeton' then
    if coalesce(p ->> 'jeton', '') !~ '^EA[A-Za-z0-9]{20,}$' then raise exception 'jeton Meta invalide (il commence par EA…)'; end if;
    update public.social_meta_connexion set jeton = p ->> 'jeton', statut = 'a_verifier', detail = '{}'::jsonb,
      ig_user_id = coalesce(nullif(p ->> 'ig_user_id', ''), ig_user_id), page_id = coalesce(nullif(p ->> 'page_id', ''), page_id), maj = now()
     where id = 1;
    return jsonb_build_object('ok', true);

  elsif p_op = 'connexion_oublier' then
    update public.social_meta_connexion set jeton = null, statut = 'non_connecte', detail = '{}'::jsonb, expire_le = null, maj = now() where id = 1;
    return jsonb_build_object('ok', true);

  else
    raise exception 'opération inconnue : %', p_op;
  end if;
end $f$;

revoke all on function public.social_crm(text, jsonb) from public, anon;
grant execute on function public.social_crm(text, jsonb) to authenticated;
