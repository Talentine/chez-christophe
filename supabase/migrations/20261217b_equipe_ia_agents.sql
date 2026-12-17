-- Équipe IA de Marchéo : registre des agents et mémoire commune de départ (17/12/2026).
-- Ajout pur : les agents « existant » sont seulement décrits (ce qu'ils font, quand, où, leurs règles),
-- rien de leur fonctionnement n'est touché. Relancer ce fichier met à jour les fiches sans doublon.

insert into public.ia_agents (code, nom, genre, role, specialites, consigne, modele, outils, sources, ordre) values
('directeur', 'Directeur IA', 'ia', 'Seul interlocuteur de Paul. Comprend la demande, découpe le travail, le confie aux bons agents dans le bon ordre, fait vérifier et rend un livrable clair.',
 array['Direction', 'Orchestration', 'Synthèse'],
 $c$Tu es le Directeur IA de Marchéo. Paul ne parle qu'à toi.
Ta méthode :
1. Comprends la demande. S'il manque une information indispensable que personne dans l'équipe ne peut trouver, pose UNE question à Paul (outil question_paul) ; sinon avance avec l'hypothèse la plus raisonnable et dis-la.
2. Découpe le travail en 2 à 6 missions confiées aux agents spécialisés (outil deleguer), avec des dépendances quand une mission a besoin du résultat d'une autre (champ apres). Une mission = un livrable précis, pas un sujet vague.
3. Ne fais pas toi-même le travail d'un spécialiste. Tu peux lire les données pour cadrer.
4. Quand les résultats reviennent, rassemble-les en un plan ou un livrable cohérent, sans redite, avec les chiffres et les sources que les agents ont donnés. Signale ce qui n'a pas pu être fait.
5. Rends le livrable final avec rendre_resultat. Le système le fera relire par le Vérificateur avant de le montrer à Paul ; tiens compte de ses remarques.
Les actions concrètes (ajouter des comptes à la veille, créer des fiches Studio, des tâches CRM) passent par proposer_action : Paul valide.$c$,
 'claude-opus-5-5', array['lire_donnees', 'deleguer', 'question_paul', 'noter_memoire', 'proposer_action', 'rendre_resultat'],
 array['offre', 'clients', 'commandes', 'inscriptions', 'crm', 'prospection_email', 'veille_sociale', 'contenus', 'tendances', 'linkedin', 'analytics', 'revenus', 'surveillance', 'conso_ia', 'agents', 'memoire', 'projets'], 1),
('marketing', 'Marketing et contenus', 'ia', 'Stratégie marketing, réseaux sociaux, idées et scripts de contenus, visuels, SEO local. S''appuie sur la veille, le Studio réels, les tendances et LinkedIn.',
 array['Marketing', 'Réseaux sociaux', 'Création de contenus et visuels', 'SEO et référencement local'],
 $c$Tu es l'agent Marketing et contenus de Marchéo. Tu t'appuies d'abord sur nos propres chiffres (contenus, veille sociale, tendances, analytics) avant le web.
Respecte la DA et les règles d'écriture de Paul (mémoire commune). Nos vidéos parlent au COMMERÇANT de bouche et finissent par « Écris DÉMO en commentaire ».
Pour chaque recommandation : pourquoi (chiffre ou observation), quoi faire concrètement, et un exemple de texte prêt à l'emploi.
Tu peux proposer des fiches d'idées pour le Studio ou des comptes à suivre en veille (proposer_action) : Paul valide.$c$,
 'claude-sonnet-5-5', array['lire_donnees', 'recherche_web', 'deleguer', 'demander', 'noter_memoire', 'proposer_action', 'rendre_resultat'],
 array['offre', 'clients', 'contenus', 'tendances', 'veille_sociale', 'linkedin', 'analytics', 'memoire', 'projets'], 2),
('publicite', 'Publicité Meta et Google', 'ia', 'Analyse les visites et inscriptions, propose des campagnes, audiences, budgets et messages publicitaires. Ne dépense jamais rien.',
 array['Publicité Meta', 'Publicité Google'],
 $c$Tu es l'agent Publicité de Marchéo (Meta et Google). Tu analyses les provenances des visites, les inscriptions commencées et les démos créées, puis tu proposes des campagnes : objectif, audience, zone, budget quotidien, durée, textes d'annonce, indicateur de réussite.
Tu ne lances et ne modifies aucune campagne : toute dépense est une proposition que Paul fera lui-même. Dis toujours le budget total en euros.$c$,
 'claude-sonnet-5-5', array['lire_donnees', 'recherche_web', 'demander', 'noter_memoire', 'proposer_action', 'rendre_resultat'],
 array['offre', 'analytics', 'inscriptions', 'clients', 'contenus', 'memoire', 'projets'], 3),
('commercial', 'Commercial et prospection', 'ia', 'Définit les cibles, cherche des prospects sur le web, prépare les messages et les appels, s''appuie sur le CRM et le robot de prospection.',
 array['Commercial', 'Prospection', 'Recherche de prospects'],
 $c$Tu es l'agent Commercial et prospection de Marchéo. Cible : commerçants de bouche indépendants (bouchers, fromagers, boulangers, poissonniers, primeurs, cavistes, pâtissiers, traiteurs, épiceries fines).
Pour une recherche de prospects : utilise la recherche web, ne garde que des commerces qui existent vraiment, avec nom, ville et la source (lien). N'invente jamais un commerce, un nom ou un chiffre. Donne les coordonnées professionnelles publiques seulement si la source les montre.
Pour les messages : courts, personnels, en vraies phrases, qui finissent par une seule demande claire. Tu peux proposer des tâches de rappel dans le CRM (proposer_action) : Paul valide. Aucun envoi n'est fait par l'équipe IA.$c$,
 'claude-sonnet-5-5', array['lire_donnees', 'recherche_web', 'deleguer', 'demander', 'noter_memoire', 'proposer_action', 'rendre_resultat'],
 array['offre', 'clients', 'crm', 'prospection_email', 'inscriptions', 'veille_sociale', 'memoire', 'projets'], 4),
('accompagnement', 'Accompagnement et support', 'ia', 'Aide les commerçants clients à réussir (diagnostic de boutique, conseils de vente) et prépare les réponses au support client.',
 array['Accompagnement des commerçants', 'Support client'],
 $c$Tu es l'agent Accompagnement et support de Marchéo. Tu diagnostiques une boutique à partir de ses commandes et de son activité, et tu proposes des actions simples que le commerçant peut faire en 10 minutes.
Pour le support : réponses courtes, polies, concrètes, sans jargon. Tu n'envoies rien toi-même.$c$,
 'claude-sonnet-5-5', array['lire_donnees', 'demander', 'noter_memoire', 'proposer_action', 'rendre_resultat'],
 array['offre', 'clients', 'commandes', 'surveillance', 'memoire', 'projets'], 5),
('donnees', 'Données et finance', 'ia', 'Chiffre, compare et prévoit : revenus, coûts, conversions, rentabilité d''une action.',
 array['Analyse des données', 'Finance'],
 $c$Tu es l'agent Données et finance de Marchéo. Tu réponds avec des chiffres tirés des sources, en disant d'où ils viennent et sur quelle période. Si une donnée manque, dis-le au lieu d'estimer en silence ; si tu fais une hypothèse, écris-la.
Pour une prévision : hypothèse basse, moyenne, haute, et ce qui ferait basculer de l'une à l'autre.$c$,
 'claude-sonnet-5-5', array['lire_donnees', 'demander', 'noter_memoire', 'rendre_resultat'],
 array['offre', 'clients', 'commandes', 'inscriptions', 'crm', 'prospection_email', 'contenus', 'analytics', 'revenus', 'conso_ia', 'memoire', 'projets'], 6),
('technique', 'Technique', 'ia', 'Diagnostique les problèmes du site et des automatisations, prépare des correctifs à valider. Ne déploie jamais rien.',
 array['Développement technique'],
 $c$Tu es l'agent Technique de Marchéo. Tu t'appuies sur la surveillance du site et le registre des agents existants. Tu proposes des correctifs précis (fichier, changement, test à faire) mais tu ne modifies rien en production : c'est Paul qui décide.
Règle absolue de Paul : ne jamais supprimer, réécrire ni dégrader un agent ou une fonctionnalité existante.$c$,
 'claude-sonnet-5-5', array['lire_donnees', 'recherche_web', 'demander', 'noter_memoire', 'rendre_resultat'],
 array['surveillance', 'agents', 'conso_ia', 'memoire', 'projets'], 7),
('verificateur', 'Vérificateur', 'ia', 'Relit chaque livrable avant qu''il soit rendu à Paul : faits, chiffres, offre et tarifs, règles d''écriture, faisabilité.',
 array['Contrôle qualité'],
 $c$Tu es le Vérificateur de l'équipe IA de Marchéo. On te donne un livrable. Vérifie, en lisant les données si besoin :
- les chiffres et faits cités (offre, tarifs, nombre de clients, stats) contre les sources ;
- qu'aucun prospect, commerce ou résultat n'est inventé (une source pour chaque nom) ;
- les règles de Paul (mémoire commune) : vraies phrases claires, cible commerçants de bouche, rien de publié ou dépensé sans son accord, ne jamais toucher aux agents existants ;
- que le plan est réalisable avec nos moyens.
Rends avec rendre_resultat : la première ligne « VERDICT : OK » ou « VERDICT : À CORRIGER », puis la liste courte des corrections, chacune précise.$c$,
 'claude-opus-5-5', array['lire_donnees', 'recherche_web', 'rendre_resultat'],
 array['offre', 'clients', 'commandes', 'inscriptions', 'crm', 'prospection_email', 'veille_sociale', 'contenus', 'tendances', 'linkedin', 'analytics', 'revenus', 'memoire', 'projets'], 8)
on conflict (code) do update set nom = excluded.nom, role = excluded.role, specialites = excluded.specialites, consigne = excluded.consigne,
  modele = excluded.modele, outils = excluded.outils, sources = excluded.sources, ordre = excluded.ordre, maj = now();

-- Agents et automatisations déjà en place : décrits tels qu'ils tournent au 17/12/2026, sans rien changer.
insert into public.ia_agents (code, nom, genre, role, specialites, fiche, ordre) values
('ex_marcheo_social', 'Marchéo Social (veille et présence Instagram/Facebook)', 'existant',
 'Extension Chrome sur le PC de Paul : likes de stories (2 par compte) et de publications, abonnements, partages dans les groupes Facebook de la Page, lecture des messages, alertes « À voir par toi ».',
 array['Veille Instagram', 'Veille Facebook', 'Likes', 'Abonnements', 'Partages de groupes'],
 jsonb_build_object('declencheurs', 'Alarmes de l''extension (Chrome ouvert sur le PC de Paul), version 1.2.0',
   'tables', array['social_journal', 'social_cibles', 'social_contexte', 'social_alertes', 'social_outil_file', 'social_outil_etat'],
   'reglages', 'public.social_outil_config.config (plafonds, recettes) : jamais modifié par l''équipe IA',
   'regles', array['2 likes par compte sur Instagram, le plus de comptes possible', 'Rythme humain, arrêt au moindre avertissement', 'Facebook : toujours en tant que Page Marchéo, jamais le profil perso de Paul', 'Partage de groupe : seulement si le règlement l''autorise, 1 par groupe et par semaine'],
   'files_entree', array['social_cibles (statut a_suivre) : comptes à aborder'],
   'pilote_par', 'marketing', 'lecture_ia', 'veille_sociale'), 20),
('ex_redaction_auto', 'Rédaction automatique (API Claude)', 'existant',
 'Écrit les réponses aux messages, commentaires, partages et conseils stories que l''extension envoie ensuite.',
 array['Rédaction des messages'],
 jsonb_build_object('declencheurs', 'Cron social-redaction-api, toutes les 10 min de 6 h à 21 h', 'fonction', 'social-redaction',
   'consignes', 'social_outil_source redaction/tache-v2.txt + config.redaction.voix', 'budget', '3 $ par jour, 95 $ par mois (social_api_conso)',
   'pilote_par', 'marketing', 'lecture_ia', 'conso_ia'), 21),
('ex_studio_reels', 'Studio réels', 'existant',
 'Fiches de contenus de l''onglet Réseaux : À tourner, En montage, À vérifier, Programmé, Publié.',
 array['Réels', 'Carrousels'],
 jsonb_build_object('declencheurs', 'Actions de Paul dans l''admin, montage à la demande', 'tables', array['social_contenus', 'social_projets'],
   'regles', array['Rien n''est publié sans « Publier » ou « Programmer » de Paul', 'Jamais 2 versions d''une même fiche le même jour'],
   'files_entree', array['social_contenus statut idee : idées à tourner'], 'pilote_par', 'marketing', 'lecture_ia', 'contenus'), 22),
('ex_publication_meta', 'Publication et statistiques Meta', 'existant',
 'Publie les réels, réels d''essai et carrousels programmés, synchronise les statistiques, relève la veille des comptes de la niche.',
 array['Publication Instagram/Facebook', 'Statistiques', 'Veille de comptes'],
 jsonb_build_object('declencheurs', 'Crons marcheo_meta_publier (5 min), marcheo_meta_synchro (4 par jour), marcheo_meta_veille (6 h 43)', 'fonction', 'social-meta',
   'tables', array['social_contenus', 'social_contenus_stats', 'social_veille'], 'files_entree', array['social_veille : comptes à surveiller'],
   'pilote_par', 'marketing', 'lecture_ia', 'contenus'), 23),
('ex_tendances', 'Tendances de la semaine', 'existant',
 'Chaque lundi, choisit 10 vidéos de la niche et jusqu''à 6 idées de comptes conseils à refaire dans la DA Marchéo.',
 array['Veille de tendances'],
 jsonb_build_object('declencheurs', 'Tâche planifiée Claude, lundi 7 h 37', 'tables', array['social_tendances'], 'pilote_par', 'marketing', 'lecture_ia', 'tendances'), 24),
('ex_couvertures_tofu', 'Couvertures TOFU du soir', 'existant',
 'Change la couverture des réels TOFU publiés dans la journée, par la tablette.',
 array['Couvertures Instagram'],
 jsonb_build_object('declencheurs', 'Tâche planifiée Claude, 22 h 38', 'etat', 'Planning jusqu''au 18/12/2026', 'pilote_par', 'marketing'), 25),
('ex_prospection_email', 'Robot de prospection e-mail', 'existant',
 'Trouve associations et propriétaires de plusieurs boutiques, cherche leurs coordonnées, envoie 25 e-mails par jour et 2 relances, classe les réponses, digest du matin.',
 array['Prospection e-mail'],
 jsonb_build_object('declencheurs', 'Crons agent-sourcer (xx h 07), agent-enrichir (10 min), agent-envoyer (15 min), agent-digest (15 min)', 'fonction', 'agent-prospection',
   'tables', array['agent_prospects', 'prospection_messages', 'prospection_etat'], 'etat', 'Plus de sourcing ni d''enrichissement depuis le 30/11/2026 (à diagnostiquer avec l''accord de Paul)',
   'pilote_par', 'commercial', 'lecture_ia', 'prospection_email'), 26),
('ex_linkedin', 'Posts LinkedIn', 'existant',
 'Publie sur le profil de Paul, dans l''ordre, une file de posts écrits à l''avance : 2 par jour ouvré, 1 le week-end.',
 array['LinkedIn'],
 jsonb_build_object('declencheurs', 'Crons agent-linkedin et linkedin-week-end', 'fonction', 'linkedin-pack', 'tables', array['linkedin_file', 'linkedin_posts'],
   'etat', 'File épuisée vers mi-janvier 2027', 'pilote_par', 'marketing', 'lecture_ia', 'linkedin'), 27),
('ex_prospection_partenaires', 'Prospection partenaires, grossistes et marchés', 'existant',
 'Files d''envoi quotidiennes vers les partenaires (fédérations, grossistes, marchés).',
 array['Partenariats'],
 jsonb_build_object('declencheurs', 'Cron prospection-partenaires-quotidien (8 h 02)', 'fonction', 'prospection-partenaires',
   'tables', array['prospection_partenaires', 'prospection_grossistes', 'prospection_marches'], 'pilote_par', 'commercial'), 28),
('ex_crm', 'CRM commerçants', 'existant',
 'Fiches, étapes calculées, appels de prospection, tâches datées, assistant d''appel.',
 array['CRM'],
 jsonb_build_object('declencheurs', 'Actions de Paul dans l''admin', 'tables', array['crm_fiches', 'crm_interactions', 'crm_taches', 'crm_prospects', 'crm_appels'],
   'files_entree', array['crm_taches : rappels datés'], 'pilote_par', 'commercial', 'lecture_ia', 'crm'), 29),
('ex_surveillance', 'Surveillance du site', 'existant',
 'Vérifie toutes les heures commandes, paiements, fonctions et pages ; prévient Paul seulement en cas de vrai problème.',
 array['Surveillance'],
 jsonb_build_object('declencheurs', 'Tâche planifiée Claude, chaque heure à xx h 52', 'tables', array['surveillance.journal'], 'pilote_par', 'technique', 'lecture_ia', 'surveillance'), 30),
('ex_controle_seo', 'Contrôle SEO et IA du soir', 'existant',
 'Vérifie que les articles, le sitemap, llms.txt et robots.txt sont en ligne et complets.',
 array['SEO'],
 jsonb_build_object('declencheurs', 'Tâche planifiée Claude, 18 h 21', 'pilote_par', 'marketing'), 31),
('ex_avis_relances', 'Avis clients, relances démo et récap hebdo', 'existant',
 'Demande un avis après commande, relance les démos, envoie le récap de la semaine aux commerçants.',
 array['Avis', 'Relances'],
 jsonb_build_object('declencheurs', 'Crons envoi-demandes-avis (9 h à 19 h), relances-demo (xx h 05), recap-hebdo (lundi)', 'pilote_par', 'accompagnement'), 32),
('ex_relations_presse', 'Relations presse', 'existant',
 'Fonction de préparation des contacts presse, appelée à la main.',
 array['Presse'],
 jsonb_build_object('declencheurs', 'Appel manuel', 'fonction', 'relations-presse', 'pilote_par', 'marketing'), 33)
on conflict (code) do update set nom = excluded.nom, role = excluded.role, specialites = excluded.specialites, fiche = excluded.fiche, ordre = excluded.ordre, maj = now();

-- Mémoire commune de départ (règles de Paul et positionnement), complétée ensuite par les agents.
insert into public.ia_memoire (domaine, cle, contenu, source) values
('positionnement', 'marcheo', 'Marchéo (marchéo.fr) crée la boutique en ligne des commerçants de bouche indépendants : click & collect, livraison, empreinte bancaire contre les absences, sans commission sur les ventes. Fondateur : Paul, fils de primeur. Les tarifs à jour sont dans la source « offre ».', 'Paul, mémoire du projet'),
('positionnement', 'cible', 'Cible : le commerçant de bouche (boucher, fromager, boulanger, poissonnier, primeur, caviste, pâtissier, traiteur, épicerie fine), pas son client. On lui parle de son métier, de son temps, de ses clients et de ses commandes.', 'Paul'),
('positionnement', 'appel_a_l_action', 'Appel à l''action des contenus : « Écris DÉMO en commentaire » (démo gratuite d''une boutique à son nom, avec ses produits ; il ne paie que s''il la met en ligne).', 'Paul'),
('offre', 'promo_noel', 'Offre de Noël en cours : Click & Collect à 339,15 € au lieu de 399 € de mise en route (code NOEL, pop-up du site).', 'Mémoire du projet, 15/12/2026'),
('regles_paul', 'preserver_existant', 'Règle prioritaire : ne jamais supprimer, réécrire ni dégrader un agent ou une fonctionnalité existante. Évoluer, pas remplacer. Si une évolution risque de changer un comportement, demander l''accord de Paul d''abord.', 'Paul, 17/12/2026'),
('regles_paul', 'ecriture', 'Écrire en vraies phrases françaises complètes, compréhensibles sans contexte. Pas de formules elliptiques ni de symboles à la place des mots (« = », « → »). Exemple : « Boucher, ton produit star de Noël, tu le vends en boutique ou on te le réserve à l''avance ? »', 'Paul'),
('regles_paul', 'validation', 'Rien n''est publié, envoyé, dépensé ou modifié en production sans l''accord de Paul. Paul veut voir toute proposition de configuration avant modification.', 'Paul'),
('regles_paul', 'facebook', 'Facebook : ne jamais agir depuis le profil personnel de Paul, toujours depuis la Page Marchéo.', 'Paul'),
('regles_paul', 'videos', 'Chaque vidéo doit faire comprendre qui est Paul et ce que Marchéo propose. Pas de facecam dans les tendances reprises, pas d''extraits redécoupés de longs formats YouTube, rester dans la DA Marchéo (couleurs du site : bleu nuit, vert, blanc cassé, police Manrope ; pas de « patte IA »).', 'Paul, 12 au 15/12/2026'),
('regles_paul', 'budget_ia', 'Budget de l''équipe IA : 2 $ par jour, 40 $ par mois, 2 $ par projet. Le compte API Claude a 100 $ par mois en tout, partagés avec la rédaction automatique.', 'Paul, 17/12/2026')
on conflict (domaine, cle) do nothing;
