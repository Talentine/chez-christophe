-- Équipe IA (17/12/2026) : compléments du moteur. Ajout pur, rien d'existant n'est touché.
-- fil : la conversation de l'agent sur sa tâche, enregistrée après chaque appel à Claude.
--       Une tâche interrompue (délai, coupure, attente de sous-tâches) reprend exactement où elle s'était arrêtée.
-- tours : nombre d'appels à Claude pour la tâche (garde-fou contre les boucles).
alter table public.ia_taches add column if not exists fil jsonb;
alter table public.ia_taches add column if not exists tours integer not null default 0;

-- Note un appel à l'API Claude et l'ajoute au coût de la tâche et du projet.
create or replace function public.ia_noter_conso(
  p_projet bigint, p_tache bigint, p_agent text, p_modele text,
  p_entree bigint, p_sortie bigint, p_cw bigint, p_cr bigint, p_recherches integer, p_cout numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.ia_conso (projet_id, tache_id, agent, modele, entree, sortie, cache_ecriture, cache_lecture, recherches, cout_usd)
  values (p_projet, p_tache, p_agent, p_modele, p_entree, p_sortie, p_cw, p_cr, p_recherches, p_cout);
  update public.ia_taches set cout_usd = cout_usd + p_cout, tours = tours + 1 where id = p_tache;
  update public.ia_projets set cout_usd = cout_usd + p_cout, maj = now() where id = p_projet;
end $$;

revoke all on function public.ia_noter_conso(bigint, bigint, text, text, bigint, bigint, bigint, bigint, integer, numeric) from public, anon, authenticated;
grant execute on function public.ia_noter_conso(bigint, bigint, text, text, bigint, bigint, bigint, bigint, integer, numeric) to service_role;


-- contexte : consignes système et outils figés au premier appel d'une tâche. Ils ne changent plus ensuite,
-- même si la mémoire commune évolue : l'historique envoyé à Claude reste identique d'un appel à l'autre
-- (exigence de la « pensée conservée » d'Opus 5.5 et Sonnet 5.5, et meilleur cache).
alter table public.ia_taches add column if not exists contexte jsonb;
