-- Inventaire des vidéos rangées sur le PC (rempli par la session du PC) et envoi des originaux.
-- Sert à retrouver la vidéo d'origine d'un réel (remix, remontage) et à vérifier qu'elle est complète.
create table if not exists public.social_videos_pc (
  id bigint generated always as identity primary key,
  chemin text not null unique,              -- chemin complet sur le PC
  dossier text,
  nom text,
  taille_mo numeric,
  duree_s numeric,
  largeur int,
  hauteur int,
  son boolean,
  complete boolean,                         -- se lit jusqu'au bout, image et son, pas de fin coupée
  remarque text,
  genre text check (genre in ('final', 'version', 'rush', 'autre')),
  contenu_id bigint references public.social_contenus(id) on delete set null,  -- réel du Studio / publié correspondant
  ig_media_id text,
  lien text,
  certitude text check (certitude in ('sure', 'probable', 'incertaine')),
  url text,                                 -- copie envoyée (bucket social-rushes), si demandée
  fichier_le timestamptz,                   -- date du fichier sur le PC
  vu_le timestamptz not null default now()
);
create index if not exists social_videos_pc_contenu on public.social_videos_pc (contenu_id);
alter table public.social_videos_pc enable row level security;
drop policy if exists social_videos_pc_admin on public.social_videos_pc;
create policy social_videos_pc_admin on public.social_videos_pc for all to authenticated
  using (public.social_crm_est_admin()) with check (public.social_crm_est_admin());
