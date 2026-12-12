-- Engagement 1 an : installation + 12 mois payes en une fois (2 mois offerts), sans renouvellement automatique.
-- engagement      : 'mensuel' (abonnement Stripe sans engagement) ou 'annuel' (annee payee d'avance)
-- engagement_fin  : dernier jour couvert par l'annee payee (null en mensuel)
alter table public.commercants add column if not exists engagement text;
alter table public.commercants add column if not exists engagement_fin date;
alter table public.commercants drop constraint if exists commercants_engagement_check;
alter table public.commercants add constraint commercants_engagement_check check (engagement is null or engagement in ('mensuel','annuel'));
comment on column public.commercants.engagement is 'mensuel = abonnement sans engagement ; annuel = 12 mois payes en une fois';
comment on column public.commercants.engagement_fin is 'Fin de l''annee payee d''avance (engagement annuel)';
