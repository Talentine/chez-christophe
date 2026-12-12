# Articles « Nos commerçants » — une vitrine par boutique payée

Demandé par Paul le 29/11/2026 : pour chaque nouvelle boutique payée et activée,
un article de blog est publié **le lendemain** de l'activation.

## Visibilité (demande de Paul, 12/12/2026)

Les vitrines restent **indexées** (sitemap, llms.txt, IndexNow, balise robots index) mais ne sont
**pas affichées** aux visiteurs : ni dans la liste de `/blog`, ni sur les pages `/solutions/<métier>`,
ni dans « À lire aussi ». Pas de rubrique ni de page qui les regroupe (on verrait qu'il n'y a que
quelques boutiques). Au plus un lien discret dans le texte d'un guide du même métier.
`seo/build.py` s'en charge : ne pas rajouter de lien visible vers elles ailleurs.

## Quand

À chaque passage de la routine SEO quotidienne, **avant** l'article du jour.
Une vitrine ne remplace pas l'article SEO du jour : elle s'ajoute.

## 1. Repérer les boutiques à présenter

Supabase (projet `epvdzhzwfmtnioedyfgm`), lecture seule :

```sql
select slug, nom_boutique, business_type, ville, code_postal, adresse, abonnement_debut
from commercants
where actif and abonnement_actif and supprime_at is null
  and coalesce(is_fixture,false) = false and coalesce(est_demo_ambassadeur,false) = false
  and abonnement_debut <= (now() at time zone 'Europe/Paris')::date - 1
order by abonnement_debut;
```

Garde celles qui n'ont pas encore d'article : aucun fichier de `seo/articles/`
ne contient la ligne `boutique: <slug>`. Rien à faire → passe à la suite.

## 2. Réunir les faits (rien d'inventé)

- La fiche : `description`, `texte_histoire`, `horaires`, `option_click_collect`,
  `option_livraison`, `offre`, `instagram`, `facebook`.
- Le catalogue : rayons et produits actifs
  (`catalogue` + `produits_base` + `categories`, `actif = true`, mis en avant d'abord).
- Page publique de la boutique (marchéo.fr/<slug>) si besoin.
- Interdit : citations inventées, chiffres de ventes, nombre de commandes,
  prix (ils changent), prénoms des salariés, tout ce qui vient d'un échange privé
  avec le commerçant, dire qu'il est « client » ou ce qu'il a payé.

## 3. Écrire l'article

Fichier `seo/articles/<slug>-<ville>-commande-en-ligne.md` (adapter : marché,
quartier…), sur le modèle de `boucherie-pantalacci-propriano-commande-en-ligne.md`
et `arnaud-givry-primeur-marche-cristal-toulouse.md` :

- front matter : `title`, `meta_title` (≤ 60 car.), `titre_court` (« Nom, Ville »),
  `description` (≤ 160 car.), `date` (jour de publication), `rubrique: Nos commerçants`,
  `boutique: <slug>`, `emoji`, `keywords` (requêtes locales : « <métier> <ville> »,
  nom du commerce, spécialités + ville), `metiers` (un seul : le métier de la boutique),
  `faq` (3 questions factuelles : comment commander, où/quand, livraison ou non).
- 500 à 800 mots, unique : où il est, ce qu'on trouve (rayons, spécialités
  réelles du catalogue), comment commander étape par étape, pourquoi la commande
  en ligne sert ce commerce (sans inventer), puis un court paragraphe pour les
  commerçants du même métier (liens `/solutions/<métier>`, le guide
  `/blog/click-and-collect-<métier>` s'il existe, `/inscription`).
- Liens obligatoires vers `/<slug>` et `/<slug>/catalogue`, texte du lien = nom de la boutique.
- Ton : celui du blog (clair, concret, phrases courtes), en français.

## 4. Publier

`python seo/build.py`, vérifier l'article généré (titre, liens, canonique),
commit + push sur `main` comme pour l'article du jour, puis `python seo/indexnow.py`.
Mentionner la vitrine dans le rapport du jour (`seo/rapports/AAAA-MM-JJ.md`).

## Déjà en place (ne pas refaire)

- Pages boutique rendues côté serveur : `api/page-boutique.js` (titre, description,
  canonique, fiche LocalBusiness ; noindex pour les démos et exemples).
- Sitemap : boutiques payées uniquement (`api/sitemap.js`).
- IndexNow prévenu à l'activation par le trigger Supabase
  `commercants_indexnow_activation`.
