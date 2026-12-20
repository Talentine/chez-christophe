// ============================================================
// Pages publiques d'une boutique (/:slug, /:slug/catalogue, /:slug/notre-histoire)
// rendues côté serveur pour le SEO.
//
// Le HTML statique (boutique.html, catalogue.html, notre-histoire.html) est servi
// tel quel, mais avec, déjà écrits dans le <head> : titre, description, canonique,
// robots, Open Graph et fiche LocalBusiness (JSON-LD), plus un résumé lisible sans
// JavaScript (<noscript>) pour Bing et les robots des IA.
//
// Indexation : seules les boutiques payées (actif + abonnement_actif, non supprimées,
// hors boutiques d'exemple) sont en « index ». Démos, exemples et slugs inconnus
// restent accessibles mais en « noindex, follow ».
// Toute erreur → on renvoie le HTML d'origine, sans rien casser.
// ============================================================
import { readFileSync } from 'fs';
import path from 'path';

const SUPABASE_URL = 'https://epvdzhzwfmtnioedyfgm.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVwdmR6aHp3Zm10bmlvZWR5ZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY0NDYwMTgsImV4cCI6MjA5MjAyMjAxOH0.NnMHas3OCJxfqQW3lUG9LDrklsuO_c9-Xpm41K5q1uc';
const HOST = 'https://marchéo.fr';

const FICHIERS = { boutique: 'boutique.html', catalogue: 'catalogue.html', 'notre-histoire': 'notre-histoire.html' };

const METIERS = {
  primeur:      { label: 'Primeur',       nom: 'primeur',        schema: 'GroceryStore' },
  epicerie:     { label: 'Épicerie fine', nom: 'épicerie fine',  schema: 'GroceryStore' },
  boucherie:    { label: 'Boucherie',     nom: 'boucherie',      schema: 'Store' },
  boulangerie:  { label: 'Boulangerie',   nom: 'boulangerie',    schema: 'Bakery' },
  poissonnerie: { label: 'Poissonnerie',  nom: 'poissonnerie',   schema: 'Store' },
  fromagerie:   { label: 'Fromagerie',    nom: 'fromagerie',     schema: 'Store' },
  traiteur:     { label: 'Traiteur',      nom: 'traiteur',       schema: 'FoodEstablishment' },
  fleuriste:    { label: 'Fleuriste',     nom: 'fleuriste',      schema: 'Florist' },
  restaurant:   { label: 'Restaurant',    nom: 'restaurant',     schema: 'Restaurant' },
  pizzeria:     { label: 'Pizzeria',      nom: 'pizzeria',       schema: 'Restaurant' },
  fastfood:     { label: 'Restauration rapide', nom: 'restauration rapide', schema: 'FastFoodRestaurant' },
  autre:        { label: 'Commerce',      nom: 'commerce',       schema: 'Store' },
};
const JOURS = ['lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche'];
const JOURS_EN = { lundi:'Monday', mardi:'Tuesday', mercredi:'Wednesday', jeudi:'Thursday', vendredi:'Friday', samedi:'Saturday', dimanche:'Sunday' };

const cacheHtml = {};
// Lit le HTML embarqué avec la fonction (vercel.json → includeFiles) ;
// à défaut, le récupère sur le site lui-même (fichier statique).
async function lireHtml(page, req) {
  if (cacheHtml[page]) return cacheHtml[page];
  try {
    cacheHtml[page] = readFileSync(path.join(process.cwd(), FICHIERS[page]), 'utf8');
  } catch (e) {
    const hote = req.headers?.['x-forwarded-host'] || req.headers?.host || 'xn--marcho-fva.fr';
    const r = await fetch('https://' + hote + '/' + FICHIERS[page]);
    if (!r.ok) throw new Error('html ' + r.status);
    cacheHtml[page] = await r.text();
  }
  return cacheHtml[page];
}

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const propre = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const couper = (s, n) => {
  s = propre(s);
  if (s.length <= n) return s;
  const c = s.slice(0, n - 1).replace(/\s+\S*$/, '').replace(/[\s,;:–-]+$/, '');
  return /[.!?…]$/.test(c) ? c : c + '…';
};
const casse = s => { s = propre(s); return s && s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s; };
// Ville saisie en minuscules (« toulon ») → « Toulon »
const PETITS = new Set(['sur','sous','en','le','la','les','de','du','des','lès','lez','et','aux','au']);
const villeAffichee = v => {
  v = propre(v);
  if (!v || v !== v.toLowerCase()) return v;          // casse déjà saisie : on n'y touche pas
  return v.split(/([\s-])/).map((w, i) => (i > 0 && PETITS.has(w)) || /^[\s-]$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join('');
};

async function sb(chemin) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/' + chemin, {
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }, signal: ctrl.signal,
    });
    return r.ok ? await r.json() : null;
  } finally { clearTimeout(t); }
}

