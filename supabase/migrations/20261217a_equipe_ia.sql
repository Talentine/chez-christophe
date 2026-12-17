-- Équipe IA de Marchéo (17/12/2026) : un Directeur IA qui répartit le travail entre des agents spécialisés.
--
-- AJOUT PUR. Aucune table, fonction, tâche planifiée ou réglage existant n'est modifié ou supprimé.
-- Les agents existants (extension Marchéo Social, rédaction automatique, Studio réels, publication Meta,
-- prospection, LinkedIn, CRM, surveillance…) sont seulement :
--   - lus, par public.ia_lire (lecture seule, liste fermée de sources) ;
--   - sollicités par leurs files d'entrée habituelles (social_veille, social_cibles, social_contenus en « idée »,
--     crm_taches), et seulement après la validation de Paul (public.ia_executer).
-- Le travail est fait par la fonction Edge « equipe-ia » (clé service), réveillée par le chat et par le cron
-- « equipe-ia » (chaque minute, seulement s'il y a une tâche en attente).

-- ───────────────────────────── Tables ─────────────────────────────
create table if not exists public.ia_agents (
  code text primary key,
  nom text not null,
  genre text not null default 'ia' check (genre in ('ia', 'existant')),
  role text not null,
  specialites text[] not null default '{}',
  consigne text,
  modele text,
  outils text[] not null default '{}',
  sources text[] not null default '{}',
  fiche jsonb not null default '{}',
  actif boolean not null default true,
  ordre integer not null default 100,
  maj timestamptz not null default now()
);
comment on table public.ia_agents is 'Équipe IA : registre des agents. genre ia = agent de l''équipe (consigne, modèle, outils) ; existant = agent ou automatisation déjà en place, décrit sans être modifié (déclencheurs, tables, règles, files d''entrée).';

create table if not exists public.ia_projets (
  id bigint generated always as identity primary key,
  titre text not null,
  demande text not null,
  statut text not null default 'en_cours' check (statut in ('en_cours', 'attente_paul', 'termine', 'arrete', 'echec')),
  budget_usd numeric(8, 2) not null default 2,
  cout_usd numeric(10, 4) not null default 0,
  livrable text,
  blocage text,
  cree_le timestamptz not null default now(),
  maj timestamptz not null default now()
);
comment on table public.ia_projets is 'Équipe IA : une demande de Paul au Directeur IA, son budget, son coût et le livrable final.';

create table if not exists public.ia_taches (
  id bigint generated always as identity primary key,
  projet_id bigint not null references public.ia_projets (id) on delete cascade,
  parent_id bigint references public.ia_taches (id) on delete cascade,
  agent text not null references public.ia_agents (code),
  demandeur text not null,
  genre text not null default 'mission' check (genre in ('mission', 'question', 'verification')),
  titre text not null,
  consigne text not null,
  depend_de bigint[] not null default '{}',
  profondeur integer not null default 0,
  statut text not null default 'prete' check (statut in ('attente', 'prete', 'en_cours', 'attente_sous_taches', 'faite', 'bloquee', 'echec', 'annulee')),
  essais integer not null default 0,
  reprises integer not null default 0,
  notes text,
  resultat text,
  erreur text,
  cout_usd numeric(10, 4) not null default 0,
  verrou_le timestamptz,
  cree_le timestamptz not null default now(),
  fini_le timestamptz
);
create index if not exists ia_taches_statut_idx on public.ia_taches (statut, id);
create index if not exists ia_taches_projet_idx on public.ia_taches (projet_id, id);
create index if not exists ia_taches_parent_idx on public.ia_taches (parent_id);
comment on table public.ia_taches is 'Équipe IA : tâches confiées à un agent (mission, question à un autre agent, vérification), avec dépendances, statut, essais, résultat et coût.';

create table if not exists public.ia_messages (
  id bigint generated always as identity primary key,
  projet_id bigint references public.ia_projets (id) on delete cascade,
  tache_id bigint references public.ia_taches (id) on delete set null,
  de text not null,
  a text,
  genre text not null check (genre in ('chat', 'delegation', 'question', 'reponse', 'resultat', 'verification', 'validation', 'systeme')),
  texte text not null,
  donnees jsonb not null default '{}',
  cree_le timestamptz not null default now()
);
create index if not exists ia_messages_projet_idx on public.ia_messages (projet_id, id);
comment on table public.ia_messages is 'Équipe IA : le chat Paul ↔ Directeur et tous les échanges entre agents (délégations, questions, réponses, résultats, relectures).';

create table if not exists public.ia_memoire (
  id bigint generated always as identity primary key,
  domaine text not null,
  cle text not null,
  contenu text not null,
  agent text,
  source text,
  cree_le timestamptz not null default now(),
  maj timestamptz not null default now(),
  unique (domaine, cle)
);
comment on table public.ia_memoire is 'Équipe IA : mémoire commune (offre, positionnement, règles de Paul, décisions, résultats), partagée par tous les agents.';

create table if not exists public.ia_validations (
  id bigint generated always as identity primary key,
  projet_id bigint references public.ia_projets (id) on delete cascade,
  tache_id bigint references public.ia_taches (id) on delete set null,
  agent text not null,
  type text not null,
  titre text not null,
  details jsonb not null default '{}',
  statut text not null default 'attente' check (statut in ('attente', 'acceptee', 'refusee', 'executee', 'echec', 'a_faire_par_paul')),
  resultat text,
  cree_le timestamptz not null default now(),
  decide_le timestamptz
);
comment on table public.ia_validations is 'Équipe IA : actions proposées par les agents, en attente de la décision de Paul. Rien n''est exécuté sans son accord.';

create table if not exists public.ia_conso (
  id bigint generated always as identity primary key,
  cree_le timestamptz not null default now(),
  jour date not null default ((now() at time zone 'Europe/Paris')::date),
  projet_id bigint references public.ia_projets (id) on delete set null,
  tache_id bigint references public.ia_taches (id) on delete set null,
  agent text,
  modele text,
  entree bigint not null default 0,
  sortie bigint not null default 0,
  cache_ecriture bigint not null default 0,
  cache_lecture bigint not null default 0,
  recherches integer not null default 0,
  cout_usd numeric(10, 4) not null default 0
);
create index if not exists ia_conso_jour_idx on public.ia_conso (jour);
comment on table public.ia_conso is 'Équipe IA : chaque appel à l''API Claude (agent, tâche, jetons, coût estimé).';

create table if not exists public.ia_etat (
  cle text primary key,
  valeur jsonb not null default '{}',
  maj timestamptz not null default now()
);
comment on table public.ia_etat is 'Équipe IA : réglages (plafonds) et verrou du moteur.';

insert into public.ia_etat (cle, valeur) values
  ('reglages', jsonb_build_object(
    'plafond_jour_usd', 2, 'plafond_mois_usd', 40,
    'plafond_api_total_mois_usd', 90,
    'budget_projet_usd', 2, 'taches_max_projet', 25, 'profondeur_max', 3, 'essais_max', 3))
on conflict (cle) do nothing;

-- ───────────────────────────── Sécurité ─────────────────────────────
-- Lecture réservée à l'admin (page « Équipe IA »). Aucune écriture depuis le navigateur :
-- tout passe par la fonction Edge equipe-ia (clé service) qui vérifie le rôle admin.
do $$
declare t text;
begin
  foreach t in array array['ia_agents', 'ia_projets', 'ia_taches', 'ia_messages', 'ia_memoire', 'ia_validations', 'ia_conso', 'ia_etat'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_lecture', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.social_crm_est_admin())', t || '_admin_lecture', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ───────────────────────────── Moteur ─────────────────────────────
-- Secret partagé entre le cron et la fonction Edge (dans le coffre Supabase, jamais dans le dépôt).
create or replace function public.ia_secret()
returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'equipe_ia_secret' limit 1;
$$;

-- Verrou anti-chevauchement des passages (libéré seul au bout de 4 minutes).
create or replace function public.ia_verrou(p_prendre boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare v timestamptz;
begin
  if not p_prendre then delete from public.ia_etat where cle = 'verrou'; return true; end if;
  select (valeur->>'depuis')::timestamptz into v from public.ia_etat where cle = 'verrou';
  if v is not null and v > now() - interval '4 minutes' then return false; end if;
  insert into public.ia_etat (cle, valeur) values ('verrou', jsonb_build_object('depuis', now()))
  on conflict (cle) do update set valeur = excluded.valeur, maj = now();
  return true;
end $$;

-- Dépenses du jour et du mois (équipe IA + rédaction automatique existante) et réglages.
create or replace function public.ia_budget()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'jour', coalesce((select sum(cout_usd) from public.ia_conso where jour = (now() at time zone 'Europe/Paris')::date), 0),
    'mois', coalesce((select sum(cout_usd) from public.ia_conso where date_trunc('month', jour) = date_trunc('month', (now() at time zone 'Europe/Paris')::date)), 0),
    'redaction_mois', coalesce((select sum(cout_usd) from public.social_api_conso where date_trunc('month', jour) = date_trunc('month', (now() at time zone 'Europe/Paris')::date)), 0),
    'reglages', coalesce((select valeur from public.ia_etat where cle = 'reglages'), '{}'::jsonb));
$$;

-- Débloque les tâches dont les dépendances ou les sous-tâches sont terminées.
create or replace function public.ia_debloquer(p_projet bigint)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := 0; m integer;
begin
  update public.ia_taches t set statut = 'prete'
  where t.projet_id = p_projet and t.statut = 'attente'
    and not exists (select 1 from public.ia_taches d where d.id = any (t.depend_de)
                    and d.statut not in ('faite', 'echec', 'annulee', 'bloquee'));
  get diagnostics m = row_count; n := n + m;
  update public.ia_taches t set statut = 'prete', reprises = t.reprises + 1
  where t.projet_id = p_projet and t.statut = 'attente_sous_taches'
    and not exists (select 1 from public.ia_taches c where c.parent_id = t.id
                    and c.statut not in ('faite', 'echec', 'annulee', 'bloquee'));
  get diagnostics m = row_count; n := n + m;
  return n;
end $$;

-- Prend la prochaine tâche prête (une seule à la fois, sans doublon) et relance les tâches bloquées en cours.
create or replace function public.ia_prendre_tache()
returns setof public.ia_taches language plpgsql security definer set search_path = public as $$
declare v_max integer := coalesce(((select valeur from public.ia_etat where cle = 'reglages')->>'essais_max')::int, 3);
begin
  update public.ia_taches set
    statut = case when essais >= v_max then 'echec' else 'prete' end,
    erreur = coalesce(erreur, '') || case when essais >= v_max then ' Arrêtée après ' || essais || ' essais sans réponse.' else '' end,
    fini_le = case when essais >= v_max then now() else null end
  where statut = 'en_cours' and verrou_le < now() - interval '4 minutes';
  return query
  update public.ia_taches t set statut = 'en_cours', essais = t.essais + 1, verrou_le = now()
  where t.id = (
    select x.id from public.ia_taches x join public.ia_projets p on p.id = x.projet_id
    where x.statut = 'prete' and p.statut = 'en_cours'
    order by x.profondeur desc, x.id
    for update of x skip locked limit 1)
  returning t.*;
end $$;

-- Cron : réveille la fonction seulement s'il y a du travail.
create or replace function public.ia_appel()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.ia_taches t join public.ia_projets p on p.id = t.projet_id
             where p.statut = 'en_cours' and t.statut in ('prete', 'en_cours')) then
    perform net.http_post(
      url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/equipe-ia',
      body := jsonb_build_object('action', 'traiter'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-equipe-secret', public.ia_secret()),
      timeout_milliseconds := 150000);
  end if;
end $$;

-- ───────────────────────── Lecture des données de Marchéo ─────────────────────────
-- Liste fermée de sources, sans e-mail ni téléphone de clients. Lecture seule.
create or replace function public.ia_lire(p_source text, p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  j integer := least(greatest(coalesce((p->>'jours')::int, 30), 1), 180);
  lim integer := least(greatest(coalesce((p->>'limite')::int, 20), 1), 50);
  r jsonb;
begin
  case p_source
  when 'offre' then
    select jsonb_build_object(
      'formules', (select coalesce(jsonb_agg(jsonb_build_object('nom', nom, 'prix_mensuel_eur', prix_mensuel, 'frais_mise_en_route_eur', frais_acquisition,
                    'livraison', option_livraison, 'empreinte_bancaire', option_empreinte, 'paniers', option_paniers, 'slug', slug) order by prix_mensuel), '[]')
                   from public.plans where actif),
      'memoire', (select coalesce(jsonb_agg(jsonb_build_object('cle', cle, 'contenu', contenu)), '[]') from public.ia_memoire where domaine in ('offre', 'positionnement'))) into r;
  when 'clients' then
    with c as (select * from public.commercants where supprime_at is null and coalesce(is_fixture, false) = false and coalesce(est_demo_ambassadeur, false) = false)
    select jsonb_build_object(
      'boutiques', (select count(*) from c), 'payantes', (select count(*) from c where abonnement_actif),
      'demos', (select count(*) from c where not abonnement_actif),
      'demos_creees_sur_la_periode', (select count(*) from c where created_at > now() - make_interval(days => j)),
      'par_metier', (select jsonb_object_agg(coalesce(business_type, '?'), n) from (select business_type, count(*) n from c group by 1) x),
      'clients_payants', (select coalesce(jsonb_agg(jsonb_build_object('boutique', nom_boutique, 'ville', ville, 'metier', business_type, 'offre', offre, 'depuis', abonnement_debut)), '[]') from c where abonnement_actif),
      'top_villes', (select jsonb_object_agg(ville, n) from (select ville, count(*) n from c where ville is not null group by 1 order by 2 desc limit 15) x)) into r;
  when 'commandes' then
    select jsonb_build_object('jours', j,
      'par_boutique', (select coalesce(jsonb_agg(x), '[]') from (
        select m.nom_boutique as boutique, m.abonnement_actif as payante, count(*) as commandes, round(sum(o.total_ttc), 2) as total_ttc_eur
        from public.commandes o join public.commercants m on m.id = o.commercant_id
        where o.created_at > now() - make_interval(days => j) and o.annulee_le is null and coalesce(m.is_fixture, false) = false
        group by 1, 2 order by 3 desc limit lim) x)) into r;
  when 'inscriptions' then
    select jsonb_build_object('jours', j,
      'commencees_sans_finir', (select count(*) from public.leads_inscription where created_at > now() - make_interval(days => j)),
      'par_metier', (select jsonb_object_agg(coalesce(business_type, '?'), n) from (select business_type, count(*) n from public.leads_inscription where created_at > now() - make_interval(days => j) group by 1) x),
      'par_offre', (select jsonb_object_agg(coalesce(offre, '?'), n) from (select offre, count(*) n from public.leads_inscription where created_at > now() - make_interval(days => j) group by 1) x)) into r;
  when 'crm' then
    select jsonb_build_object(
      'prospects_a_appeler', (select count(*) from public.crm_prospects),
      'par_metier', (select jsonb_object_agg(coalesce(metier, '?'), n) from (select metier, count(*) n from public.crm_prospects group by 1 order by 2 desc limit 15) x),
      'par_departement', (select jsonb_object_agg(coalesce(departement, '?'), n) from (select departement, count(*) n from public.crm_prospects group by 1 order by 2 desc limit 15) x),
      'resultats_appels', (select jsonb_object_agg(coalesce(resultat, 'pas encore appelé'), n) from (select resultat, count(*) n from public.crm_prospects group by 1) x),
      'taches_ouvertes', (select count(*) from public.crm_taches where fait_at is null),
      'motifs_de_perte', (select jsonb_object_agg(coalesce(motif_perte, '?'), n) from (select motif_perte, count(*) n from public.crm_fiches where perdu_at is not null group by 1 order by 2 desc limit 10) x)) into r;
  when 'prospection_email' then
    select jsonb_build_object(
      'robot_prospects', (select jsonb_object_agg(type || ' / ' || statut, n) from (select type, statut, count(*) n from public.agent_prospects group by 1, 2) x),
      'robot_messages_periode', (select jsonb_object_agg(canal || ' / ' || sens || ' / ' || coalesce(classification, '-'), n) from (select canal, sens, classification, count(*) n from public.prospection_messages where created_at > now() - make_interval(days => j) group by 1, 2, 3) x),
      'campagne_commercants', (select jsonb_object_agg(statut, n) from (select statut, count(*) n from public.campagne_mails_commercants group by 1) x),
      'robot_etat', (select jsonb_object_agg(cle, valeur) from public.prospection_etat)) into r;
  when 'veille_sociale' then
    select jsonb_build_object('jours', least(j, 30),
      'actions', (select jsonb_object_agg(plateforme || ' / ' || action || ' / ' || coalesce(statut, '-'), n) from (select plateforme, action, statut, count(*) n from public.social_journal where created_at > now() - make_interval(days => least(j, 30)) group by 1, 2, 3) x),
      'metiers_touches', (select jsonb_object_agg(coalesce(type_commerce, '?'), n) from (select type_commerce, count(*) n from public.social_journal where created_at > now() - make_interval(days => least(j, 30)) group by 1 order by 2 desc limit 12) x),
      'villes_touchees', (select jsonb_object_agg(ville, n) from (select ville, count(*) n from public.social_journal where ville is not null and created_at > now() - make_interval(days => least(j, 30)) group by 1 order by 2 desc limit 12) x),
      'cibles', (select jsonb_object_agg(statut, n) from (select statut, count(*) n from public.social_cibles group by 1) x),
      'cibles_par_metier', (select jsonb_object_agg(coalesce(metier, '?'), n) from (select metier, count(*) n from public.social_cibles group by 1 order by 2 desc limit 12) x),
      'comptes_en_veille', (select coalesce(jsonb_agg(jsonb_build_object('compte', cle, 'nom', nom, 'type', type)), '[]') from public.social_veille where actif),
      'alertes_ouvertes', (select coalesce(jsonb_agg(x), '[]') from (select genre, plateforme, compte, left(texte, 200) as texte, cree_le from public.social_alertes where traitee_le is null order by cree_le desc limit lim) x)) into r;
  when 'contenus' then
    select jsonb_build_object(
      'par_statut', (select jsonb_object_agg(statut, n) from (select statut, count(*) n from public.social_contenus group by 1) x),
      'meilleurs', (select coalesce(jsonb_agg(x), '[]') from (
        select id, titre, format, accroche, publie_le::date as publie_le, (stats->>'vues')::int as vues, (stats->>'partages')::int as partages, (stats->>'enregistrements')::int as enregistrements
        from public.social_contenus where publie_le > now() - make_interval(days => greatest(j, 90)) and stats ? 'vues'
        order by (stats->>'vues')::int desc nulls last limit lim) x)) into r;
  when 'tendances' then
    select coalesce(jsonb_agg(x), '[]') into r from (
      select semaine, rang, source, compte, titre, pourquoi, adaptation, stats->>'mode' as mode, stats->>'interet' as interet, statut
      from public.social_tendances where semaine = (select max(semaine) from public.social_tendances) order by source nulls first, rang) x;
  when 'linkedin' then
    select jsonb_build_object(
      'file', (select jsonb_object_agg(statut, n) from (select statut, count(*) n from public.linkedin_file group by 1) x),
      'prochains', (select coalesce(jsonb_agg(x), '[]') from (select ordre, theme, left(contenu, 300) as debut from public.linkedin_file where statut = 'a_publier' order by ordre limit 3) x)) into r;
  when 'analytics' then
    select jsonb_build_object('jours', least(j, 90),
      'evenements', (select jsonb_object_agg(event, n) from (select event, count(*) n from public.analytics_events where created_at > now() - make_interval(days => least(j, 90)) group by 1 order by 2 desc limit 20) x),
      'pages', (select jsonb_object_agg(coalesce(page, '?'), n) from (select page, count(*) n from public.analytics_events where created_at > now() - make_interval(days => least(j, 90)) group by 1 order by 2 desc limit 15) x),
      'provenances', (select jsonb_object_agg(coalesce(nullif(split_part(split_part(referrer, '://', 2), '/', 1), ''), 'direct'), n) from (select referrer, count(*) n from public.analytics_events where created_at > now() - make_interval(days => least(j, 90)) group by 1) x),
      'appareils', (select jsonb_object_agg(coalesce(device, '?'), n) from (select device, count(*) n from public.analytics_events where created_at > now() - make_interval(days => least(j, 90)) group by 1) x)) into r;
  when 'revenus' then
    select jsonb_build_object(
      'abonnements_actifs', (select count(*) from public.commercants where abonnement_actif and coalesce(is_fixture, false) = false and supprime_at is null),
      'revenu_mensuel_estime_eur', (select coalesce(sum(pl.prix_mensuel), 0) from public.commercants c join public.plans pl on pl.id = c.plan_id or (c.plan_id is null and pl.slug = c.offre) where c.abonnement_actif and coalesce(c.is_fixture, false) = false and c.supprime_at is null)) into r;
  when 'surveillance' then
    select coalesce(jsonb_agg(x), '[]') into r from (
      select created_at, gravite, boutique, titre, resolu_le from surveillance.journal
      where type = 'alerte' and created_at > now() - make_interval(days => least(j, 60)) order by created_at desc limit lim) x;
  when 'conso_ia' then
    select jsonb_build_object(
      'equipe_ia', (select coalesce(jsonb_agg(x), '[]') from (select jour, round(sum(cout_usd), 3) as usd, count(*) as appels from public.ia_conso where jour > current_date - j group by 1 order by 1 desc) x),
      'redaction_auto', (select coalesce(jsonb_agg(x), '[]') from (select jour, cout_usd as usd, appels from public.social_api_conso where jour > current_date - j order by 1 desc) x)) into r;
  when 'agents' then
    select coalesce(jsonb_agg(jsonb_build_object('code', code, 'nom', nom, 'genre', genre, 'role', role, 'specialites', specialites, 'fiche', fiche) order by ordre), '[]') into r from public.ia_agents where actif;
  when 'memoire' then
    select coalesce(jsonb_agg(jsonb_build_object('domaine', domaine, 'cle', cle, 'contenu', contenu, 'maj', maj) order by domaine, cle), '[]') into r
    from public.ia_memoire where p->>'domaine' is null or domaine = p->>'domaine';
  when 'projets' then
    select coalesce(jsonb_agg(x), '[]') into r from (
      select id, titre, statut, cree_le::date as le, left(livrable, 600) as livrable from public.ia_projets order by id desc limit lim) x;
  else
    r := jsonb_build_object('erreur', 'source inconnue', 'sources', jsonb_build_array('offre', 'clients', 'commandes', 'inscriptions', 'crm', 'prospection_email', 'veille_sociale', 'contenus', 'tendances', 'linkedin', 'analytics', 'revenus', 'surveillance', 'conso_ia', 'agents', 'memoire', 'projets'));
  end case;
  return coalesce(r, '{}'::jsonb);
end $$;

-- ───────────────── Exécution d'une action validée par Paul ─────────────────
-- Seules quatre actions sont branchées, toutes par une file d'entrée existante, qui garde ses propres règles :
--   veille_compte  → social_veille (la veille Meta du matin le lira)
--   cible_sociale  → social_cibles en « a_suivre » (l'extension Marchéo Social le traitera avec ses plafonds)
--   studio_idee    → social_contenus en « idée » (colonne À tourner du Studio)
--   crm_tache      → crm_taches (rappel daté dans le CRM)
-- Tout autre type (publicité, publication, envoi, modification) n'est jamais exécuté ici : il est marqué
-- « à faire par Paul ».
create or replace function public.ia_executer(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.ia_validations; d jsonb; n bigint; plat text;
begin
  select * into v from public.ia_validations where id = p_id for update;
  if v.id is null then return jsonb_build_object('ok', false, 'raison', 'validation introuvable'); end if;
  if v.statut <> 'acceptee' then return jsonb_build_object('ok', false, 'raison', 'pas acceptée'); end if;
  d := v.details;
  plat := lower(coalesce(d->>'plateforme', 'instagram'));
  begin
    case v.type
    when 'veille_compte' then
      insert into public.social_veille (plateforme, cle, nom, type, notes)
      values (plat, lower(trim(both '@' from d->>'compte')), d->>'nom', coalesce(nullif(d->>'type', ''), 'niche'), 'Ajouté par l''équipe IA (validation ' || v.id || ')')
      on conflict (plateforme, cle) do nothing returning id into n;
      update public.ia_validations set statut = 'executee', resultat = case when n is null then 'Compte déjà suivi en veille.' else 'Compte ajouté à la veille.' end where id = v.id;
    when 'cible_sociale' then
      insert into public.social_cibles (plateforme, cle, nom, metier, ville, statut, source, note)
      values (plat, lower(trim(both '@' from d->>'compte')), d->>'nom', d->>'metier', d->>'ville', 'a_suivre', 'equipe_ia', 'Proposé par l''équipe IA (validation ' || v.id || ')')
      on conflict (plateforme, cle) do nothing returning id into n;
      update public.ia_validations set statut = 'executee', resultat = case when n is null then 'Compte déjà dans les cibles.' else 'Compte ajouté aux cibles de l''extension.' end where id = v.id;
    when 'studio_idee' then
      insert into public.social_contenus (titre, format, statut, accroche, notes, tags, source)
      values (left(coalesce(d->>'titre', v.titre), 200), case when d->>'format' in ('reel', 'carrousel', 'post') then d->>'format' else 'reel' end, 'idee',
              d->>'accroche', d->>'notes', array['equipe-ia'], 'equipe_ia')
      returning id into n;
      update public.ia_validations set statut = 'executee', resultat = 'Fiche ' || n || ' créée dans le Studio (À tourner).' where id = v.id;
    when 'crm_tache' then
      insert into public.crm_taches (cle, titre, echeance)
      values (d->>'cle', left(coalesce(d->>'titre', v.titre), 300), coalesce((d->>'echeance')::date, current_date))
      returning 1 into n;
      update public.ia_validations set statut = 'executee', resultat = 'Tâche ajoutée au CRM.' where id = v.id;
    else
      update public.ia_validations set statut = 'a_faire_par_paul', resultat = 'Action non branchée : à faire par Paul.' where id = v.id;
    end case;
  exception when others then
    update public.ia_validations set statut = 'echec', resultat = left(sqlerrm, 300) where id = v.id;
  end;
  return (select jsonb_build_object('ok', statut = 'executee', 'statut', statut, 'resultat', resultat) from public.ia_validations where id = v.id);
end $$;

-- Ces fonctions ne sont appelées que par la fonction Edge (clé service) ou le cron.
do $$
declare f text;
begin
  foreach f in array array['ia_secret()', 'ia_verrou(boolean)', 'ia_budget()', 'ia_debloquer(bigint)', 'ia_prendre_tache()', 'ia_appel()', 'ia_lire(text, jsonb)', 'ia_executer(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
