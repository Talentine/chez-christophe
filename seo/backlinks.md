# Plan backlinks Marchéo (créé le 5 novembre 2026)

Un backlink est un lien vers marchéo.fr posé sur un autre site. Pour Google, c'est le signal de confiance qui manque le plus aujourd'hui : le blog compte plus de 40 articles, mais presque aucun site extérieur ne parle de Marchéo. Pour les IA, c'est la même chose : ChatGPT a répondu le 5 novembre qu'il n'avait « pas suffisamment d'informations fiables » sur Marchéo.

Règle de base : uniquement des liens obtenus honnêtement. Pas d'achat de liens, pas de réseaux de blogs, pas d'annuaires « spam » à 200 inscriptions : Google pénalise ces pratiques et le site peut perdre tout son trafic.

Les messages prêts à envoyer sont dans `seo/cibles-mentions.md` (section « Messages types ») et les textes de fiche dans `seo/fiches-annuaires.md`. Rien n'est envoyé automatiquement : Paul envoie lui-même.

## Score d'autorité : mesure chaque dimanche (ajouté le 04/12/2026, demandé par Paul : « on doit augmenter notre score d'autorité »)

Le score d'autorité (Domain Rating chez Ahrefs, Authority Score chez Semrush, celui que montre Sorank) mesure surtout **le nombre et la qualité des sites qui font un lien vers marchéo.fr**. Les articles seuls ne le font pas monter. Pour Google comme pour les IA, c'est aujourd'hui le point faible de Marchéo face à Heustach et Mon Petit Drive, cités sur des sites tiers depuis des années.