// Remplace la première balise qui correspond, sinon l'ajoute avant </head>
function poser(html, regex, balise) {
  return regex.test(html) ? html.replace(regex, balise) : html.replace('</head>', balise + '\n</head>');
}

function construire(html, page, b, produits) {
  const slug = b.slug;
  const m0 = METIERS[b.business_type] || { label: 'Commerce', nom: 'commerce', schema: 'LocalBusiness' };
  const lm = propre(b.business_config && b.business_config.label_metier);
  const m = lm ? { ...m0, label: lm, nom: lm.toLowerCase() } : m0;
  const nom = propre(b.nom_boutique) || 'Boutique';
  const ville = villeAffichee(b.ville);
  const indexable = b.actif === true && b.abonnement_actif === true && !b.supprime_at && b.is_fixture !== true && b.est_demo_ambassadeur !== true;
  const suffixe = page === 'boutique' ? '' : '/' + page;
  const url = HOST + '/' + slug + suffixe;
  const lieu = ville ? ' à ' + ville : '';

  const modes = [b.option_click_collect !== false ? 'click & collect' : null, b.option_livraison ? 'livraison à domicile' : null].filter(Boolean).join(' et ') || 'commande en ligne';
  const accroche = propre(b.description || b.texte_histoire || '');
  const exemples = produits.slice(0, 4).map(casse).filter(Boolean);

  let titre, description;
  if (page === 'catalogue') {
    titre = `Catalogue ${nom} · ${m.label}${lieu} · Commande en ligne`;
    description = `Tous les produits de ${nom}, ${m.nom}${lieu}${exemples.length ? ' : ' + exemples.join(', ') : ''}. Commandez en ligne en ${modes}.`;
  } else if (page === 'notre-histoire') {
    titre = `Notre histoire · ${nom}, ${m.nom}${lieu}`;
    description = couper(b.texte_histoire, 150) || `L'histoire de ${nom}, ${m.nom}${lieu} : le savoir-faire, les produits et l'équipe. Commandez en ligne en ${modes}.`;
  } else {
    titre = `${nom} · ${m.label}${lieu} · Commande en ligne`;
    description = `${nom}, ${m.nom}${lieu}${b.code_postal ? ' (' + b.code_postal + ')' : ''}. ${accroche ? accroche + ' ' : ''}Commandez en ligne en ${modes}${exemples.length ? ' : ' + exemples.join(', ') : ''}.`;
  }
  if (titre.length > 70) titre = titre.replace(/ · Commande en ligne$/, '');
  titre = couper(titre, 70);
  description = couper(description, 160);

  const image = b.hero_photo_url || b.photo_banniere_url || b.logo_url || (HOST + '/api/og?slug=' + encodeURIComponent(slug));

  // Fiche commerce (même @id que celle posée par le JavaScript de la page, qui la remplace ensuite)
  const ld = {
    '@context': 'https://schema.org',
    '@type': m.schema,
    '@id': HOST + '/' + slug + '#business',
    name: nom,
    url: HOST + '/' + slug,
    image,
    description: couper(b.description || b.texte_histoire || `${nom}, ${m.nom}${lieu}. Commande en ligne en ${modes}.`, 300),
    priceRange: '€€',
  };
  if (b.adresse || ville || b.code_postal) {
    ld.address = { '@type': 'PostalAddress', addressCountry: b.pays === 'BE' ? 'BE' : 'FR' };
    if (b.adresse) ld.address.streetAddress = propre(b.adresse);
    if (b.code_postal) ld.address.postalCode = propre(b.code_postal);
    if (ville) ld.address.addressLocality = ville;
  }
  if (b.telephone) ld.telephone = propre(b.telephone);
  const lat = b.latitude ?? b.adresse_latitude, lng = b.longitude ?? b.adresse_longitude;
  if (lat && lng) ld.geo = { '@type': 'GeoCoordinates', latitude: Number(lat), longitude: Number(lng) };
  const h = b.horaires && typeof b.horaires === 'object' ? b.horaires : {};
  const ouvertures = JOURS.filter(j => h[j]?.ouvert && h[j]?.debut && h[j]?.fin)
    .map(j => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/' + JOURS_EN[j], opens: h[j].debut, closes: h[j].fin }));
  if (ouvertures.length) ld.openingHoursSpecification = ouvertures;
  if (b.instagram || b.facebook) {
    ld.sameAs = [b.instagram, b.facebook].filter(Boolean).map(s => {
      s = propre(s);
      if (/^https?:\/\//.test(s)) return s;
      return s.includes('facebook') ? 'https://' + s.replace(/^\/+/, '') : 'https://www.instagram.com/' + s.replace(/^@/, '').replace(/^.*instagram\.com\//, '');
    });
  }
  const jsonLd = JSON.stringify(ld).replace(/</g, '\\u003c');

  // Résumé sans JavaScript, avec le même contenu que la page
  const horairesTxt = JOURS.filter(j => h[j]?.ouvert && h[j]?.debut && h[j]?.fin).map(j => `${j} ${h[j].debut}–${h[j].fin}`).join(', ');
  const noscript = `<noscript><div style="max-width:720px;margin:24px auto;padding:0 16px;font-family:system-ui,sans-serif">
<h1>${esc(nom)}, ${esc(m.nom)}${esc(lieu)}</h1>
${accroche ? `<p>${esc(couper(accroche, 400))}</p>` : ''}
<p>Commande en ligne en ${esc(modes)}.</p>
${(b.adresse || ville) ? `<p>Adresse : ${esc([propre(b.adresse), [propre(b.code_postal), ville].filter(Boolean).join(' ')].filter(Boolean).join(', '))}</p>` : ''}
${b.telephone ? `<p>Téléphone : ${esc(propre(b.telephone))}</p>` : ''}
${horairesTxt ? `<p>Horaires : ${esc(horairesTxt)}</p>` : ''}
${produits.length ? `<h2>Produits</h2><ul>${produits.slice(0, 40).map(p => `<li>${esc(casse(p))}</li>`).join('')}</ul>` : ''}
<p><a href="/${esc(slug)}">Accueil</a> · <a href="/${esc(slug)}/catalogue">Catalogue</a> · <a href="/${esc(slug)}/notre-histoire">Notre histoire</a></p>
<p>Boutique en ligne propulsée par <a href="https://marchéo.fr/">Marchéo</a>.</p>
</div></noscript>`;

  const robots = indexable ? 'index, follow, max-image-preview:large' : 'noindex, follow';

  html = poser(html, /<title[^>]*>[\s\S]*?<\/title>/i, `<title id="docTitle" data-ssr="1">${esc(titre)}</title>`);
  html = poser(html, /<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${esc(description)}">`);
  html = poser(html, /<meta\s+name="robots"[^>]*>/i, `<meta name="robots" content="${robots}">`);
  html = poser(html, /<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(url)}">`);
  html = poser(html, /<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${esc(titre)}">`);
  html = poser(html, /<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${esc(description)}">`);
  html = poser(html, /<meta\s+property="og:image"[^>]*>/i, `<meta property="og:image" content="${esc(image)}">`);
  html = poser(html, /<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${esc(url)}">`);
  html = poser(html, /<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${esc(titre)}">`);
  html = poser(html, /<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${esc(description)}">`);
  // Photo du haut de page demandée dès le début du chargement (affichage plus rapide)
  if (b.hero_photo_url) html = html.replace('</head>', `<link rel="preload" as="image" href="${esc(b.hero_photo_url)}" fetchpriority="high">\n</head>`);
  html = html.replace('</head>', `<script type="application/ld+json" id="m-localbusiness-ld">${jsonLd}</script>\n</head>`);
  html = html.replace(/<body([^>]*)>/i, `<body$1>\n${noscript}`);
  return html;
}

export default async function handler(req, res) {
  const page = FICHIERS[req.query?.page] ? req.query.page : 'boutique';
  const slug = String(req.query?.slug || '').toLowerCase();
  let html;
  try { html = await lireHtml(page, req); } catch (e) { res.status(500).send('Page indisponible, rechargez dans un instant.'); return; }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400');

  try {
    if (!/^[a-z0-9-]{1,80}$/.test(slug)) throw new Error('slug');
    const champs = 'id,slug,nom_boutique,business_type,ville,code_postal,adresse,telephone,description,slogan,texte_histoire,horaires,hero_photo_url,photo_banniere_url,logo_url,instagram,facebook,pays,latitude,longitude,adresse_latitude,adresse_longitude,option_click_collect,option_livraison,business_config,actif,abonnement_actif,is_fixture,est_demo_ambassadeur,supprime_at';
    const arr = await sb('commercants?slug=eq.' + encodeURIComponent(slug) + '&select=' + champs + '&limit=1');
    // Base en erreur (réponse non OK) : ce n'est pas une boutique inconnue → page de secours ci-dessous
    if (!arr) throw new Error('base');
    const b = arr[0];
    if (!b) {
      // Slug inconnu : la page affiche « boutique introuvable » → pas d'indexation
      res.status(200).send(poser(html, /<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="noindex, follow">'));
      return;
    }
    let produits = [];
    try {
      const cat = await sb('catalogue?commercant_id=eq.' + b.id + '&actif=eq.true&select=nom_custom,produits_base(nom)&order=mise_en_avant.desc.nullslast,ordre_affichage.asc.nullslast&limit=60');
      produits = [...new Set((cat || []).map(c => propre(c.nom_custom || c.produits_base?.nom)).filter(Boolean))];
    } catch (e) {}
    res.status(200).send(construire(html, page, b, produits));
  } catch (e) {
    // Page de secours (base lente ou en erreur) : le navigateur charge la boutique lui-même.
    // Jamais gardée en cache, sinon tous les visiteurs et la surveillance la reçoivent pendant 5 minutes.
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(html);
  }
}
