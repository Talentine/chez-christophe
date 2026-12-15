/* Marchéo — pop-up « Offre de Noël » (code NOEL, table codes_promo)
 * -15 % sur les frais d'installation + 2 mois d'abonnement offerts, jusqu'au 31 décembre 2026 inclus.
 *
 * Quand : seulement sur les pages publiques de Marchéo (accueil, solutions, blog, FAQ, à propos, outils),
 * jamais sur les boutiques des commerçants, les démos, l'inscription ou le compte.
 * Après 40 s de lecture cumulée (onglet visible, sur toutes les pages de la visite), au premier moment
 * calme (pas de défilement depuis 1 s, aucun champ en cours de saisie, bandeau cookies fermé).
 * Pourquoi 40 s (mesures analytics_events, 30 jours, hors pub YouTube) : la moitié des visiteurs partent
 * avant 6 s ; ceux qui cliquent d'eux-mêmes sur « Créer ma démo » le font vers 17 s ; les visiteurs qui
 * restent plus de 30 s restent 54 s en médiane. À 40 s, on attrape les hésitants sans gêner les décidés.
 *
 * Une seule fois par visiteur (localStorage). Disparaît seul après le 31 décembre.
 * Le code est mémorisé : il est pré-rempli et vérifié à l'inscription (inscription.html lit marcheo_code_promo).
 * Test : ajouter ?promo=voir à l'adresse pour l'afficher tout de suite (sans rien mémoriser).
 */
