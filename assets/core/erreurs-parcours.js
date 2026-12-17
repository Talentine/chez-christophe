// ============================================================
// Marchéo · Signalement des erreurs vues par un client pendant la commande
// (création de compte, connexion, panier, carte, paiement).
//
// Chaque erreur est enregistrée dans la table erreurs_parcours (clé publique, insertion seule).
// Si la boutique est payante, la base prévient Paul tout de suite (SMS + mail, fonction alerte-parcours).
//
// Usage : window.MarcheoErreurs.signaler(etape, message, gravite)
//   gravite 'systeme' : le site ou un service a échoué → alerte immédiate
//           'client'  : saisie du client (carte incomplète, mot de passe…) → alerte si ça se répète
//           'refus'   : carte refusée par la banque ou Stripe → enregistré seulement
// Les bugs JavaScript de nos propres fichiers sont aussi signalés (étape 'script').
// ============================================================
(function () {
  var SB_URL = 'https://epvdzhzwfmtnioedyfgm.supabase.co';
  var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVwdmR6aHp3Zm10bmlvZWR5ZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY0NDYwMTgsImV4cCI6MjA5MjAyMjAxOH0.NnMHas3OCJxfqQW3lUG9LDrklsuO_c9-Xpm41K5q1uc';
  var RESERVES = ['inscription', 'admin', 'app', 'catalogue', 'panier', 'compte', 'blog', 'solutions', 'faq', 'cgv', 'legal'];
  var envoyees = 0;
  var dejaVu = {};

  function slugCourant() {
    try {
      var cfg = window.__CONFIG__;
      if (cfg && cfg.slug) return String(cfg.slug);
      var q = new URLSearchParams(location.search).get('slug');
      if (q) return q;
      var seg = location.pathname.split('/').filter(Boolean)[0];
      if (seg && seg.indexOf('.') < 0 && RESERVES.indexOf(seg) < 0) return seg;
    } catch (e) {}
    return null;
  }

  function signaler(etape, message, gravite) {
    try {
      if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === 'file:') return;
      var cle = etape + '|' + message;
      if (dejaVu[cle] || envoyees >= 8) return; // une même erreur une seule fois par page
      dejaVu[cle] = true;
      envoyees++;
      var controle = false;
      try { controle = localStorage.getItem('marcheo_controle') === '1'; } catch (e) {}
      var cfg = window.__CONFIG__;
      var corps = {
        etape: String(etape || 'inconnue').slice(0, 40),
        gravite: ['systeme', 'client', 'refus'].indexOf(gravite) >= 0 ? gravite : 'systeme',
        message: String(message || '').slice(0, 300),
        page: (location.pathname || '').slice(0, 200),
        appareil: (navigator.userAgent || '').slice(0, 160),
        slug: slugCourant(),
        commercant_id: (cfg && cfg.business && cfg.business.id) || null,
        controle: controle,
      };
      fetch(SB_URL + '/rest/v1/erreurs_parcours', {
        method: 'POST',
        headers: { 'apikey': SB_KEY, 'Authorization': 'Bearer ' + SB_KEY, 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
        body: JSON.stringify(corps),
        keepalive: true,
      }).catch(function () {});
    } catch (e) {}
  }

  window.MarcheoErreurs = { signaler: signaler };

  // Bugs JavaScript de nos propres fichiers (scripts tiers et extensions ignorés).
  window.addEventListener('error', function (ev) {
    try {
      var f = String((ev && ev.filename) || '');
      if (!f || f.indexOf(location.origin) !== 0 || !ev.message) return;
      signaler('script', ev.message + ' @ ' + f.replace(location.origin, '').split('?')[0] + ':' + (ev.lineno || 0), 'systeme');
    } catch (e) {}
  });
})();
