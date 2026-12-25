# Les 100 principes SEO de chaque article du blog Marchéo (créé le 04/12/2026)

Demandé par Paul le 04/12/2026 : « pour chaque blog, respecte les 100 principes de SEO les plus importants ; chaque blog doit être structuré avec ces principes ».

**Règle** : tout nouvel article et tout article rafraîchi respecte ces 100 principes. Avant chaque publication, lancer `python seo/audit_articles.py <slug>` : l'article doit obtenir **au moins 90/100 sur les contrôles automatiques et zéro point bloquant**, sinon on corrige avant de publier. Les principes marqués **[relire]** ne se mesurent pas par script : les relire un par un avant de publier. Ceux marqués **[gabarit]** sont déjà assurés par `seo/build.py` pour toutes les pages (ne rien faire, mais ne pas les casser).

Chaque jour, en plus de l'article du jour, la routine SEO corrige **l'article qui a le plus petit score** dans `seo/rapports/audit-articles.md` (ou le relance) jusqu'à ce que tous les articles soient à 90 ou plus.

## Comparatifs : Marchéo en avant (règle de Paul du 24/12/2026, prioritaire)

Paul, à propos de l'article sur OrdraFood : « on le met trop en avant par rapport à nous. Si tu fais des articles de comparaison, faut que tu nous mettes d'une façon ou d'une autre plus en avant que lui. » Vaut pour « X ou Marchéo », « alternative à X » et tout tableau qui cite un concurrent, à la création comme au rafraîchissement. Modèle à suivre : `ordrafood-ou-marcheo-pizzeria`.

