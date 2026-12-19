-- Audit sécurité du 19/12 (appliquée en production le 19/12 au soir, accord de Paul).
-- La liste des codes promo actifs était lisible par n'importe qui (policy SELECT actif = true).
-- Le site valide les codes via valider_code_promo_v2 (SECURITY DEFINER) : aucune lecture directe nécessaire.
-- Retour arrière : create policy codes_promo_lecture_publique on public.codes_promo for select using (actif = true);
drop policy if exists codes_promo_lecture_publique on public.codes_promo;