(function () {
  var OFFRE = {
    code: 'NOEL',
    fin: new Date('2026-12-31T23:59:59+01:00'),
    lien: '/inscription.html?code=NOEL&offre=clickcollect'
  };
  var CLE_VU = 'marcheo_popup_noel_vu';
  var CLE_TEMPS = 'marcheo_popup_noel_temps';
  var SEUIL_MS = 40000;

  if (Date.now() > OFFRE.fin.getTime()) return;

  var params;
  try { params = new URLSearchParams(location.search); } catch (e) { params = null; }
  var forcer = !!(params && params.get('promo') === 'voir');
  if (params && (params.get('demo') === '1' || params.get('nopromo') === '1')) return;

  // Uniquement les pages marketing de Marchéo (ceinture et bretelles : le script n'est inclus que là).
  var chemin = location.pathname.replace(/\/+$/, '') || '/';
  var autorise = chemin === '/' || /^\/(landing|a-propos|faq|sans-commission|blog)(\.html)?$/.test(chemin) ||
    /^\/(blog|solutions|outils)(\/|$)/.test(chemin);
  if (!autorise && !forcer) return;
  var hote = location.hostname;
  var hoteMarcheo = /(^|\.)(xn--marcho-fva\.fr|marchéo\.fr|marcheo\.pro)$/.test(hote) || /\.vercel\.app$/.test(hote) ||
    hote === 'localhost' || hote === '127.0.0.1' || hote === '';
  if (!hoteMarcheo) return;

  function lire(cle, stockage) { try { return stockage.getItem(cle); } catch (e) { return null; } }
  function ecrire(cle, val, stockage) { try { stockage.setItem(cle, val); } catch (e) {} }
  if (!forcer && lire(CLE_VU, localStorage)) return;

  function suivre(ev, meta) {
    try { if (window.MarcheoAnalytics) window.MarcheoAnalytics.track(ev, Object.assign({ code: OFFRE.code, page: chemin }, meta || {})); } catch (e) {}
  }

  function joursRestants() {
    var j = Math.ceil((OFFRE.fin.getTime() - Date.now()) / 86400000);
    return Math.max(j, 1);
  }

  var css = '' +
    '.mnoel-voile{position:fixed;inset:0;z-index:2147483000;background:rgba(10,20,40,.55);display:flex;align-items:center;justify-content:center;padding:16px;opacity:0;transition:opacity .3s ease}' +
    '.mnoel-voile.on{opacity:1}' +
    '.mnoel{position:relative;width:100%;max-width:440px;max-height:calc(100vh - 32px);overflow:auto;background:#fff;border-radius:20px;box-shadow:0 30px 70px rgba(10,20,40,.35);font-family:Manrope,system-ui,-apple-system,sans-serif;color:#0A1428;transform:translateY(18px);transition:transform .35s cubic-bezier(.2,.8,.2,1)}' +
    '.mnoel-voile.on .mnoel{transform:none}' +
    '.mnoel:focus{outline:none}' +
    '.mnoel-haut{position:relative;background:#0F2C52;color:#fff;padding:30px 28px 26px;overflow:hidden}' +
    '.mnoel-haut svg{position:absolute;right:-18px;top:-14px;width:150px;height:150px;opacity:.09;pointer-events:none}' +
    '.mnoel h2{position:relative;font-size:25px;line-height:1.2;font-weight:800;letter-spacing:-.02em;margin:0;color:#fff;max-width:330px}' +
    '.mnoel-sous{position:relative;margin:10px 0 0;font-size:14.5px;line-height:1.5;color:rgba(255,255,255,.82)}' +
    '.mnoel-x{position:absolute;z-index:1;top:12px;right:12px;width:36px;height:36px;border-radius:50%;border:0;background:rgba(255,255,255,.12);color:#fff;font-size:20px;line-height:36px;text-align:center;cursor:pointer;padding:0;font-family:inherit}' +
    '.mnoel-x:hover{background:rgba(255,255,255,.24)}' +
    '.mnoel-corps{padding:22px 28px 24px}' +
    '.mnoel-chiffres{display:grid;grid-template-columns:1fr 1fr;gap:12px}' +
    '.mnoel-chiffre{border:1px solid #E5E2D8;border-radius:14px;padding:14px 12px 12px;text-align:center;background:#FBFAF7}' +
    '.mnoel-chiffre b{display:block;font-size:32px;line-height:1;font-weight:800;letter-spacing:-.03em;color:#0F2C52}' +
    '.mnoel-chiffre.vert b{color:#3E9A22}' +
    '.mnoel-chiffre span{display:block;margin-top:7px;font-size:13px;line-height:1.35;color:#5A6478}' +
    '.mnoel-prix{margin:14px 0 0;font-size:14px;line-height:1.5;color:#3A4558;text-align:center}' +
    '.mnoel-prix s{color:#8A93A3}' +
    '.mnoel-prix strong{color:#0A1428}' +
    '.mnoel-code{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:18px 0 16px;padding:12px 14px;border:1.5px dashed #0F2C52;border-radius:12px}' +
    '.mnoel-code small{display:block;font-size:12.5px;color:#5A6478}' +
    '.mnoel-code strong{display:block;font-size:22px;font-weight:800;letter-spacing:.14em;color:#0F2C52;margin-top:2px}' +
    '.mnoel-copier{flex:none;border:0;background:#0F2C52;color:#fff;font-weight:700;font-size:13px;border-radius:9px;padding:9px 14px;cursor:pointer;font-family:inherit}' +
    '.mnoel-copier:hover{background:#1B3F6E}' +
    '.mnoel-copier.ok{background:#DDF3D2;color:#2D6E17}' +
    '.mnoel-cta{display:block;width:100%;box-sizing:border-box;text-align:center;background:#5BBE3A;color:#0A1428;font-weight:800;font-size:16.5px;border-radius:999px;padding:15px 18px;text-decoration:none;transition:background .15s ease,transform .15s ease}' +
    '.mnoel-cta:hover{background:#4FAE30;transform:translateY(-1px)}' +
    '.mnoel-note{margin:10px 0 0;font-size:12.5px;line-height:1.45;color:#5A6478;text-align:center}' +
    '.mnoel-non{display:block;margin:8px auto 0;border:0;background:none;color:#5A6478;font-size:13px;cursor:pointer;font-family:inherit;text-decoration:underline;padding:6px}' +
    '@media (max-width:400px){.mnoel-haut{padding:26px 22px 22px}.mnoel-corps{padding:20px 22px 20px}.mnoel h2{font-size:22px}.mnoel-chiffre b{font-size:28px}}' +
    '@media (prefers-reduced-motion:reduce){.mnoel-voile,.mnoel{transition:none}}';

  // Flocon dessiné au trait, en filigrane dans le bandeau bleu nuit.
  var flocon = '<svg viewBox="0 0 100 100" aria-hidden="true" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round">' +
    '<g id="mnoel-b"><path d="M50 8v84"/><path d="M50 22l-9-9M50 22l9-9M50 78l-9 9M50 78l9 9"/></g>' +
    '<use href="#mnoel-b" transform="rotate(60 50 50)"/><use href="#mnoel-b" transform="rotate(120 50 50)"/></svg>';

  var affiche = false;
  function afficher() {
    if (affiche || document.getElementById('mnoel')) return;
    affiche = true;
    if (!forcer) ecrire(CLE_VU, String(Date.now()), localStorage);

    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    var j = joursRestants();
    var o = document.createElement('div');
    o.className = 'mnoel-voile';
    o.id = 'mnoel';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.setAttribute('aria-labelledby', 'mnoel-titre');
    o.innerHTML =
      '<div class="mnoel">' +
        '<div class="mnoel-haut">' + flocon +
          '<button class="mnoel-x" type="button" aria-label="Fermer">×</button>' +
          '<h2 id="mnoel-titre">Pour Noël, votre site de commande vous coûte moins cher.</h2>' +
          '<p class="mnoel-sous">L\'offre est valable jusqu\'au 31 décembre. ' +
            (j <= 1 ? 'C\'est le dernier jour pour en profiter.' : 'Il vous reste ' + j + ' jours pour en profiter.') + '</p>' +
        '</div>' +
        '<div class="mnoel-corps">' +
          '<div class="mnoel-chiffres">' +
            '<div class="mnoel-chiffre"><b>-15&nbsp;%</b><span>sur les frais d\'installation</span></div>' +
            '<div class="mnoel-chiffre vert"><b>2&nbsp;mois</b><span>d\'abonnement offerts</span></div>' +
          '</div>' +
          '<p class="mnoel-prix">Avec l\'offre Click &amp; Collect, l\'installation passe à <strong>339,15&nbsp;€</strong> au lieu de <s>399&nbsp;€</s>, et les deux premiers mois à 39&nbsp;€ sont offerts.</p>' +
          '<div class="mnoel-code"><div><small>Votre code promo</small><strong>' + OFFRE.code + '</strong></div>' +
            '<button type="button" class="mnoel-copier">Copier le code</button></div>' +
          '<a class="mnoel-cta" href="' + OFFRE.lien + '">Créer ma démo</a>' +
          '<p class="mnoel-note">La démo est gratuite et le code s\'applique tout seul à l\'inscription.</p>' +
          '<button class="mnoel-non" type="button">Non merci</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(o);

    var dejaFocus = document.activeElement;
    function memoriserCode() { ecrire('marcheo_code_promo', OFFRE.code, localStorage); }
    function fermer(comment) {
      suivre('promo_noel_ferme', { comment: comment });
      o.classList.remove('on');
      document.removeEventListener('keydown', surTouche);
      setTimeout(function () { if (o.parentNode) o.parentNode.removeChild(o); }, 320);
      try { if (dejaFocus && dejaFocus.focus) dejaFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    function surTouche(e) { if (e.key === 'Escape') fermer('echap'); }

    o.querySelector('.mnoel-x').addEventListener('click', function () { fermer('croix'); });
    o.querySelector('.mnoel-non').addEventListener('click', function () { fermer('non_merci'); });
    o.addEventListener('click', function (e) { if (e.target === o) fermer('fond'); });
    document.addEventListener('keydown', surTouche);
    o.querySelector('.mnoel-copier').addEventListener('click', function () {
      var b = this;
      memoriserCode();
      try { navigator.clipboard.writeText(OFFRE.code); } catch (e) {}
      b.textContent = 'Copié ✓';
      b.classList.add('ok');
      suivre('promo_noel_copie');
    });
    o.querySelector('.mnoel-cta').addEventListener('click', function () {
      memoriserCode();
      suivre('promo_noel_clic');
    });

    requestAnimationFrame(function () { requestAnimationFrame(function () { o.classList.add('on'); }); });
    suivre('promo_noel_vue', { secondes: Math.round(tempsCumule() / 1000) });
    var boite = o.querySelector('.mnoel');
    boite.setAttribute('tabindex', '-1');
    setTimeout(function () { try { boite.focus({ preventScroll: true }); } catch (e) {} }, 350);
  }

  // ── Temps de lecture cumulé sur la visite (sessionStorage), seulement quand l'onglet est visible
  var cumulAvant = parseInt(lire(CLE_TEMPS, sessionStorage) || '0', 10) || 0;
  var debut = document.visibilityState === 'visible' ? Date.now() : 0;
  function tempsCumule() { return cumulAvant + (debut ? Date.now() - debut : 0); }
  function sauver() { ecrire(CLE_TEMPS, String(tempsCumule()), sessionStorage); }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { debut = Date.now(); }
    else { cumulAvant = tempsCumule(); debut = 0; sauver(); }
  });
  window.addEventListener('pagehide', sauver);

  // ── Moment calme : pas de défilement depuis 1 s, pas de saisie en cours, pas de bandeau cookies
  var dernierMouvement = 0;
  window.addEventListener('scroll', function () { dernierMouvement = Date.now(); }, { passive: true });
  window.addEventListener('touchmove', function () { dernierMouvement = Date.now(); }, { passive: true });
  function momentCalme() {
    if (Date.now() - dernierMouvement < 1000) return false;
    if (document.getElementById('mq-consent')) return false;
    var a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) return false;
    return true;
  }

  function demarrer() {
    if (forcer) { setTimeout(afficher, 400); return; }
    var minuterie = setInterval(function () {
      if (affiche) { clearInterval(minuterie); return; }
      if (document.visibilityState !== 'visible') return;
      if (tempsCumule() < SEUIL_MS) return;
      if (!momentCalme()) return;
      clearInterval(minuterie);
      sauver();
      afficher();
    }, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
  else demarrer();
})();
