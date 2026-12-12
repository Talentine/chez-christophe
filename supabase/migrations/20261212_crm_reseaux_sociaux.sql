-- CRM réseaux sociaux (admin) : studio de création, projets long format, veille, tendances, bibliothèque d'accroches,
-- statistiques des contenus, connexion Meta (Graph API), et accès admin aux données de l'outil Marchéo Social.
-- Tout est réservé aux comptes qui ont le rôle « admin » dans roles_utilisateurs.

create or replace function public.social_crm_est_admin() returns boolean
language sql stable security definer set search_path to 'public', 'pg_catalog' as $f$
  select exists (select 1 from public.roles_utilisateurs ru where ru.user_id = auth.uid() and ru.role = 'admin')
$f$;
revoke all on function public.social_crm_est_admin() from public, anon;
grant execute on function public.social_crm_est_admin() to authenticated;

-- ───────────────────────────── Studio : contenus ─────────────────────────────
create table if not exists public.social_projets (
  id bigserial primary key,
  titre text not null,
  type text not null default 'long_format' check (type in ('long_format', 'serie', 'campagne', 'remix')),
  statut text not null default 'idee' check (statut in ('idee', 'ecriture', 'tournage', 'montage', 'decoupe', 'publie', 'archive')),
  objectif text,                -- ce que le projet doit produire (abonnés, démos, notoriété…)
  promesse text,                -- la grande promesse (Hormozi : résultat rêvé)
  cible text,                   -- métier / personne visée
  plan jsonb not null default '[]'::jsonb,   -- chapitres : [{titre, idee, debut, fin, fait}]
  fichier text,                 -- vidéo source (chemin PC, Drive, YouTube)
  lien text,
  duree_s int,
  notes text,
  cree_le timestamptz not null default now(),
  maj timestamptz not null default now()
);

create table if not exists public.social_contenus (
  id bigserial primary key,
  code text unique,                         -- R001, T032, TC-M17… ou code Instagram
  titre text not null,
  format text not null default 'reel' check (format in ('reel', 'reel_essai', 'carrousel', 'post', 'story', 'long_format', 'extrait', 'live', 'youtube')),
  statut text not null default 'idee' check (statut in ('idee', 'script', 'tournage', 'montage', 'pret', 'programme', 'publie', 'analyse', 'archive')),
  projet_id bigint references public.social_projets(id) on delete set null,
  parent_id bigint references public.social_contenus(id) on delete set null,   -- version remixée d'un contenu
  pilier text,                              -- thème éditorial
  cible text,                               -- métier visé
  plateformes text[] not null default array['instagram']::text[],
  accroche text,                            -- le hook (texte à l'écran / première phrase)
  type_accroche text,                       -- famille du hook
  script jsonb not null default '{}'::jsonb, -- {accroche, retenir, valeur, preuve, appel} + plans
  legende text,
  hashtags text,
  couverture text,
  fichier text,
  duree_s numeric,
  date_prevue timestamptz,
  publie_le timestamptz,
  lien text,
  lien_fb text,
  ig_media_id text,
  essai boolean not null default false,
  stats jsonb not null default '{}'::jsonb,  -- derniers chiffres {vues, portee, likes, commentaires, partages, enregistrements, abonnes, duree_moy_s}
  stats_maj timestamptz,
  score numeric,                            -- 0-100, calculé à partir des percentiles
  gagnant boolean not null default false,   -- « réel qui fonctionne »
  tags text[] not null default array[]::text[],
  notes text,
  source text not null default 'admin',
  cree_le timestamptz not null default now(),
  maj timestamptz not null default now()
);
create index if not exists social_contenus_statut_idx on public.social_contenus (statut);
create index if not exists social_contenus_publie_idx on public.social_contenus (publie_le desc);
alter table public.social_contenus add constraint social_contenus_ig_media_id_key unique (ig_media_id);

create table if not exists public.social_contenus_stats (
  id bigserial primary key,
  contenu_id bigint not null references public.social_contenus(id) on delete cascade,
  releve_le timestamptz not null default now(),
  vues int, portee int, likes int, commentaires int, partages int, enregistrements int, abonnes int,
  source text
);
create index if not exists social_contenus_stats_idx on public.social_contenus_stats (contenu_id, releve_le desc);

-- ───────────────────────────── Veille, tendances, bibliothèque ─────────────────────────────
create table if not exists public.social_veille (
  id bigserial primary key,
  plateforme text not null default 'instagram',
  cle text not null,                       -- pseudo ou URL
  nom text,
  type text not null default 'inspiration' check (type in ('concurrent', 'inspiration', 'niche', 'createur', 'client')),
  actif boolean not null default true,
  notes text,
  profil jsonb not null default '{}'::jsonb,
  publications jsonb not null default '[]'::jsonb,  -- [{code, t, vues, likes, coms, leg}]
  maj timestamptz,
  cree_le timestamptz not null default now(),
  unique (plateforme, cle)
);

create table if not exists public.social_tendances (
  id bigserial primary key,
  type text not null default 'format' check (type in ('audio', 'format', 'accroche', 'hashtag', 'sujet', 'montage')),
  titre text not null,
  description text,
  lien text,
  source text,
  statut text not null default 'a_tester' check (statut in ('a_tester', 'en_test', 'adopte', 'abandonne')),
  score int,
  contenu_id bigint references public.social_contenus(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj timestamptz not null default now()
);

create table if not exists public.social_bibliotheque (
  id bigserial primary key,
  type text not null default 'accroche' check (type in ('accroche', 'structure', 'appel', 'regle', 'idee')),
  categorie text,
  texte text not null,
  exemple text,
  notes text,
  utilisations int not null default 0,
  cree_le timestamptz not null default now()
);

-- ───────────────────────────── Connexion Meta (Graph API) ─────────────────────────────
-- Le jeton n'est jamais renvoyé au navigateur : seule la fonction serveur social-meta le lit.
create table if not exists public.social_meta_connexion (
  id int primary key default 1 check (id = 1),
  jeton text,
  ig_user_id text,
  page_id text,
  statut text not null default 'non_connecte',
  detail jsonb not null default '{}'::jsonb,
  expire_le timestamptz,
  derniere_synchro timestamptz,
  cle_cron text not null default encode(gen_random_bytes(24), 'hex'),
  maj timestamptz not null default now()
);
insert into public.social_meta_connexion (id) values (1) on conflict do nothing;
alter table public.social_meta_connexion enable row level security;
revoke all on public.social_meta_connexion from anon, authenticated;

-- RLS : admin seulement sur les nouvelles tables
do $d$
declare t text;
begin
  foreach t in array array['social_projets', 'social_contenus', 'social_contenus_stats', 'social_veille', 'social_tendances', 'social_bibliotheque'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.social_crm_est_admin()) with check (public.social_crm_est_admin())', t || '_admin', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant usage, select on sequence public.%I to authenticated', t || '_id_seq');
  end loop;
end $d$;

-- maj automatique
create or replace function social_prive.maj_now() returns trigger language plpgsql as $f$ begin new.maj := now(); return new; end $f$;
drop trigger if exists social_contenus_maj on public.social_contenus;
create trigger social_contenus_maj before update on public.social_contenus for each row execute function social_prive.maj_now();
drop trigger if exists social_projets_maj on public.social_projets;
create trigger social_projets_maj before update on public.social_projets for each row execute function social_prive.maj_now();
drop trigger if exists social_tendances_maj on public.social_tendances;
create trigger social_tendances_maj before update on public.social_tendances for each row execute function social_prive.maj_now();
