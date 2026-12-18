-- Métier « autre » : démo créée sans catalogue pré-rempli (aucune catégorie globale « autre »,
-- donc seed_catalogue_for_commercant n'ajoute rien). Appliquée le 17/12/2026.
alter table public.commercants drop constraint commercants_business_type_check;
alter table public.commercants add constraint commercants_business_type_check check (business_type = any (array['primeur','boucherie','boulangerie','poissonnerie','traiteur','fromagerie','fleuriste','pizzeria','restaurant','fastfood','epicerie','autre']));
alter table public.categories drop constraint categories_business_type_check;
alter table public.categories add constraint categories_business_type_check check (business_type = any (array['primeur','boucherie','boulangerie','poissonnerie','traiteur','fromagerie','fleuriste','pizzeria','restaurant','fastfood','epicerie','autre']));
