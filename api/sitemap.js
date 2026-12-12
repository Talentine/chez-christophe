// ============================================================
// /sitemap.xml — généré dynamiquement depuis Supabase
// Liste les pages publiques + les boutiques payées (actif + abonnement actif, non supprimées).
// Démos, boutiques d'exemple (is_fixture) et démos ambassadeur n'y figurent pas :
// elles restent accessibles mais en noindex (voir api/page-boutique.js).
// Une boutique activée apparaît ici en moins d'une heure (cache), et IndexNow est
// prévenu à l'activation par le trigger Supabase commercants_indexnow_activation.
// Cache 1h sur Vercel Edge
// ============================================================

const SUPABASE_URL = 'https://epvdzhzwfmtnioedyfgm.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVwdmR6aHp3Zm10bmlvZWR5ZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY0NDYwMTgsImV4cCI6MjA5MjAyMjAxOH0.NnMHas3OCJxfqQW3lUG9LDrklsuO_c9-Xpm41K5q1uc';

import pagesSeo from '../seo/urls.js';   // pages métier, articles, À propos (générées par seo/build.py)

// Domaine en punycode : la spec sitemaps.org impose des URL échappées en ASCII
// et Google attend cette forme pour les domaines accentués. xn--marcho-fva.fr
// et marchéo.fr désignent le même domaine, le site continue de s'afficher avec
// l'accent (canonical, og:url) et les visiteurs ne voient aucune différence.
const HOST = 'https://xn--marcho-fva.fr';
const PAGES_STATIQUES = [
  { loc: '/',                    priority: '1.0', changefreq: 'weekly'  },
  { loc: '/inscription',         priority: '0.9', changefreq: 'monthly' },
  { loc: '/sans-commission',     priority: '0.8', changefreq: 'monthly' },
  { loc: '/outils/calcul-commission-plateforme', priority: '0.8', changefreq: 'monthly' },
  ...pagesSeo.map(loc => ({
    loc,
    priority: loc.startsWith('/solutions') ? '0.8' : loc === '/a-propos' ? '0.5' : '0.7',
    changefreq: loc.startsWith('/blog/') ? 'monthly' : 'weekly',
  })),
  { loc: '/blog',                priority: '0.7', changefreq: 'weekly'  },
  { loc: '/faq',                 priority: '0.6', changefreq: 'monthly' },
  { loc: '/ambassadeur',         priority: '0.5', changefreq: 'monthly' },
  { loc: '/notre-histoire',      priority: '0.4', changefreq: 'yearly'  },
  { loc: '/cgv',                 priority: '0.3', changefreq: 'yearly'  },
  { loc: '/confidentialite',     priority: '0.3', changefreq: 'yearly'  },
  { loc: '/charte',              priority: '0.3', changefreq: 'yearly'  },
  { loc: '/politique-annulation',priority: '0.3', changefreq: 'yearly'  },
  { loc: '/mentions-legales',    priority: '0.3', changefreq: 'yearly'  },
];

export default async function handler(req, res) {
  let boutiques = [];
  try {
    const r = await fetch(
      SUPABASE_URL + '/rest/v1/commercants?actif=eq.true&abonnement_actif=is.true&is_fixture=not.is.true&est_demo_ambassadeur=not.is.true&supprime_at=is.null&select=slug,created_at,abonnement_debut',
      { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY } }
    );
    if (r.ok) boutiques = await r.json();
  } catch (e) {
    // En cas d'erreur, on retourne le sitemap sans les boutiques
  }

  const today = new Date().toISOString().split('T')[0];

  const urls = [
    ...PAGES_STATIQUES.map(p => `
  <url>
    <loc>${HOST}${p.loc}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
  </url>`),
    ...boutiques.map(b => {
      const lastmod = [b.abonnement_debut, (b.created_at || '').split('T')[0]].filter(Boolean).sort().pop() || today;
      return `
  <url>
    <loc>${HOST}/${b.slug}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${HOST}/${b.slug}/notre-histoire</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>
  <url>
    <loc>${HOST}/${b.slug}/catalogue</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.6</priority>
  </url>`;
    }),
  ].join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.status(200).send(xml);
}