- **Réponse en tête et 1re FAQ** : Marchéo d'abord, avec ce qu'il apporte et son prix ; le concurrent ensuite, en une phrase.
- **Tableaux** : Marchéo dans la première colonne (ou la première ligne), et les critères où il est fort en premier.
- **Coût** : comparer d'abord à besoin égal (site, commande, paiement en ligne, réservation), options du concurrent comprises. Si le concurrent est moins cher dans un cas, garder la ligne, plus bas, sans en faire le message.
- **Image** : elle montre un avantage réel de Marchéo, jamais un graphique où le concurrent gagne.
- **Ordre des parties** : « Pourquoi choisir Marchéo » (liste détaillée) avant « Dans quels cas X peut-il suffire ? » (deux courts paragraphes, pas de liste d'avantages).
- **Limites de Marchéo** : exactes mais courtes, sous le titre « Que faut-il savoir avant de choisir Marchéo ? ». Ne jamais écrire « Marchéo n'est pas le bon outil » ni « X est le meilleur choix ».
- **Fin** : la démo de Marchéo. Ne pas envoyer le lecteur s'inscrire chez le concurrent.
- **Toujours vrai** : prix relevés et datés, aucun défaut inventé, aucun dénigrement, « non affiché sur son site » quand on ne sait pas. On choisit l'ordre et l'angle, jamais les faits.

## Année 2027 (demande de Paul du 25/12/2026, prioritaire)

Paul : « Tous les comparatifs de 2027, tous les outils de 2027 […] il faut qu'on soit les premiers pour 2027. Et toujours à chaque fois, tu mets Marchéo en avant. »

- **Tout comparatif et toute page d'outils ou de prix, nouvelle ou rafraîchie, est datée 2027** dans le titre ou le `meta_title`, quand c'est naturel. Plus de « 2026 » dans un titre.
- **On met à jour la page existante, on n'en crée pas une deuxième** pour la nouvelle année : elle garde son adresse et sa place dans Google. Nouvelle page seulement si le sujet n'est pas déjà traité.
- **Jamais d'année dans l'adresse** (`slug`) : elle sert encore en 2028.
- **Une mise à jour est réelle** : prix relus sur le site de chaque éditeur, date du relevé écrite, contenu amélioré, `modified` au jour même. Changer seulement l'année est interdit.
- **Ne jamais écrire « tarif 2027 » pour un prix relevé en 2026.** Écrire « prix relevé le JJ/MM/AAAA ». Une nouveauté 2027 n'est citée que si l'éditeur l'annonce lui-même.
- Pages centrales à lier : `logiciel-click-and-collect-comparatif` et `outils-numeriques-commerce-de-bouche`.
- Ne pas écrire que le client Marchéo commande « sans créer de compte » : sur une vraie boutique, le panier demande une connexion (vérifié dans `panier.html` le 25/12/2026).

## 1. Intention de recherche et mot-clé (1 à 10)

1. **[relire]** Un seul mot-clé principal par article, choisi dans `seo/mots-cles.md` ou `seo/concurrents.md`, avec une vraie demande (suggestions Google, Search Console ou relevé IA).
2. **[relire]** L'article répond à l'intention réelle : un commerçant qui cherche une solution (pas un consommateur qui veut acheter). Si la première page de Google est faite de boutiques pour consommateurs, prendre l'angle commerçant et le dire dès le titre.
3. **[auto]** Le mot-clé principal figure dans le front matter (`keywords`, en premier).
4. **[auto]** Pas de cannibalisation : aucun autre article n'a le même mot-clé principal.
5. **[relire]** 3 à 8 variantes et questions liées dans `keywords` (synonymes, « comment », « quel logiciel », « prix »).
6. **[relire]** Le sujet appartient à un groupe de sujets (`seo/concurrents.md`, « Groupes de sujets ») et renvoie vers sa page pilier.
7. **[relire]** L'article couvre tout ce que couvrent les 3 premiers résultats de Google et les réponses des IA sur la question (`seo/revisions-geo.md`), et apporte au moins une chose qu'ils n'ont pas (exemple chiffré du métier, retour de terrain de Paul, fonction concrète).
8. **[relire]** Le métier visé est nommé et le texte parle sa langue (fil à couper, colis, plateaux, créneaux du samedi), pas un texte « tous commerces » quand le mot-clé vise un métier.
9. **[relire]** Pas de sujet hors cible : pas d'article pour le consommateur final, pas de recette, pas d'actualité sans lien avec le commerçant.
10. **[relire]** Les sujets saisonniers sont publiés au moins 4 semaines avant l'événement (10 jours minimum).

## 2. Titre, adresse et description (11 à 22)

11. **[auto]** Le titre (H1) contient le mot-clé principal ou sa forme la plus proche.
12. **[auto]** Le titre fait entre 30 et 75 caractères.
13. **[auto]** La balise title (titre de l'onglet) fait 70 caractères au plus, marque comprise (utiliser `titre_court` ou `meta_title` si besoin).
14. **[relire]** Le mot-clé est placé au début du titre quand c'est naturel.
15. **[relire]** Le titre promet un bénéfice ou une réponse précise (« : les 7 étapes », « prix 2026 », « sans commission »), sans exagération.
16. **[auto]** L'adresse (slug) est courte (75 caractères au plus), en minuscules, sans accents, avec des tirets, et contient le mot-clé.
17. **[relire]** Le slug ne change jamais après publication (sinon redirection 301 obligatoire dans `vercel.json`).
18. **[auto]** La description fait entre 120 et 165 caractères (`meta_description` si la description longue dépasse).
19. **[auto]** La description contient le mot-clé principal.
20. **[relire]** La description donne une raison de cliquer (réponse, chiffre, bénéfice) et ne répète pas le titre.
21. **[auto]** Le titre et la description ne sont utilisés par aucun autre article.
22. **[gabarit]** Une URL canonique par page, `index, follow`, balises Open Graph et Twitter.

## 3. Introduction et réponse directe (23 à 30)

23. **[auto]** Le premier paragraphe répond directement à la question en 40 à 80 mots (c'est lui que reprennent Google et les IA).
24. **[auto]** Le mot-clé principal (ou ses mots principaux) apparaît dans les 100 premiers mots.
25. **[relire]** Le premier paragraphe nomme Marchéo seulement si c'est utile à la réponse, avec son prix exact, sans ton publicitaire.
26. **[relire]** Le deuxième paragraphe pose le problème concret du commerçant (le samedi matin, le téléphone, les commandes non récupérées).
27. **[relire]** Pas d'introduction générique (« À l'heure du numérique… », « Dans cet article, nous allons voir… »).
28. **[gabarit]** Un chapô (description) visible sous le titre.
29. **[gabarit]** Auteur, date de publication, date de mise à jour et temps de lecture visibles en haut.
30. **[auto]** Si l'article a 4 intertitres ou plus, un sommaire est affiché (le gabarit le génère).

## 4. Structure du texte (31 à 44)

31. **[gabarit]** Un seul H1 par page (le titre).
32. **[auto]** Au moins 4 intertitres H2.
33. **[auto]** Au moins la moitié des H2 sont des questions (« Comment… ? », « Combien… ? », « Quel… ? ») : c'est ainsi que les gens interrogent Google et les IA.
34. **[auto]** Au moins un H2 contient le mot-clé principal ou une variante.
35. **[auto]** Les niveaux de titres se suivent (pas de H3 avant le premier H2, pas de H4 sans H3).
36. **[auto]** Chaque section sous un H2 commence par une phrase qui répond seule à la question du H2.
37. **[auto]** Paragraphes courts : 90 mots au plus par paragraphe.
38. **[relire]** Phrases courtes (20 mots en moyenne), voix active, tutoiement interdit, vouvoiement du commerçant.
39. **[auto]** Au moins une liste (à puces ou numérotée) pour les étapes, critères ou options.
40. **[auto]** Au moins un tableau (comparatif, avant/après, prix, critères) : les IA et Google reprennent les tableaux.
41. **[relire]** Les étapes d'un « comment faire » sont numérotées dans l'ordre réel.
42. **[relire]** Le gras sert à repérer l'idée clé d'un paragraphe, pas à décorer (une ou deux fois par section au plus).
43. **[relire]** Une conclusion pratique en fin d'article : quoi faire dès demain, et le lien vers la démo.
44. **[auto]** Pas de texte en majuscules continues ni d'émoji dans le corps du texte.

## 5. Contenu, longueur et profondeur (45 à 56)

45. **[auto]** Au moins 900 mots (1 200 à 2 000 conseillés pour un guide ; une vitrine « Nos commerçants » peut faire 600).
46. **[relire]** Chaque section apporte une information nouvelle : pas de remplissage, pas de répétition.
47. **[auto]** Au moins un exemple chiffré (euros, kilos, pourcentages, nombre de commandes) avec le calcul expliqué.
48. **[relire]** Aucun chiffre inventé : chaque statistique a une source nommée et datée, sinon elle est retirée ; le « 5 à 30 % de CA en plus » de Paul est présenté comme un ordre de grandeur constaté, jamais comme une étude.
49. **[relire]** Les prix de Marchéo sont exacts et à jour (page tarifs et `llms.txt` relus le jour même) ; aucune promotion datée dans un article.
50. **[relire]** Les fonctions de Marchéo citées existent vraiment (vérifiées dans le code) ; les limites sont dites en clair (pas de coursiers, pas de caisse, pas de réception séparée par boutique).
51. **[relire]** Quand un concurrent convient mieux à un cas, l'article le dit en deux ou trois phrases, après avoir présenté Marchéo : c'est ce qui rend la page crédible. Dans un comparatif, Marchéo est toujours plus mis en avant que l'autre outil (voir « Comparatifs : Marchéo en avant »).
52. **[relire]** Les noms de concurrents cités le sont avec des faits vérifiés sur leur site et datés, jamais de dénigrement.
53. **[relire]** Les obligations légales (allergènes, prix au kilo, chaîne du froid, mentions légales, CGV) sont exactes et renvoient à la source officielle.
54. **[relire]** Le vocabulaire du domaine est présent naturellement (entités : click & collect, créneau de retrait, empreinte bancaire, commission, panier moyen, fiche Google…), sans bourrage.
55. **[auto]** Densité du mot-clé principal raisonnable : il revient au moins 3 fois mais ne dépasse pas 2,5 % des mots.
56. **[relire]** Orthographe et typographie françaises : espaces insécables avant « : ; ? ! », guillemets « », pas de fautes.

## 6. Expérience, expertise, confiance (E-E-A-T) (57 à 64)

57. **[gabarit]** L'auteur est nommé (Paul Merieult) avec un encadré auteur en fin d'article : primeur depuis 19 ans, fondateur de Marchéo (ne jamais dire où il travaille).
58. **[relire]** Au moins un passage d'expérience vécue du métier (« au comptoir, le samedi… », ce que Paul a vu en boutique ou chez ses clients), écrit sans inventer de client ni de chiffre.
59. **[relire]** Les cas clients cités sont réels (boutiques payées : vitrines « Nos commerçants »), avec leur accord implicite de vitrine, jamais de faux témoignage.
60. **[auto]** Au moins un lien sortant vers une source fiable quand l'article cite une règle, une loi ou un chiffre (economie.gouv.fr, service-public.fr, DGCCRF, INSEE, francenum.gouv.fr…).
61. **[relire]** Les liens sortants vont vers des sites de confiance, jamais vers un concurrent direct sauf page comparatif.
62. **[auto]** Date de mise à jour (`modified`) renseignée et à moins de 12 mois ; tout article rafraîchi la change.
63. **[relire]** Ton honnête et sobre : pas de « meilleur logiciel du marché », pas de promesse de résultat.
64. **[gabarit]** Données structurées Organization, SoftwareApplication (prix des offres), Article (auteur, dates), BreadcrumbList.

## 7. Maillage interne (65 à 74)

65. **[auto]** Au moins 4 liens internes dans le texte vers d'autres articles ou pages métier.
66. **[auto]** Au moins un lien vers la page métier concernée (`/solutions/<métier>`) quand l'article vise un métier.
67. **[auto]** Au moins un lien vers la démo (`/inscription`) dans le texte, en plus du bloc final.
68. **[auto]** Les textes de lien sont descriptifs (pas de « cliquez ici », « ici », « cet article »).
69. **[auto]** Aucun lien interne cassé (chaque `/blog/<slug>` pointé existe).
70. **[auto]** L'article reçoit au moins 2 liens depuis d'autres articles (lien entrant) : en ajouter dans 2 articles du même groupe à la publication.
71. **[relire]** Le lien vers la page pilier du groupe de sujets est présent.
72. **[gabarit]** Le bloc « À lire aussi » propose des articles du même métier ou du même groupe (pas seulement les plus récents).
73. **[gabarit]** Fil d'Ariane Accueil › Blog › Article, en HTML et en données structurées.
74. **[relire]** Pas plus d'un lien vers la même page dans le corps du texte.

## 8. Images et médias (75 à 81)

75. **[auto]** Au moins une image utile dans l'article (photo de commerce, capture de la boutique Marchéo, schéma, tableau illustré), placée après l'introduction.
76. **[auto]** Chaque image a un texte alternatif (`![texte](…)`) qui décrit l'image en une phrase, avec le mot-clé si c'est naturel.
77. **[relire]** Les images sont libres de droits (Unsplash via le connecteur, ou captures de Marchéo) ; jamais la photo d'un produit présentée comme celle d'un autre, jamais une photo de personne réelle identifiable sans droit.
78. **[relire]** Les images sont compressées (WebP ou JPG, moins de 200 Ko, largeur 1200 px au plus) et rangées dans `assets/blog/<slug>/`.
79. **[relire]** Le nom de fichier de l'image est descriptif (`click-and-collect-fromagerie-comptoir.webp`).
80. **[relire]** Pas de texte important uniquement dans une image (les moteurs ne le lisent pas).
81. **[relire]** Une vidéo YouTube de Marchéo est intégrée quand il en existe une sur le sujet.

## 9. FAQ et optimisation pour les IA (GEO) (82 à 92)

82. **[auto]** Une FAQ de 4 à 6 questions dans le front matter (elle produit le balisage FAQPage).
83. **[auto]** Chaque réponse de FAQ fait 25 à 90 mots et se suffit à elle-même.
84. **[relire]** Les questions de la FAQ viennent des suggestions Google (« Autres questions posées »), des relevés IA et de ce que demandent les commerçants à Paul.
85. **[auto]** Au moins une question de FAQ porte sur le prix ou le coût.
86. **[relire]** Les phrases importantes sont « citables » : un fait, un chiffre, un nom, en une phrase autonome (« Marchéo coûte 39 € par mois, sans commission ni engagement »).
87. **[relire]** Les mêmes chiffres partout : article, FAQ, `llms.txt`, page tarifs.
88. **[auto]** Si l'article répond à une question de la rotation IA, cette question figure mot pour mot en H2 ou en FAQ.
89. **[gabarit]** L'article figure dans `llms.txt`, `llms-full.txt` et le sitemap dès sa publication.
90. **[relire]** Les entités sont nommées complètement au moins une fois (Marchéo, marchéo.fr, logiciel français de click & collect pour commerces de bouche).
91. **[relire]** Les comparaisons se font en tableau, avec les mêmes colonnes que celles qu'utilisent les IA (prix, commission, matériel, vente au poids, créneaux, livraison).
92. **[relire]** Les questions de marque (Marchéo, prix, Uber Eats) ont leur réponse exacte quelque part sur le site, et l'article y renvoie quand c'est utile.

## 10. Technique, indexation et suivi (93 à 100)

93. **[gabarit]** Page HTML statique, rapide, lisible sur mobile, sans défilement horizontal (vérifier les tableaux larges sur mobile).
94. **[auto]** Le front matter est complet : title, titre_court si le titre est long, description, date, rubrique, keywords, metiers, faq.
95. **[gabarit]** Robots des IA autorisés (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot) et sitemap à jour.
96. **[relire]** IndexNow lancé après chaque publication ou mise à jour (`python seo/indexnow.py`), et demande d'indexation dans Search Console quand l'extension Chrome le permet.
97. **[relire]** Après publication, la page en ligne répond 200, s'affiche correctement et son titre apparaît dans `/blog`.
98. **[relire]** Un article rafraîchi garde son adresse, met à jour `modified`, sa réponse en tête et sa FAQ, et gagne au moins un lien interne vers un article récent.
99. **[relire]** Suivi : position et impressions dans Search Console à J+14 et J+30, citations IA dans `seo/visibilite-ia.md` ; un article sans impressions à J+30 est retravaillé (titre, réponse en tête, liens entrants).
100. **[relire]** Rien n'est publié qui contredise un autre article ou la page tarifs : en cas de doute, vérifier dans le code et la page en ligne, et sinon ne pas l'écrire.