Chaque dimanche, la routine SEO (navigateur intégré, sans compte, une seule tentative par outil, aucune vérification anti-robot contournée) :
1. relève le score sur https://ahrefs.com/fr/website-authority-checker pour xn--marcho-fva.fr, puis pour heustach.fr et monpetitdrive.fr (le même jour, pour comparer) ;
2. relève le nombre de domaines qui font un lien (même outil, ou https://ahrefs.com/fr/backlink-checker) et note les nouveaux dans « Liens obtenus » ;
3. si Search Console est lisible, ajoute le rapport « Liens » (sites qui font le plus de liens) ;
4. écrit une ligne dans le tableau « Évolution du score » et une phrase dans le rapport du dimanche.

### Évolution du score

| Date | marchéo.fr (DR) | Domaines référents | heustach.fr (DR) | monpetitdrive.fr (DR) | Note |
| --- | --- | --- | --- | --- | --- |
| 2026-12-06 | non obtenu | non obtenu | non obtenu | non obtenu | l'outil gratuit d'Ahrefs affiche une vérification anti-robot avant de donner le score : non contournée, une seule tentative ; Search Console (rapport « Liens ») illisible, deux Chrome connectés sans choix possible sans Paul. À relever par Paul en 1 minute sur ahrefs.com/fr/website-authority-checker, ou nouvel essai le 13/12 |
| 2026-12-13 | non obtenu | non obtenu | non mesuré | non mesuré | navigateur intégré, cookies refusés : l'outil gratuit d'Ahrefs n'affiche aucun résultat après la demande (une seule tentative, rien contourné) ; Search Console non lisible |
| 2026-12-20 | non obtenu | non obtenu | non mesuré | non mesuré | navigateur intégré : l'outil gratuit d'Ahrefs affiche une vérification Cloudflare « humain » (non faite, une seule tentative) ; Search Console non lue. Proposé à Paul : relever le score lui-même une fois |

| 2026-12-26 | 0 (OpenRush) | 1 (marcheo.pro, à Paul) | 226/1000, 140 domaines | 235/1000, 58 domaines | première vraie mesure, avec le connecteur OpenRush (`inspect_backlinks`). Échelle sur 1000, à ne pas comparer au DR d'Ahrefs. Chaque dimanche : refaire ce relevé avec OpenRush plutôt qu'avec l'outil gratuit d'Ahrefs, toujours pour `xn--marcho-fva.fr` (marcheo.fr est un autre domaine) |

### D'où viennent les liens des concurrents (relevé OpenRush du 26/12/2026)

| Source | Qui l'a déjà | Pour Marchéo | Qui |
| --- | --- | --- | --- |
| Annuaire public France Num (réseau « Activateurs ») | Heustach (francenum.gouv.fr/activateurs/heustach) | [S'inscrire comme activateur](https://www.francenum.gouv.fr/experts-du-numerique/experts-du-numerique-rejoignez-le-reseau-des-activateurs-france-num). D'après un tutoriel public : SIRET, charte et lettre d'engagement signée. Conditions exactes à lire sur place | Inscription faite par Paul le 26/12/2026. Reste à vérifier que la fiche publique fait un lien vers marchéo.fr |
| Fiches des commerçants clients : mairie, office de tourisme, site du métier, presse locale | Casamiam (principale source de ses liens) | Boucherie Pantalacci : fiche Google déjà reliée à sa boutique (vérifié le 26/12/2026). Arnaud Givry : pas de fiche Google d'après Paul, lui proposer d'en créer une avec le lien de sa boutique. Puis à chaque nouveau client | Paul demande, Claude rédige |
| Pages « solutions numériques » des CCI | Mon Petit Drive (cote-azur.cci.fr), Casamiam (CCI Hauts-de-France) | Voir action 7 ci-dessous | Paul |
| Presse professionnelle | Mon Petit Drive (lemagit.fr, lechommerces.fr) | Article invité déjà proposé le 12/12 à L'Écho des Commerces | en attente |

À ne pas copier : les articles d'allure sponsorisée qui citent Heustach et les annuaires de masse.

### Ce que les routines construisent seules pour attirer des liens (un chantier le samedi, routine SEO)

Les sites d'information, les CCI, les CMA et les blogs de commerçants font des liens vers des **outils gratuits et des chiffres utiles**, pas vers des pages commerciales. Ordre de construction, une page à la fois, publiée seulement si elle fonctionne parfaitement sur mobile (vérifier dans le navigateur) :
1. **Calculateur « Combien me coûte la commission des plateformes ? »** (Uber Eats, Deliveroo, Just Eat : le commerçant tape son chiffre d'affaires livré et le taux, la page montre la somme perdue par mois et par an, et la compare à un abonnement fixe). Adresse : /outils/calcul-commission-plateforme. Taux affichés avec leur source et leur date.
2. **Calculateur de frais de livraison locale** (zone, distance, panier moyen, seuil de gratuité), relié à l'article comment-calculer-ses-frais-de-livraison-commercant.
3. **Générateur gratuit d'affiche « Commandez en ligne » avec QR code** pour la vitrine du commerçant (à imprimer).
4. **« Baromètre » des commerces de bouche** : chiffres publics sourcés (nombre de boucheries, boulangeries… en France, part du click & collect), mis à jour chaque trimestre, que les journalistes et les blogs peuvent citer.
Chaque outil : page dans le sitemap et `llms.txt`, une FAQ, et une ligne dans le rapport pour que Paul puisse le proposer aux CMA, CCI et associations (action 7 et 8 ci-dessous). Si construire l'outil demande de toucher au code du site au-delà d'une page autonome, s'arrêter et le proposer à Paul dans le rapport.

### Liens « partenaires » que Paul peut obtenir vite (aucun achat, aucun échange de liens artificiel)

- **Grossistes, CMA, associations de commerçants et gestionnaires de marchés partenaires** (déjà démarchés par Paul) : leur demander une ligne « Partenaire : Marchéo, commande en ligne sans commission pour les commerçants » avec le lien, sur leur page partenaires ou avantages adhérents. C'est le levier le plus rapide et le plus propre.
- **Commerçants clients** : leur demander d'ajouter le lien de leur boutique Marchéo dans le champ « site web » de leur fiche Google et de leur page Facebook (fait pour la fiche Google de la Boucherie Pantalacci ; Arnaud Givry Primeur doit d'abord créer la sienne ; puis chaque nouveau client le jour de l'activation).
- **Presse locale normande** (Ouest-France, Liberté Caen, Tendance Ouest, Le Pays d'Auge) : l'histoire du jeune primeur normand qui aide les commerçants à garder leurs commissions. Un article = un lien fort et une source que les IA lisent.

Interdit (même si des outils comme Sorank le proposent) : réseaux d'échange de liens, achat de liens, articles sponsorisés non signalés, annuaires de masse. Google pénalise ces liens et une pénalité ferait perdre tout le trafic acquis.

## Les 10 actions, dans l'ordre (le plus rentable d'abord)

| # | Action | Qui | Temps | Pourquoi | Statut |
| --- | --- | --- | --- | --- | --- |
| 1 | Page LinkedIn Marchéo (linkedin.com/company/setup/new), avec le lien vers marchéo.fr | Paul | 15 min | Source « officielle » que les IA lisent ; débloque la suite | à faire |
| 2 | Fiches Capterra (alimente aussi GetApp et Software Advice) puis Appvizer | Paul | 30 min chacune | Liens depuis des sites très solides, et ce sont les sources citées par Perplexity sur 4 questions | à faire |
| 3 | Trustpilot + demander 3 à 5 avis à des commerçants clients (Capterra et Trustpilot) | Paul | 20 min + relances | Les avis rendent les fiches visibles et citables | à faire |
| 4 | Demander l'ajout au comparatif de lafabriquedunet.fr (message type 1) | Paul | 10 min | Site cité sur 5 questions différentes par Google, Perplexity et ChatGPT | à faire (priorité haute) |
| 5 | Même demande à tool-advisor.fr, lechommerces.fr, up-review.co, skello.io, hack-celeration, clubic.com | Paul | 10 min chacun | Comparatifs déjà classés sur nos requêtes | à faire |
| 6 | Proposer un article de conseil (message type 2) à ca-moncommerce.com / propulsebyca.fr, info-ecommerce.fr, fromage.fr, reussir.fr | Paul (Claude peut rédiger l'article) | 1 h par article | Lien depuis un média de la filière, dans un texte utile | à faire |
| 7 | Chambres de métiers (CMA) et CCI de votre département : demander à figurer dans leur liste de solutions numériques pour commerçants, ou proposer un atelier gratuit « click & collect sans commission » | Paul | 2 à 3 appels | Sites publics très fiables, et des commerçants dans la salle | à faire |
| 8 | Associations de commerçants et unions commerciales de votre ville (et des villes voisines) : proposer la démo aux adhérents, avec un lien sur leur site | Paul | 1 appel ou mail par association | Liens locaux, très bien vus pour un commerce de proximité | à faire |
| 9 | Presse locale et régionale : l'histoire du fondateur qui aide les commerçants à garder leurs commissions (angle concret, pas publicitaire) | Paul (Claude peut rédiger le communiqué) | 1 h | Un article de presse = un lien fort + une source citée par les IA | à faire |
| 10 | Répondre honnêtement sur des fils récents (Reddit r/france ou r/entrepreneur, forum lhotellerie-restauration.fr), en se présentant comme fondateur | Paul | 10 min par réponse | Les forums sont très cités par l'aperçu IA de Google | à faire quand un fil récent existe |

## Ce que Claude peut faire de son côté (sans rien envoyer)

- **Créer des pages « qui attirent des liens »** sur marchéo.fr : un calculateur gratuit « Combien vous coûte la commission d'Uber Eats ? », un calculateur de frais de livraison, un générateur de QR code pour vitrine. Ce type d'outil est souvent cité par les blogs et les CMA, bien plus qu'un article. Proposition : le calculateur de commission en premier (il sert aussi les articles comparatifs).
- **Rédiger les articles invités** de l'action 6 et le communiqué de l'action 9, prêts à envoyer.
- **Lien « Créé avec Marchéo »** en bas des boutiques des commerçants : à vérifier dans le code. Il ne compte comme backlink que si une boutique est publiée sur le nom de domaine du commerçant (pas sur marchéo.fr). Si c'est le cas, un petit lien discret dans le pied de page apporte un lien par client. À décider par Paul, car cela touche les boutiques des clients.
- **Suivre les liens obtenus** dans le tableau ci-dessous et dans Search Console (rapport « Liens »).

## Liens obtenus

| Date | Site | Page | Type | Lien suivi par Google ? |
| --- | --- | --- | --- | --- |
| | | | | |


## Relations presse et articles invités (12/12/2026)

- Outil gratuit publié : /outils/calcul-commission-plateforme (calculateur de commission Uber Eats, Deliveroo, Just Eat, avec code d'intégration qui fait un lien vers marchéo.fr).
- Communiqué « un primeur normand crée Marchéo » (tiré du doc Personal branding de Paul) envoyé le 12/12/2026 via Resend (expéditeur Paul Merieult, réponses sur marcheo.contact@gmail.com) à : Tendance Ouest Caen (redactioncaen@tendanceouest.com), Liberté Caen (liberte@actu.fr), ICI Normandie / France 3 Caen (infodoc@francetv.fr), Caen Mag (caenmag@caen.fr), Le Monde des Artisans (lemondedesartisans@groupe-atc.com).
- Article invité « ce que coûtent vraiment les plateformes à un commerçant de proximité » proposé à L'Écho des Commerces (redaction@lechommerces.fr).
- Ne pas renvoyer aux mêmes adresses. Sans adresse publique fiable (formulaire à passer) : Ouest-France, Le Pays d'Auge (actu.fr), Rungis Actualités, Le Journal des Entreprises Normandie, La Gazette Normandie.
- Relance possible une seule fois, une semaine plus tard, si aucune réponse.

## Demandes envoyées le 26/12/2026 (accord de Paul)

Ne pas les recontacter comme un premier contact. Réponses à relever le 05/01/2027.

| Site | Proposition | État |
| --- | --- | --- |
| Snacking.fr | Article sur la fin de GloriaFood | Envoyé |
| L'Hôtellerie Restauration | Information sur la fin de GloriaFood | Envoyé |
| Fromage.fr | Article sur la vente à la coupe en ligne | Envoyé |
| Le Blog du Dirigeant | Article sur le coût des plateformes | Envoyé |
| Dynamique Mag | Portrait de Paul | Envoyé |
| La Caisse Idéale | Étudier Marchéo pour son guide click and collect | Envoyé par formulaire |
| Info-Ecommerce | Article sur le retrait en boutique | Non reçu : l'adresse affichée sur le site est refusée |

Écartés car payants : Fournisseurs CHR (39 € HT par mois) et les comparatifs de Tool Advisor. La fiche d'annuaire de Tool Advisor est gratuite, mais son formulaire a une vérification anti-robot (à faire par Paul).
