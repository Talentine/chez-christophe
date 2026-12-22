/* Réseaux sociaux — admin Marchéo (version simple).
 *
 * 6 onglets, chacun utile :
 *   Vue d'ensemble   ce qui a marché (nos meilleurs réels), nos performances sur 30 jours, ce que fait l'outil.
 *   À valider        les conseils stories du soir, à valider avant 21 h.
 *   Studio           les réels en préparation : à tourner → en montage → prêts → publiés.
 *   Long format      nos vidéos YouTube et les extraits à en tirer.
 *   Tendances        les 10 vidéos de la niche à refaire à la manière de Marchéo (sans facecam), choisies chaque lundi.
 *   Connexion        Meta (Instagram + Facebook) et l'extension du PC.
 *
 * Données : fonction serveur public.social_crm (admin), tables social_contenus / social_projets / social_tendances
 * (RLS admin), fonction Edge social-meta (Graph API).
 */
(function () {
  'use strict';

  var URL_SB = 'https://epvdzhzwfmtnioedyfgm.supabase.co';
  var CLE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVwdmR6aHp3Zm10bmlvZWR5ZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY0NDYwMTgsImV4cCI6MjA5MjAyMjAxOH0.NnMHas3OCJxfqQW3lUG9LDrklsuO_c9-Xpm41K5q1uc';

  var ONGLETS = [['apercu', 'Vue d\'ensemble'], ['valider', 'À valider'], ['studio', 'Studio'], ['long', 'Long format'], ['tendances', 'Tendances de la semaine'], ['connexion', 'Connexion']];
  var COLONNES = [
    ['tourner', 'À tourner', ['idee', 'script', 'tournage'], 'idee'],
    ['montage', 'En montage', ['montage'], 'montage'],
    ['pret', 'À vérifier', ['pret'], 'pret'],
    ['programme', 'Programmé', ['programme'], null],
    ['publie', 'Publié', ['publie', 'analyse'], null]
  ];
  var TYPES_ACCROCHE = ['Étiquette', 'Conditionnelle', 'Ordre', 'Affirmation choc', 'Question', 'Chiffre', 'Récit', 'Scène', 'Prix', 'Secret', 'Avant/Après', 'Liste'];
  var R = { onglet: 'apercu', racine: null, cache: {}, periode: 'tout' };

  // ───────────────────────────── Outils ─────────────────────────────
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function lienSur(u) { return /^https:\/\//i.test(String(u || '')) ? esc(u) : ''; }
  function nb(v) { var n = Number(v); return v != null && v !== '' && isFinite(n) ? n.toLocaleString('fr-FR') : '—'; }
  function dt(v, heure) {
    if (!v) return '—';
    var d = new Date(v); if (isNaN(d)) return '—';
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + (heure ? ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '');
  }
  function depuis(v) {
    if (!v) return '—';
    var m = Math.round((Date.now() - new Date(v).getTime()) / 60000);
    if (m < 1) return 'à l\'instant'; if (m < 60) return 'il y a ' + m + ' min';
    var h = Math.round(m / 60); if (h < 48) return 'il y a ' + h + ' h';
    return 'il y a ' + Math.round(h / 24) + ' j';
  }
  function jeton() {
    try { if (typeof sessionAdmin !== 'undefined' && sessionAdmin) return sessionAdmin; } catch (e) {}
    try { var s = JSON.parse(localStorage.getItem('session_admin') || 'null'); if (s && s.access_token) return s.access_token; } catch (e) {}
    return null;
  }
  function toast(m) { var t = document.createElement('div'); t.className = 'rs-toast'; t.textContent = m; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2800); }
  async function api(op, p) {
    var r = await fetch(URL_SB + '/rest/v1/rpc/social_crm', { method: 'POST', headers: { apikey: CLE_ANON, Authorization: 'Bearer ' + (jeton() || CLE_ANON), 'Content-Type': 'application/json' }, body: JSON.stringify({ p_op: op, p: p || {} }) });
    var j = await r.json().catch(function () { return null; });
    if (!r.ok) throw new Error((j && (j.message || j.error)) || ('Erreur ' + r.status));
    return j;
  }
  async function rest(methode, chemin, corps, prefer) {
    var h = { apikey: CLE_ANON, Authorization: 'Bearer ' + (jeton() || CLE_ANON), 'Content-Type': 'application/json' };
    if (prefer) h.Prefer = prefer;
    var r = await fetch(URL_SB + '/rest/v1/' + chemin, { method: methode, headers: h, body: corps == null ? undefined : JSON.stringify(corps) });
    var t = await r.text(); var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
    if (!r.ok) throw new Error((j && (j.message || j.hint)) || ('Erreur ' + r.status));
    return j;
  }
  async function meta(action, corps) {
    var r = await fetch(URL_SB + '/functions/v1/social-meta', { method: 'POST', headers: { apikey: CLE_ANON, Authorization: 'Bearer ' + (jeton() || ''), 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: action }, corps || {})) });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error || ('Erreur ' + r.status));
    return j;
  }
  function el(html) { var d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }
  function zone() { return R.racine && R.racine.querySelector('#rsContenu'); }
  function tag(t, c) { return '<span class="rs-tag ' + (c || '') + '">' + esc(t) + '</span>'; }
  function texteDe(t) { if (t == null) return ''; if (Array.isArray(t)) return t.join('\n'); if (typeof t === 'string') return t; return JSON.stringify(t); }
  function opts(liste, val) { return liste.map(function (o) { var v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join(''); }
  function aller(o) { R.onglet = o; try { localStorage.setItem('rs_onglet', o); } catch (e) {} dessinerOnglets(); afficher(); }
  function panneau(html) {
    var v = el('<div class="rs-voile rs"><div class="rs-panneau">' + html + '</div></div>');
    v.onclick = function (e) { if (e.target === v) v.remove(); };
    document.body.appendChild(v);
    v.querySelectorAll('[data-fermer]').forEach(function (f) { f.onclick = function () { v.remove(); }; });
    return v;
  }

  // ───────────────────────────── Ouverture ─────────────────────────────
  function ouvrir() {
    var page = document.getElementById('page-reseaux');
    if (!page) return;
    if (!R.racine) {
      page.innerHTML = '<div class="rs" id="rsRacine"><div class="rs-tete"><div><h1>Réseaux sociaux</h1><p>Instagram marcheo.fr et Page Facebook Marchéo.fr</p></div>' +
        '<button class="rs-btn" id="rsActualiser">Actualiser</button></div><nav class="rs-onglets" id="rsOnglets"></nav><div id="rsContenu"></div></div>';
      R.racine = page.querySelector('#rsRacine');
      R.racine.querySelector('#rsActualiser').onclick = function () { R.cache = {}; afficher(); };
      try { var o = localStorage.getItem('rs_onglet'); if (o && ONGLETS.some(function (x) { return x[0] === o; })) R.onglet = o; } catch (e) {}
    }
    dessinerOnglets(); afficher();
  }
  function dessinerOnglets() {
    var nav = R.racine.querySelector('#rsOnglets');
    nav.innerHTML = ONGLETS.map(function (o) {
      var p = o[0] === 'valider' && R.cache.nbValider ? '<span class="rs-pastille">' + R.cache.nbValider + '</span>' : '';
      return '<button data-o="' + o[0] + '" class="' + (o[0] === R.onglet ? 'actif' : '') + '">' + esc(o[1]) + p + '</button>';
    }).join('');
    nav.querySelectorAll('button').forEach(function (b) { b.onclick = function () { aller(b.dataset.o); }; });
  }
  async function afficher() {
    var z = zone(); if (!z) return;
    z.innerHTML = '<div class="rs-vide">Chargement…</div>';
    try { await (VUES[R.onglet] || VUES.apercu)(z); } catch (e) { z.innerHTML = '<div class="rs-erreur">' + esc(e && e.message || e) + '</div>'; }
  }
  function pastilleMenu(n) {
    R.cache.nbValider = n || 0;
    var p = document.getElementById('navPastilleReseaux');
    if (p) { p.hidden = !R.cache.nbValider; p.textContent = R.cache.nbValider || ''; }
  }

  // ───────────────────────────── Vue d'ensemble ─────────────────────────────
  // Classement : la meilleure mesure disponible (vues + partages + enregistrements, sinon J'aime et commentaires).
  function poids(c) {
    var s = c.stats || {};
    if (s.vues != null) return Number(s.vues) + 40 * (Number(s.partages) || 0) + 40 * (Number(s.enregistrements) || 0);
    return (Number(s.likes) || 0) + 5 * (Number(s.commentaires) || 0) + 10 * (Number(s.partages) || 0);
  }
  function somme(liste, k) { return liste.reduce(function (a, c) { return a + (Number((c.stats || {})[k]) || 0); }, 0); }
  function evol(a, b) {
    if (!b) return '';
    var p = Math.round(100 * (a - b) / b);
    return ' <span class="rs-evol ' + (p >= 0 ? 'ok' : 'ko') + '">' + (p >= 0 ? '↑ +' : '↓ ') + p + ' %</span>';
  }
  async function vueApercu(z) {
    var res = await Promise.all([
      api('tableau'),
      rest('GET', 'social_contenus?select=id,code,titre,accroche,legende,format,publie_le,lien,couverture,stats,gagnant,parent_id,ig_media_id&statut=in.(publie,analyse)&order=publie_le.desc.nullslast&limit=1000'),
      api('connexion'),
      rest('GET', 'social_contenus?select=id,parent_id,statut,ig_media_id,date_prevue,maj&tags=cs.{remix}&parent_id=not.is.null&statut=neq.archive&order=id.desc&limit=1000').catch(function () { return []; })
    ]);
    var t = res[0], cs = res[1] || [], cx = res[2] || {};
    R.remix = {}; (res[3] || []).forEach(function (x) { (R.remix[x.parent_id] = R.remix[x.parent_id] || []).push(x); });
    pastilleMenu(t.a_valider);
    var maintenant = Date.now(), J = 86400000;
    var publies = cs.filter(function (c) { return c.publie_le; });
    var p30 = publies.filter(function (c) { return maintenant - new Date(c.publie_le) < 30 * J; });
    var p60 = publies.filter(function (c) { var a = maintenant - new Date(c.publie_le); return a >= 30 * J && a < 60 * J; });
    var sansVues = !cs.some(function (c) { return c.ig_media_id && c.stats && c.stats.portee != null; });
    var ig = (cx.detail || {}).instagram || {};

    // 1. Ce qui a marché
    // Hier = jour calendaire d'hier ; 7 jours = glissant. Sur ces courtes périodes, les remix comptent comme des publications à part entière.
    var minuit = new Date(); minuit.setHours(0, 0, 0, 0);
    var court = R.periode === 'hier' || R.periode === '7';
    var base = R.periode === '30' ? p30
      : R.periode === '7' ? publies.filter(function (c) { return maintenant - new Date(c.publie_le) < 7 * J; })
      : R.periode === 'hier' ? publies.filter(function (c) { var d = new Date(c.publie_le); return d < minuit && d >= new Date(minuit.getTime() - J); })
      : cs;
    var top = base.filter(function (c) { return court || !c.parent_id; }).sort(function (a, b) { return poids(b) - poids(a); }).slice(0, 12);
    var cartes = top.map(function (c, i) {
      var s = c.stats || {};
      var m = [];
      if (s.vues != null) m.push('<b>' + nb(s.vues) + '</b> vues');
      if (s.partages != null) m.push('<b>' + nb(s.partages) + '</b> partages');
      if (s.enregistrements != null) m.push('<b>' + nb(s.enregistrements) + '</b> enreg.');
      m.push('<b>' + nb(s.likes) + '</b> J\'aime');
      if (s.commentaires) m.push('<b>' + nb(s.commentaires) + '</b> com.');
      return '<div class="rs-reel" role="button" tabindex="0" data-reel="' + c.id + '">' +
        '<div class="rs-reel-img">' + (c.couverture ? '<img loading="lazy" referrerpolicy="no-referrer" src="' + lienSur(c.couverture) + '" alt="" onerror="this.remove()">' : '') + '<span class="rs-rang">' + (i + 1) + '</span>' + badgeRemix(c) + '</div>' +
        '<div class="rs-reel-txt"><b>' + esc(c.accroche || c.titre || 'Réel').slice(0, 90) + '</b><div class="rs-reel-m">' + m.join(' · ') + '</div><div class="rs-note">' + (c.publie_le ? 'publié le ' + dt(c.publie_le) : '') + '</div></div></div>';
    }).join('');

    // 2. Nos performances
    function bloc(l, v, a, b) { return '<div class="rs-carte rs-kpi"><div class="rs-kpi-l">' + l + '</div><div class="rs-kpi-v">' + v + '</div><div class="rs-kpi-s">' + (b != null ? 'mois d\'avant : ' + nb(b) + evol(a, b) : '&nbsp;') + '</div></div>'; }
    var ab = t.abonnes || {};

    // 3. L'outil
    var k = t.kpi || {};
    function mini(cle, l) { var v = k[cle] || {}; return '<div class="rs-mini"><b>' + nb(v.j7 || 0) + '</b><span>' + l + '</span></div>'; }

    z.innerHTML =
      (t.a_valider ? '<div class="rs-info"><b>' + t.a_valider + ' conseil' + (t.a_valider > 1 ? 's' : '') + ' story à valider</b> avant 21 h. <button class="rs-btn petit or" data-aller="valider">Valider</button></div>' : '') +
      '<section class="rs-section"><div class="rs-section-tete"><h2>Nos réels qui ont marché</h2><div class="rs-choix">' +
        [['tout', 'Depuis le début'], ['30', '30 derniers jours'], ['7', '7 derniers jours'], ['hier', 'Hier']].map(function (o) { return '<button data-p="' + o[0] + '" class="' + (R.periode === o[0] ? 'actif' : '') + '">' + o[1] + '</button>'; }).join('') + '</div></div>' +
        (sansVues ? '<div class="rs-info">Les <b>vues, partages et enregistrements</b> de tous nos réels arriveront dès que l\'autorisation statistiques sera ajoutée au jeton Meta (onglet Connexion). En attendant, le classement se fait sur les J\'aime et les commentaires.</div>' : '') +
        (cartes ? '<div class="rs-reels">' + cartes + '</div>' : '<div class="rs-vide">Pas encore de réel publié sur cette période.</div>') + '</section>' +
      '<section class="rs-section"><div class="rs-section-tete"><h2>Nos performances, 30 derniers jours</h2></div><div class="rs-grille">' +
        bloc('Abonnés Instagram', nb(ig.followers_count), null, null) +
        bloc('Nouveaux abonnés, 7 jours', nb(ab.j7 || 0), null, null) +
        bloc('Publications', nb(p30.length), p30.length, p60.length) +
        (sansVues ? '' : bloc('Vues', nb(somme(p30, 'vues')), somme(p30, 'vues'), somme(p60, 'vues'))) +
        bloc('J\'aime', nb(somme(p30, 'likes')), somme(p30, 'likes'), somme(p60, 'likes')) +
        bloc('Commentaires', nb(somme(p30, 'commentaires')), somme(p30, 'commentaires'), somme(p60, 'commentaires')) +
        (sansVues ? '' : bloc('Partages', nb(somme(p30, 'partages')), somme(p30, 'partages'), somme(p60, 'partages'))) +
      '</div></section>' +
      '<section class="rs-section"><div class="rs-section-tete"><h2>Notre présence chez les commerçants, 7 derniers jours</h2><span class="rs-note">dernier passage de l\'outil ' + depuis((t.dernier_passage || {}).le) + '</span></div>' +
        '<div class="rs-minis">' + mini('ig_story', 'stories aimées') + mini('ig_like', 'publications aimées (IG)') + mini('fb_like', 'J\'aime sur des Pages (FB)') +
        mini('fb_partage', 'partages dans les groupes') + mini('ig_abonnement', 'abonnements IG') + mini('fb_abonnement', 'abonnements FB') + '</div></section>';
    z.querySelectorAll('[data-aller]').forEach(function (b) { b.onclick = function () { aller(b.dataset.aller); }; });
    z.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { R.periode = b.dataset.p; afficher(); }; });
    z.querySelectorAll('[data-reel]').forEach(function (d) {
      d.onclick = function () { var c = top.find(function (x) { return String(x.id) === d.dataset.reel; }); if (c) apercuReel(c, top.indexOf(c) + 1); };
      d.onkeydown = function (e) { if (e.key === 'Enter') d.onclick(); };
    });
  }

  // Indicateur « déjà remixé » sur les réels qui ont marché (remix = fiche enfant taguée remix, hors archivées)
  function resumeRemix(c) {
    var l = (R.remix || {})[c.id] || []; if (!l.length) return null;
    var pub = l.filter(function (x) { return x.ig_media_id || x.statut === 'publie' || x.statut === 'analyse'; }).length;
    var prog = l.filter(function (x) { return x.statut === 'programme' && !x.ig_media_id; }).length;
    var reste = l.length - pub - prog, m = [];
    if (pub) m.push(pub + ' publié' + (pub > 1 ? 's' : ''));
    if (prog) m.push(prog + ' programmé' + (prog > 1 ? 's' : ''));
    if (reste) m.push(reste + ' en préparation');
    return { n: l.length, pub: pub, texte: 'Déjà remixé ' + (l.length > 1 ? l.length + ' fois' : 'une fois') + ' : ' + m.join(', ') };
  }
  function badgeRemix(c) {
    var r = resumeRemix(c); if (!r) return '';
    return '<span class="rs-remixe' + (r.pub ? ' ok' : '') + '" title="' + esc(r.texte) + '">↻ Remixé' + (r.n > 1 ? ' ×' + r.n : '') + '</span>';
  }

  // Aperçu d'un de nos réels (vidéo, chiffres, légende) et remix
  function statsLigne(s) {
    s = s || {}; var m = [];
    [['vues', 'vues'], ['portee', 'comptes touchés'], ['likes', 'J\'aime'], ['commentaires', 'commentaires'], ['partages', 'partages'], ['enregistrements', 'enregistrements']].forEach(function (k) {
      if (s[k[0]] != null) m.push('<div class="rs-mini"><b>' + nb(s[k[0]]) + '</b><span>' + k[1] + '</span></div>');
    });
    return '<div class="rs-minis">' + m.join('') + '</div>';
  }
  function apercuReel(c, rang) {
    var v = panneau('<div class="rs-panneau-tete"><div><h2>' + (rang ? 'N° ' + rang + ' : ' : '') + esc(c.accroche || c.titre || 'Réel').slice(0, 110) + '</h2><div class="rs-note">' + (c.publie_le ? 'publié le ' + dt(c.publie_le) : '') + '</div></div>' +
      '<div class="rs-outils"><button class="rs-btn or" id="aRemix">' + (resumeRemix(c) ? 'Remixer encore' : 'Remixer') + '</button><button class="rs-btn" data-fermer>Fermer</button></div></div>' +
      '<div class="rs-apercu"><div class="rs-apercu-video" id="aVideo">' + (c.couverture ? '<img referrerpolicy="no-referrer" src="' + lienSur(c.couverture) + '" alt="" onerror="this.remove()">' : '') + '<div class="rs-note">' + (c.ig_media_id ? 'Chargement de la vidéo…' : 'Vidéo non reliée à Instagram.') + '</div></div>' +
      '<div>' + (resumeRemix(c) ? '<div class="rs-info">' + esc(resumeRemix(c).texte) + '. Les remix sont dans le Studio.</div>' : '') + '<h3>Ses chiffres</h3>' + statsLigne(c.stats) +
      (c.legende ? '<h3>Légende</h3><div class="rs-legende">' + esc(c.legende).replace(/\n/g, '<br>') + '</div>' : '') +
      (c.lien ? '<div class="rs-note" style="margin-top:10px"><a href="' + lienSur(c.lien) + '" target="_blank" rel="noopener">Ouvrir sur Instagram</a></div>' : '') + '</div></div>');
    if (c.ig_media_id) meta('media', { ig_media_id: c.ig_media_id }).then(function (r) {
      var z = v.querySelector('#aVideo'); if (!z) return;
      if (r.media_url) z.innerHTML = '<video controls playsinline preload="metadata" src="' + esc(r.media_url) + '"' + (c.couverture ? ' poster="' + lienSur(c.couverture) + '"' : '') + '></video>';
      else z.querySelector('.rs-note').textContent = 'Vidéo indisponible.';
    }).catch(function (e) { var n = v.querySelector('#aVideo .rs-note'); if (n) n.textContent = 'Vidéo indisponible (' + e.message + ').'; });
    v.querySelector('#aRemix').onclick = function () { remixer(c, v); };
  }
  var CHANGEMENTS = [['accroche', 'Nouvelle accroche (texte et premières secondes)'], ['couverture', 'Nouvelle couverture'], ['cadrage', 'Autre cadrage ou ordre des plans'],
    ['couleurs', 'Autres couleurs et texte à l\'écran'], ['musique', 'Autre musique'], ['court', 'Version plus courte']];
  function remixer(c, parent) {
    var v = panneau('<div class="rs-panneau-tete"><div><h2>Remixer ce réel</h2><div class="rs-note">Une autre version de « ' + esc((c.accroche || c.titre || '').slice(0, 70)) + ' ». Le PC prépare la vidéo, puis elle se publie toute seule.</div></div>' +
      '<div class="rs-outils"><button class="rs-btn or" id="rOk">Créer la nouvelle version</button><button class="rs-btn" data-fermer>Fermer</button></div></div>' +
      '<label class="rs-champ">Ce qu\'on change</label>' + CHANGEMENTS.map(function (k, i) { return '<label class="rs-check"><input type="checkbox" data-ch="' + k[0] + '"' + (i < 3 ? ' checked' : '') + '> ' + k[1] + '</label>'; }).join('') +
      '<label class="rs-champ">Nouvelle accroche</label><input id="rAcc" value="' + esc(c.accroche || (c.titre || '').split('\n')[0]) + '">' +
      '<div class="rs-outils" style="margin:6px 0 0"><button class="rs-btn petit" id="rIdees">Idées d\'accroches</button></div>' +
      '<div class="rs-form2"><div><label class="rs-champ">Publier en</label><select id="rFormat"><option value="reel_essai">Réel d\'essai</option><option value="reel">Réel normal</option></select></div>' +
      '<div><label class="rs-champ">Publication prévue (vide = le PC choisit le prochain créneau)</label><input id="rDate" type="datetime-local"></div></div>' +
      '<label class="rs-champ">Autre consigne (facultatif)</label><textarea id="rConsigne" rows="2" placeholder="Ex. : garder la scène du rideau, finir sur le chiffre."></textarea>');
    v.querySelector('#rIdees').onclick = function () { accroches(function (h) { v.querySelector('#rAcc').value = h; }); };
    v.querySelector('#rOk').onclick = async function () {
      var ch = [].slice.call(v.querySelectorAll('[data-ch]:checked')).map(function (i) { return i.dataset.ch; });
      var acc = v.querySelector('#rAcc').value.trim(), f = v.querySelector('#rFormat').value, d = v.querySelector('#rDate').value;
      if (!ch.length) { toast('Cochez au moins un changement'); return; }
      var b = this; b.disabled = true;
      try {
        await rest('POST', 'social_contenus', {
          titre: 'Remix : ' + (acc || c.accroche || c.titre || 'réel').slice(0, 100), accroche: acc || null, legende: c.legende || null,
          format: f, essai: f === 'reel_essai', statut: 'montage', parent_id: c.id, date_prevue: d ? new Date(d).toISOString() : null, tags: ['remix'],
          script: { remix: { source_id: c.id, source_media_id: c.ig_media_id || null, source_lien: c.lien || null, changements: ch, consigne: v.querySelector('#rConsigne').value.trim() || null } },
          notes: 'Remix demandé depuis la vue d\'ensemble.'
        });
        toast('Nouvelle version dans le Studio (En montage)'); v.remove(); if (parent) parent.remove(); if (R.onglet === 'apercu') afficher();
      } catch (e) { b.disabled = false; toast(e.message); }
    };
  }

  // ───────────────────────────── À valider ─────────────────────────────
  async function vueValider(z) {
    var conseils = (await api('conseils')) || [];
    var aval = conseils.filter(function (c) { return c.statut === 'a_valider'; });
    pastilleMenu(aval.length); dessinerOnglets();
    var envoyes = conseils.filter(function (c) { return c.statut === 'envoye' || c.statut === 'pret'; }).slice(0, 8);
    function carte(c) {
      var imgs = (c.stories || []).slice(0, 4).map(function (s) {
        var u = String(s.url || ''); var href = u.indexOf('/') === 0 ? 'https://www.instagram.com' + u : c.lien;
        return '<a href="' + lienSur(href) + '" target="_blank" rel="noopener"><img loading="lazy" referrerpolicy="no-referrer" src="' + lienSur(s.image) + '" alt=""></a>';
      }).join('');
      return '<div class="rs-carte" style="margin-bottom:12px"><div class="rs-conseil"><div class="rs-conseil-imgs">' + (imgs || '<span class="rs-note">Stories expirées</span>') + '</div><div>' +
        '<h3><span>' + esc(c.nom || c.compte) + ' <span class="rs-note">' + esc(c.compte) + '</span></span></h3>' +
        '<textarea data-texte="' + c.id + '" rows="4">' + esc(texteDe(c.texte)) + '</textarea>' +
        '<div class="rs-outils" style="margin-top:8px"><button class="rs-btn ok" data-valider="' + c.id + '">Valider</button><button class="rs-btn ko" data-refuser="' + c.id + '">Refuser</button>' +
        '<a class="rs-btn petit" href="' + lienSur(c.lien) + '" target="_blank" rel="noopener">Voir ses stories</a></div>' +
        '<p class="rs-note">Vous pouvez corriger le texte : c\'est votre version qui part, vers 21 h.</p></div></div></div>';
    }
    z.innerHTML = (aval.length ? aval.map(carte).join('') : '<div class="rs-carte"><div class="rs-vide">Rien à valider pour l\'instant. Les conseils du soir sont prêts entre 17 h et 20 h.</div></div>') +
      (envoyes.length ? '<section class="rs-section"><div class="rs-section-tete"><h2>Derniers conseils validés</h2></div><div class="rs-carte">' + envoyes.map(function (c) {
        return '<div class="rs-ligne-l"><span>' + esc(c.compte) + '</span><span class="rs-note">' + esc(texteDe(c.texte)).slice(0, 160) + '</span>' + tag(c.statut === 'envoye' ? 'envoyé ' + dt(c.envoye_le, true) : 'part à 21 h', c.statut === 'envoye' ? 'ok' : 'or') + '</div>';
      }).join('') + '</div></section>' : '');
    z.querySelectorAll('[data-valider]').forEach(function (b) {
      b.onclick = async function () {
        var id = b.dataset.valider; var tx = z.querySelector('[data-texte="' + id + '"]').value.trim();
        if (!tx) { toast('Le texte est vide'); return; }
        b.disabled = true;
        try { await api('conseil_valider', { id: Number(id), texte: tx }); toast('Validé : envoi vers 21 h'); afficher(); } catch (e) { b.disabled = false; toast(e.message); }
      };
    });
    z.querySelectorAll('[data-refuser]').forEach(function (b) {
      b.onclick = async function () { try { await api('conseil_refuser', { id: Number(b.dataset.refuser) }); afficher(); } catch (e) { toast(e.message); } };
    });
  }

  // ───────────────────────────── Studio ─────────────────────────────
  // Code couleur de la colonne « Programmé / publié » :
  // vert = publié et vérifié (Instagram a rendu l'identifiant du média ET son lien public),
  // orange = programmé, heure pas encore passée (ou publication en cours chez Meta),
  // rouge = heure passée sans publication (échec signalé, ou retard au-delà du délai normal).
  // Bouton « Programmer » des réels à vérifier : prend le premier créneau libre de la grille du jour (heure de Paris),
  // en tenant compte de tout ce qui est déjà programmé (un réel par créneau, jamais deux enfants du même réel le même jour).
  var GRILLE = [[10, 15], [12, 30], [16, 15], [18, 30], [21, 0]];
  // Carrousel : prêt quand ses images sont en ligne (script.carrousel.images), un carrousel par jour à 14 h (choix de Paul).
  var GRILLE_CARROUSEL = [[14, 0]];
  function imagesCarrousel(c) { var l = ((c.script || {}).carrousel || {}).images; return Array.isArray(l) ? l.filter(Boolean) : []; }
  function estCarrousel(c) { return c.format === 'carrousel'; }
  function apercuCarrousel(c) {
    var l = imagesCarrousel(c); if (!l.length) return '<div class="rs-note">Les images de ce carrousel ne sont pas encore en ligne.</div>';
    return '<div class="rs-carrousel-apercu" style="display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:6px">' + l.map(function (u, i) {
      return '<figure style="flex:0 0 auto;width:min(70%,300px);margin:0;scroll-snap-align:start"><img referrerpolicy="no-referrer" src="' + lienSur(u) + '" alt="Image ' + (i + 1) + '" style="width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:10px;display:block"><figcaption class="rs-note" style="text-align:center">' + (i + 1) + ' / ' + l.length + '</figcaption></figure>';
    }).join('') + '</div>';
  }
  function videoPrete(c) { if (estCarrousel(c)) return imagesCarrousel(c).length >= 2; return !!c.fichier && String(c.fichier).indexOf('/storage/v1/object/public/social-videos/') >= 0 && (c.publication || {}).etat !== 'attente_fichier'; }
  // 12 h 30, 18 h 30 et 21 h sont réservés aux réels d'essai du top 100 sur cette période : le bouton n'y met rien
  var RESERVE_TOP100 = { du: new Date(2026, 11, 14), au: new Date(2027, 0, 13), creneaux: ['12:30', '18:30', '21:0'] };
  function creneauReserve(d) { return d >= RESERVE_TOP100.du && d < RESERVE_TOP100.au && RESERVE_TOP100.creneaux.indexOf(d.getHours() + ':' + d.getMinutes()) >= 0; }
  async function prochainCreneau(c) {
    var car = estCarrousel(c), grille = car ? GRILLE_CARROUSEL : GRILLE;
    var deja = await rest('GET', 'social_contenus?select=id,date_prevue,parent_id,format&statut=eq.programme&date_prevue=gte.' + encodeURIComponent(new Date().toISOString()) + '&limit=2000');
    deja = (deja || []).filter(function (x) { return x.id !== c.id && x.date_prevue; });
    var M = 60000, debut = Date.now() + 30 * M;
    for (var j = 0; j < 90; j++) {
      for (var i = 0; i < grille.length; i++) {
        var d = new Date(); d.setDate(d.getDate() + j); d.setHours(grille[i][0], grille[i][1], 0, 0);
        if (d.getTime() < debut || creneauReserve(d)) continue;
        var t = d.getTime(), jour = d.toDateString();
        var pris = deja.some(function (x) {
          var u = new Date(x.date_prevue);
          return Math.abs(u.getTime() - t) < 45 * M || (car && x.format === 'carrousel' && u.toDateString() === jour) || (c.parent_id && x.parent_id === c.parent_id && u.toDateString() === jour);
        });
        if (!pris) return d;
      }
    }
    return null;
  }
  // Règle de Paul (22/12) : 10 réels d'essai par jour au plus, tous réels confondus ; au-delà, le réel part en réel normal.
  // Exception : une fiche marquée script.essai_seulement ne passe jamais en normal, sa programmation est refusée.
  var MAX_ESSAIS_JOUR = 10;
  async function essaisProgrammes() {
    // du début de la journée : les essais déjà sortis aujourd'hui comptent aussi
    var minuit = new Date(); minuit.setHours(0, 0, 0, 0);
    var l = await rest('GET', 'social_contenus?select=id,date_prevue&format=eq.reel_essai&statut=in.(programme,publie,analyse)&date_prevue=gte.' + encodeURIComponent(minuit.toISOString()) + '&limit=2000');
    return l || [];
  }
  function formatDuJour(c, date, essais) {
    if (c.format !== 'reel_essai') return {};
    var k = jourDe(date), n = essais.filter(function (x) { return x.id !== c.id && x.date_prevue && jourDe(x.date_prevue) === k; }).length;
    if (n < MAX_ESSAIS_JOUR) return {};
    if ((c.script || {}).essai_seulement) throw new Error('Déjà ' + MAX_ESSAIS_JOUR + ' réels d\'essai ce jour-là : choisissez un autre jour');
    return { format: 'reel', essai: false };
  }
  async function programmerAuto(c) {
    if (!videoPrete(c)) throw new Error(estCarrousel(c) ? 'Les images du carrousel ne sont pas encore en ligne' : 'La vidéo n\'est pas encore arrivée du PC');
    if (!(c.legende || '').trim()) throw new Error('Écrivez d\'abord la légende (ouvrez le réel)');
    var d = await prochainCreneau(c);
    if (!d) throw new Error('Aucun créneau libre dans les 90 prochains jours');
    var f = c.format === 'reel_essai' ? formatDuJour(c, d, await essaisProgrammes()) : {};
    await rest('PATCH', 'social_contenus?id=eq.' + c.id, Object.assign({ statut: 'programme', date_prevue: d.toISOString(), publication: {} }, f));
    return d;
  }
  // Bouton « À revoir » : le réel repart en montage avec ce qui ne va pas (même format que le « À refaire » des lots)
  var POINTS_REVOIR = [['texte', 'Le texte à l\'image'], ['voix', 'La voix'], ['visuel', 'Le visuel']];
  function aRevoir(c, apres) {
    var v = panneau('<div class="rs-panneau-tete"><div><h2>À revoir</h2><div class="rs-note">« ' + esc((c.accroche || c.titre || 'Réel').slice(0, 90)) + ' » repart en montage avec vos remarques.</div></div>' +
      '<div class="rs-outils"><button class="rs-btn ko" id="rvOk">Renvoyer en montage</button><button class="rs-btn" data-fermer>Fermer</button></div></div>' +
      (estCarrousel(c) ? '<div class="rs-carte">' + apercuCarrousel(c) + '</div>' : '') + (!estCarrousel(c) && videoPrete(c) ? '<div class="rs-carte rs-fiche-video"><video controls playsinline preload="metadata" src="' + lienSur(c.fichier) + '#t=0.8"></video></div>' : '') +
      '<label class="rs-champ">Ce qui ne va pas</label>' + POINTS_REVOIR.map(function (k) { return '<label class="rs-check"><input type="checkbox" data-pt="' + k[0] + '"> ' + k[1] + '</label>'; }).join('') +
      '<label class="rs-champ">Précisez</label><textarea id="rvTxt" rows="3" placeholder="Ex. : enlever l\'accroche du début, elle est en trop."></textarea>');
    v.querySelector('#rvTxt').focus();
    v.querySelector('#rvOk').onclick = async function () {
      var pts = [].slice.call(v.querySelectorAll('[data-pt]:checked')).map(function (i) { return i.dataset.pt; });
      var t = v.querySelector('#rvTxt').value.trim();
      if (!t && !pts.length) { toast('Dites ce qui ne va pas'); return; }
      var lib = pts.map(function (p) { return (POINTS_REVOIR.find(function (k) { return k[0] === p; }) || [p, p])[1]; });
      var b = this; b.disabled = true;
      try {
        await rest('PATCH', 'social_contenus?id=eq.' + c.id, { statut: 'montage', script: Object.assign({}, c.script || {}, { a_refaire: { commentaire: (lib.length ? lib.join(', ') + (t ? ' : ' : '') : '') + t, points: pts, le: new Date().toISOString() } }) });
        toast('Renvoyé en montage'); v.remove(); if (apres) apres(); afficher();
      } catch (e) { b.disabled = false; toast(e.message); }
    };
  }
  // Type affiché sur chaque carte et fiche du Studio : carrousel (format ou étiquette « carrousel ») ou réel
  function typeCarrousel(c) { return estCarrousel(c) || (c.tags || []).indexOf('carrousel') >= 0; }
  function typeContenu(c) { return typeCarrousel(c) ? 'Carrousel' : c.format === 'story' ? 'Story' : c.format === 'post' ? 'Publication' : 'Réel'; }
  function etatPub(x) {
    var p = x.publication || {}, M = 60000;
    if (x.ig_media_id && x.lien) return ['vert', 'publié · vérifié sur Instagram'];
    if (x.ig_media_id) return ['orange', 'publié · vérification en attente'];
    if (p.etat === 'erreur') return ['rouge', 'non publié : ' + (p.erreur || 'échec')];
    if (x.statut === 'publie' || x.statut === 'analyse') return ['orange', 'marqué publié · non vérifié'];
    if (!x.date_prevue) return ['orange', 'programmé'];
    var retard = Date.now() - new Date(x.date_prevue).getTime();
    if (retard <= 0) return ['orange', 'programmé'];
    // le passage toutes les 5 min crée le conteneur, Meta traite la vidéo, puis un passage suivant publie
    var enCours = p.etat === 'conteneur' || p.etat === 'publication';
    if (retard < (enCours ? 90 : 20) * M) return ['orange', 'publication en cours'];
    return ['rouge', 'heure passée · pas publié'];
  }
  // Colonne « Programmé / publié » : seulement aujourd'hui et la suite, plus tout ce qui est en rouge (pas publié)
  function aAfficherProgramme(c, l) {
    var minuit = new Date(); minuit.setHours(0, 0, 0, 0);
    function garde(x) {
      if (etatPub(x)[0] === 'rouge') return true;
      var d = x.publie_le || x.date_prevue;
      return !d || new Date(d) >= minuit;
    }
    return l.length ? l.some(garde) : garde(c);
  }
  function etatPack(c, l) {
    if (!l.length) return etatPub(c);
    var e = l.map(etatPub), r = e.filter(function (k) { return k[0] === 'rouge'; }).length, v = e.filter(function (k) { return k[0] === 'vert'; }).length;
    if (r) return ['rouge', r + ' version' + (r > 1 ? 's' : '') + ' pas publiée' + (r > 1 ? 's' : '')];
    if (v === l.length) return ['vert', 'toutes publiées · vérifiées'];
    return ['orange', v + ' / ' + l.length + ' publiées · vérifiées'];
  }
  var COUL_TAG = { vert: 'ok', orange: 'or', rouge: 'ko' };
  async function vueStudio(z) {
    var cs = await rest('GET', 'social_contenus?select=*&and=(or(ig_media_id.is.null,source.eq.admin),or(tags.is.null,tags.not.cs.{version}))&code=is.null&statut=neq.archive&order=date_prevue.asc.nullslast,maj.desc&limit=1000');
    var J = 86400000;
    cs = cs.filter(function (c) { return !(c.statut === 'publie' || c.statut === 'analyse') || !c.publie_le || Date.now() - new Date(c.publie_le) < 14 * J; });
    function rangPack(c) { var k = c.script || {}; return k.pack ? (k.lot || 9) * 100 + (k.numero || 0) : 0; }
    cs.sort(function (x, y) { var a = rangPack(x), b = rangPack(y); return (a && b) ? a - b : 0; });
    var versions = await rest('GET', 'social_contenus?select=id,parent_id,titre,statut,date_prevue,publie_le,ig_media_id,publication,fichier,accroche,legende,script,format,lien&tags=cs.{version}&statut=neq.archive&order=date_prevue.asc.nullslast,id&limit=2000');
    cs = cs.filter(function (c) { return (c.tags || []).indexOf('version') < 0; });
    function vDe(c) { return versions.filter(function (x) { return x.parent_id === c.id; }); }
    function tagVersions(c) {
      var l = vDe(c); if (!l.length) return '';
      var pub = l.filter(function (x) { return x.ig_media_id; }).length, err = l.filter(function (x) { return (x.publication || {}).etat === 'erreur'; }).length;
      return c.statut === 'pret' ? tag(l.length + ' versions à vérifier', 'or') : tag(pub + ' / ' + l.length + ' publiées', pub ? 'ok' : 'bleu') + (err ? tag(err + ' en échec', 'ko') : '');
    }
    // « Programmé » et « Publié » (demande de Paul, 13/12) : un réel par carte, versions du pack comprises,
    // rangés par jour ; plus de regroupement par fiche ni par lot dans ces deux colonnes
    function colonneReels(col) {
      var parents = {}; cs.forEach(function (c) { parents[c.id] = c; });
      var publie = function (x) { return !!x.ig_media_id || x.statut === 'publie' || x.statut === 'analyse'; };
      var l = [];
      cs.forEach(function (c) {
        if (vDe(c).length) return; // une fiche à versions : on montre ses versions, pas la fiche
        if (col[0] === 'programme' ? (c.statut === 'programme' && !publie(c)) : publie(c)) l.push({ c: c, p: null });
      });
      versions.forEach(function (x) {
        if (!parents[x.parent_id]) return;
        if (col[0] === 'programme' ? (x.statut === 'programme' && !publie(x)) : publie(x)) l.push({ c: x, p: parents[x.parent_id] });
      });
      var quand = function (o) { var d = col[0] === 'publie' ? (o.c.publie_le || o.c.date_prevue) : o.c.date_prevue; return d ? new Date(d).getTime() : 9e15; };
      if (col[0] === 'publie') l = l.filter(function (o) { return Date.now() - quand(o) < 14 * J; });
      l.sort(function (a, b) { return col[0] === 'publie' ? quand(b) - quand(a) : quand(a) - quand(b); });
      var nomJour = function (t) { return new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); };
      var jours = [], parJour = {};
      l.forEach(function (o) {
        var t = quand(o), k = t >= 9e15 ? 'sans date' : nomJour(t);
        if (!parJour[k]) { parJour[k] = []; jours.push(k); } parJour[k].push(o);
      });
      var ouverts = [nomJour(Date.now()), nomJour(Date.now() + J)];
      var carte = function (o) {
        var c = o.c, p = o.p, v = (c.script || {}).version || {}, e = etatPub(c);
        var titre = p ? p.titre : ((c.script || {}).pack || (c.script || {}).tendance ? c.titre : (c.accroche || c.titre));
        var d = col[0] === 'publie' ? (c.publie_le || c.date_prevue) : c.date_prevue;
        return '<div class="rs-carte-c rs-etat-' + e[0] + '" data-id="' + (p ? p.id : c.id) + '" title="' + esc(e[1]) + '"><b>' + esc(titre || 'Réel') + '</b><div class="rs-meta">' +
          (d ? tag(new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), 'bleu') : '') +
          (p && v.hook ? tag('accroche ' + String(v.hook).replace('H', '') + ', corps ' + v.corps, 'or') : '') +
          (e[0] !== 'orange' || col[0] === 'publie' ? tag(e[1].length > 40 ? e[1].slice(0, 38) + '…' : e[1], COUL_TAG[e[0]]) : '') +
          tag(typeContenu(p || c), typeCarrousel(p || c) ? 'or' : 'bleu') + (c.essai || c.format === 'reel_essai' ? tag('essai', 'or') : '') +
          (c.lien ? '<a href="' + lienSur(c.lien) + '" target="_blank" rel="noopener">voir</a>' : '') + '</div></div>';
      };
      return '<div class="rs-col-k" data-col="' + col[0] + '"><h4><span>' + col[1] + '</span><span>' + l.length + '</span></h4>' +
        jours.map(function (k) {
          return '<details' + (col[0] === 'publie' || ouverts.indexOf(k) >= 0 ? ' open' : '') + ' style="margin:6px 0"><summary style="cursor:pointer;font-weight:700;font-size:13px;color:#F58230;margin:8px 2px 4px">' + esc(k.charAt(0).toUpperCase() + k.slice(1)) + ' · ' + parJour[k].length + ' réel' + (parJour[k].length > 1 ? 's' : '') + '</summary>' + parJour[k].map(carte).join('') + '</details>';
        }).join('') + (l.length ? '' : '<div class="rs-note" style="padding:8px">Vide</div>') + '</div>';
    }
    z.innerHTML = '<div class="rs-outils"><button class="rs-btn or" id="sNouveau">+ Nouveau réel</button><span class="rs-note">Glissez une carte d\'une colonne à l\'autre pour la faire avancer.</span></div>' +
      '<div class="rs-kanban rs-kanban-4">' + COLONNES.map(function (col) {
        if (col[0] === 'programme' || col[0] === 'publie') return colonneReels(col);
        var items = cs.filter(function (c) { return col[2].indexOf(c.statut) >= 0 && (col[0] !== 'publie' || aAfficherProgramme(c, vDe(c))); });
        // « À vérifier » : fiches du pack rangées par lot (lot 1, 2, 3…), puis par numéro, avec un titre par lot (demande de Paul)
        if (col[0] === 'pret') items = items.map(function (c, i) { return [c, i]; }).sort(function (x, y) {
          var a = rangPack(x[0]) || 1e6, b = rangPack(y[0]) || 1e6; return (a - b) || (x[1] - y[1]);
        }).map(function (x) { return x[0]; });
        var lotVu = null;
        return '<div class="rs-col-k" data-col="' + col[0] + '"><h4><span>' + col[1] + '</span><span>' + items.length + '</span></h4>' + items.map(function (c) {
          var sp = c.script || {}, titreLot = '';
          if (col[0] === 'pret') {
            var lotC = sp.pack ? 'Lot ' + (sp.lot || '?') + (sp.theme_lot ? ' · ' + sp.theme_lot : '') : 'Autres réels';
            if (lotC !== lotVu) { titreLot = '<div class="rs-lot-titre" style="margin:10px 2px 4px;font-weight:700;font-size:13px;color:#F58230">' + esc(lotC) + '</div>'; lotVu = lotC; }
          }
          var e = col[0] === 'publie' ? etatPack(c, vDe(c)) : null;
          return titreLot + '<div class="rs-carte-c' + (e ? ' rs-etat-' + e[0] : '') + '" draggable="true" data-id="' + c.id + '"' + (e ? ' title="' + esc(e[1]) + '"' : '') + '><b>' + esc((c.script || {}).pack || (c.script || {}).tendance ? c.titre : (c.accroche || c.titre)) + '</b><div class="rs-meta">' +
            (e ? tag(e[1].length > 48 ? e[1].slice(0, 46) + '…' : e[1], COUL_TAG[e[0]]) : '') +
            ((c.script || {}).pack ? tag('lot ' + c.script.lot, 'or') + (vDe(c).length ? '' : tag('20 versions', 'bleu')) : '') + (e ? '' : tagVersions(c)) + (col[0] === 'pret' ? '<span class="rs-carte-act"><button class="rs-btn petit ok" data-programmer="' + c.id + '">Programmer</button><button class="rs-btn petit ko" data-revoir="' + c.id + '">À revoir</button></span>' : '') +
            ((c.script || {}).a_refaire && c.statut === 'montage' ? tag('à refaire', 'ko') : '') +
            ((c.tags || []).indexOf('tendance') >= 0 ? tag('tendance de la semaine', 'or') : '') +
            tag(typeContenu(c), typeCarrousel(c) ? 'or' : 'bleu') +
            (c.format === 'extrait' ? tag('extrait YouTube', 'bleu') : '') + (c.essai ? tag('essai', 'or') : '') +
            (c.date_prevue ? tag(dt(c.date_prevue, true), 'bleu') : '') +
            (c.statut === 'programme' && !vDe(c).length && !e ? tag('auto Instagram', 'ok') : '') + ((c.publication || {}).etat === 'erreur' && !e ? tag('publication échouée', 'ko') : '') + (c.lien && !(estCarrousel(c) && !c.ig_media_id) ? '<a href="' + lienSur(c.lien) + '" target="_blank" rel="noopener">voir</a>' : '') + '</div></div>';
        }).join('') + (items.length ? '' : '<div class="rs-note" style="padding:8px">Vide</div>') + '</div>';
      }).join('') + '</div>';
    z.querySelector('#sNouveau').onclick = function () { fiche(null); };
    z.querySelectorAll('[data-revoir]').forEach(function (b) {
      b.onclick = function (ev) { ev.stopPropagation(); var c = cs.find(function (k) { return String(k.id) === b.dataset.revoir; }); if (c) aRevoir(c); };
    });
    z.querySelectorAll('[data-programmer]').forEach(function (b) {
      b.onclick = async function (ev) {
        ev.stopPropagation();
        var c = cs.find(function (k) { return String(k.id) === b.dataset.programmer; }); if (!c) return;
        // un lot à versions se valide dans sa fiche (on décoche les versions ratées avant de programmer)
        if (vDe(c).length) { fiche(c, vDe(c)); return; }
        b.disabled = true;
        try { var d = await programmerAuto(c); toast('Programmé le ' + dt(d.toISOString(), true)); afficher(); } catch (err) { b.disabled = false; toast(err.message); }
      };
    });
    z.querySelectorAll('.rs-carte-c').forEach(function (c) {
      c.onclick = function (e) { if (e.target.closest('a')) return; var k = cs.find(function (k) { return String(k.id) === c.dataset.id; }); fiche(k, vDe(k)); };
      c.ondragstart = function (e) { e.dataTransfer.setData('text/plain', c.dataset.id); };
    });
    z.querySelectorAll('.rs-col-k').forEach(function (col) {
      col.ondragover = function (e) { e.preventDefault(); col.classList.add('survol'); };
      col.ondragleave = function () { col.classList.remove('survol'); };
      col.ondrop = async function (e) {
        e.preventDefault(); col.classList.remove('survol');
        var id = e.dataTransfer.getData('text/plain'); var def = COLONNES.find(function (x) { return x[0] === col.dataset.col; });
        if (!id || !def) return;
        var c = cs.find(function (k) { return String(k.id) === id; }); if (c && def[2].indexOf(c.statut) >= 0) return;
        if (!def[3]) { toast('Ouvrez le réel pour le valider et le programmer'); return; }
        try { await rest('PATCH', 'social_contenus?id=eq.' + encodeURIComponent(id), { statut: def[3] }); afficher(); } catch (err) { toast(err.message); }
      };
    });
  }
  function controles(d) {
    var acc = (d.accroche || '').trim(), sc = d.script || {};
    var tags = (String(d.legende || '')).match(/#[\wÀ-ÿ]+/g) || [];
    return [
      [acc && acc.split(/\s+/).length <= 12, 'Accroche courte (12 mots au plus), dite et écrite à l\'écran'],
      [!!(sc.retenir || '').trim() && !!(sc.valeur || '').trim(), 'Le problème, puis la valeur donnée (la promesse est tenue)'],
      [!!(sc.preuve || '').trim(), 'Une preuve : chiffre, vrai commerçant, avant/après'],
      [tags.length <= 5, '5 mots-dièse au plus'],
      [!!sc.charte, 'Logo marchéo.fr en haut, blanc et orange, une seule police']
    ];
  }
  function fiche(c, versions) {
    var nouveau = !c; versions = versions || [];
    c = c || { titre: '', format: 'reel', statut: 'idee', script: {} };
    var sc = c.script || {};
    var dv = c.date_prevue ? new Date(new Date(c.date_prevue).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    // réel unique à vérifier : Publier (créneau choisi seul) / À revoir / Supprimer à la place d'Enregistrer
    var verifier = !nouveau && c.statut === 'pret' && !versions.length;
    var v = panneau('<div class="rs-panneau-tete"><div><h2>' + (nouveau ? 'Nouveau réel' : esc(sc.pack ? c.titre : (c.accroche || c.titre))) + '</h2>' + (nouveau ? '' : '<div class="rs-meta">' + tag(typeContenu(c), typeCarrousel(c) ? 'or' : 'bleu') + '</div>') + '</div>' +
      (verifier ? '<div class="rs-outils"><button class="rs-btn ok" id="fPublier">Publier</button><button class="rs-btn or" id="fRevoir">À revoir</button><button class="rs-btn ko" id="fSuppr">Supprimer</button><button class="rs-btn petit" data-fermer>Fermer</button></div></div>'
        : '<div class="rs-outils"><button class="rs-btn or" id="fSauver">Enregistrer</button>' + (nouveau ? '' : '<button class="rs-btn ko petit" id="fSuppr">Supprimer</button>') + '<button class="rs-btn" data-fermer>Fermer</button></div></div>') +
      '<div class="rs-form2"><div><label class="rs-champ">Format</label><select id="fFormat">' + opts([['reel', 'Réel'], ['reel_essai', 'Réel d\'essai'], ['extrait', 'Extrait de vidéo YouTube'], ['carrousel', 'Carrousel'], ['story', 'Story']], c.format) + '</select></div>' +
      '<div><label class="rs-champ">Publication prévue</label><input id="fDate" type="datetime-local" value="' + dv + '">' + (!nouveau && !versions.length && !verifier ? '<button class="rs-btn petit" id="fCreneau" style="margin-top:6px">Prochain créneau libre</button>' : '') + '</div></div>' +
      (versions.length ? versionsHtml(c, versions) : '') + (estCarrousel(c) && !nouveau ? '<div class="rs-carte" style="margin-top:12px">' + apercuCarrousel(c) + '</div>' : '') + (!versions.length && !estCarrousel(c) && c.fichier && !c.ig_media_id && (c.publication || {}).etat !== 'attente_fichier' ? '<div class="rs-carte rs-fiche-video" style="margin-top:12px"><video controls playsinline preload="metadata" src="' + lienSur(c.fichier) + '#t=0.8"></video></div>' : '') + (sc.a_refaire && c.statut === 'montage' ? '<div class="rs-pub-err" style="margin-top:12px">À refaire : ' + esc(sc.a_refaire.commentaire) + '</div>' : '') +
      (sc.pack ? packHtml(sc) : '') +
      '<div class="rs-script" style="margin-top:12px">' +
        '<div><label class="rs-champ">1. Accroche (les 3 premières secondes)</label><input id="fAccroche" value="' + esc(c.accroche || c.titre || '') + '"><div class="rs-outils" style="margin:6px 0 0"><select id="fType"><option value="">Type d\'accroche…</option>' + opts(TYPES_ACCROCHE, c.type_accroche) + '</select><button class="rs-btn petit" id="fIdees">Idées d\'accroches</button></div></div>' +
        '<div><label class="rs-champ">2. Le problème (ce qui retient)</label><textarea id="fRetenir" rows="2">' + esc(sc.retenir || '') + '</textarea></div>' +
        '<div><label class="rs-champ">3. La valeur (ce qu\'on donne)</label><textarea id="fValeur" rows="3">' + esc(sc.valeur || '') + '</textarea></div>' +
        '<div><label class="rs-champ">4. La preuve</label><textarea id="fPreuve" rows="2">' + esc(sc.preuve || '') + '</textarea></div>' +
        '<div><label class="rs-champ">5. L\'appel doux</label><input id="fAppel" value="' + esc(sc.appel || '') + '" placeholder="Envoie ce réel à un commerçant qui en a besoin."></div>' +
      '</div>' +
      '<label class="rs-champ">Légende</label><textarea id="fLegende" rows="4">' + esc(c.legende || '') + '</textarea>' +
      (versions.length ? '' : publicationHtml(c, nouveau)) +
      '<label class="rs-champ">Notes de tournage</label><textarea id="fNotes" rows="3">' + esc(c.notes || '') + '</textarea>' +
      '<label class="rs-check"><input type="checkbox" id="fCharte"' + (sc.charte ? ' checked' : '') + '> Charte respectée (logo marchéo.fr en haut, blanc et orange, une seule police)</label>' +
      '<div id="fVerif" class="rs-carte" style="margin-top:12px"></div>');
    var fichier = c.fichier || null;
    function lire() {
      var d = v.querySelector('#fDate').value, acc = v.querySelector('#fAccroche').value.trim(), f = v.querySelector('#fFormat').value;
      return { titre: sc.pack ? c.titre : (acc || 'Réel sans titre'), accroche: acc || null, type_accroche: v.querySelector('#fType').value || null, format: f,
        essai: f === 'reel_essai' || f === 'extrait' || !!c.essai, date_prevue: d ? new Date(d).toISOString() : null,
        script: Object.assign({}, sc, { retenir: v.querySelector('#fRetenir').value, valeur: v.querySelector('#fValeur').value, preuve: v.querySelector('#fPreuve').value, appel: v.querySelector('#fAppel').value, charte: v.querySelector('#fCharte').checked }),
        legende: v.querySelector('#fLegende').value || null, notes: v.querySelector('#fNotes').value || null, fichier: fichier || null };
    }
    function verif() {
      var l = controles(lire()); var ok = l.filter(function (x) { return x[0]; }).length;
      v.querySelector('#fVerif').innerHTML = '<h3>Avant de publier : ' + ok + ' / ' + l.length + '</h3>' + l.map(function (x) { return '<div class="rs-check ' + (x[0] ? 'ok' : '') + '">' + (x[0] ? '✓' : '○') + ' ' + esc(x[1]) + '</div>'; }).join('');
    }
    v.querySelectorAll('input,textarea,select').forEach(function (i) { i.addEventListener('input', verif); i.addEventListener('change', verif); });
    verif();
    v.querySelector('#fIdees').onclick = function () { accroches(function (h) { v.querySelector('#fAccroche').value = h; verif(); }); };
    if (versions.length) brancherVersions(v, c, versions);
    var fr = v.querySelector('#fRelancer');
    if (fr) fr.onclick = async function () {
      if (!confirm('Vérifiez d\'abord sur Instagram que le réel n\'a pas été publié. Relancer la publication ?')) return;
      try { await rest('PATCH', 'social_contenus?id=eq.' + c.id, { publication: {} }); toast('Relancée : publication dans les 5 minutes si la date est passée'); v.remove(); afficher(); } catch (e) { toast(e.message); }
    };
    var frv = v.querySelector('#fRevoir');
    if (frv) frv.onclick = function () { aRevoir(c, function () { v.remove(); }); };
    var fc = v.querySelector('#fCreneau');
    if (fc) fc.onclick = async function () {
      try {
        var d = await prochainCreneau(c); if (!d) { toast('Aucun créneau libre'); return; }
        var z2 = function (n) { return String(n).padStart(2, '0'); };
        v.querySelector('#fDate').value = d.getFullYear() + '-' + z2(d.getMonth() + 1) + '-' + z2(d.getDate()) + 'T' + z2(d.getHours()) + ':' + z2(d.getMinutes());
        var a = v.querySelector('#fAuto'); if (a) a.checked = true;
        toast('Créneau choisi : ' + dt(d.toISOString(), true) + '. Enregistrez pour valider.');
      } catch (e) { toast(e.message); }
    };
    var fp = v.querySelector('#fPublier');
    if (fp) fp.onclick = async function () {
      var d = lire(); fp.disabled = true;
      try {
        // on garde d'abord les retouches faites dans la fiche (légende, accroche…), puis on programme au prochain créneau libre
        await rest('PATCH', 'social_contenus?id=eq.' + c.id, d);
        var quand = await programmerAuto(Object.assign({}, c, d));
        toast('Programmé le ' + dt(quand.toISOString(), true)); v.remove(); afficher();
      } catch (e) { fp.disabled = false; toast(e.message); }
    };
    var fs = v.querySelector('#fSauver');
    if (fs) fs.onclick = async function () {
      var d = lire(); if (nouveau) d.statut = 'idee';
      var auto = v.querySelector('#fAuto');
      if (auto && auto.checked) {
        if (!d.date_prevue) { toast('Choisissez la date de publication'); return; }
        if (!d.legende) { toast('Écrivez la légende'); return; }
        d.statut = 'programme';
        if (d.format === 'reel_essai') try {
          var fj = formatDuJour(Object.assign({}, c, d), d.date_prevue, await essaisProgrammes());
          if (fj.format) { Object.assign(d, fj); toast('Déjà ' + MAX_ESSAIS_JOUR + ' essais ce jour-là : il partira en réel normal'); }
        } catch (e) { toast(e.message); return; }
      } else if (auto && c.statut === 'programme') d.statut = 'pret';
      try { if (nouveau) await rest('POST', 'social_contenus', d); else await rest('PATCH', 'social_contenus?id=eq.' + c.id, d); toast('Enregistré'); v.remove(); afficher(); } catch (e) { toast(e.message); }
    };
    if (!nouveau) v.querySelector('#fSuppr').onclick = async function () { if (!confirm('Supprimer ce réel du studio ?')) return; try { await rest('DELETE', 'social_contenus?id=eq.' + c.id); v.remove(); afficher(); } catch (e) { toast(e.message); } };
  }
  // Versions montées d'un réel (5 accroches × 4 corps) : Paul les regarde, décoche celles qu'il ne veut pas,
  // puis « Valider et programmer » les répartit (10 réels d'essai par jour au plus, le reste en réel normal, jamais deux versions du même réel le même jour).
  // Pas de plafond maison (Paul, 13/12) : seulement la limite Meta de 100 publications par l'API sur 24 h.
  // Une seule version d'une même fiche par jour. Grille : un créneau toutes les 8 min de 8 h à 22 h.
  var MAX_JOUR = 100, PAR_FICHE = 1;
  var CRENEAUX = []; for (var mm = 8 * 60; mm < 22 * 60; mm += 8) CRENEAUX.push([Math.floor(mm / 60), mm % 60]);
  function nomVersion(x) { var k = (x.script || {}).version || {}; return (k.hook || '?') + ' × ' + (k.corps || '?'); }
  function versionsHtml(c, l) {
    var aVerifier = c.statut === 'pret';
    return '<div class="rs-carte rs-versions" style="margin-top:12px"><h3>' + (aVerifier ? 'À vérifier : ' : '') + l.length + ' versions montées</h3>' +
      (aVerifier ? '<div class="rs-note">Regardez-les, décochez celles qui ne vont pas, puis validez : elles partent dès demain, une par jour, entre 8 h et 22 h. En réel d\'essai tant qu\'il y en a moins de 10 ce jour-là, sinon en réel normal.</div>' : '') +
      '<div class="rs-versions-grille">' + l.map(function (x) {
        var p = x.publication || {};
        var ep = etatPub(x), libelle = ep[0] === 'vert' ? 'publiée · vérifiée' : ep[0] === 'rouge' ? (p.etat === 'erreur' ? 'échec' : 'pas publiée') : x.ig_media_id ? 'publiée · à vérifier' : dt(x.date_prevue, true);
        var etat = x.statut === 'programme' || x.ig_media_id || p.etat === 'erreur' ? '<span title="' + esc(ep[1]) + '">' + tag(libelle, COUL_TAG[ep[0]]) + '</span>' + (x.lien ? ' <a href="' + lienSur(x.lien) + '" target="_blank" rel="noopener">voir</a>' : '') : '';
        return '<div class="rs-version"><video controls preload="metadata" playsinline src="' + lienSur(x.fichier) + (x.fichier ? '#t=0.6' : '') + '"></video>' +
          '<div class="rs-version-pied"><b>' + esc(nomVersion(x)) + '</b>' + (aVerifier ? '<label><input type="checkbox" data-garder="' + x.id + '" checked> garder</label>' : etat) + '</div></div>';
      }).join('') + '</div>' +
      (aVerifier ? '<div class="rs-outils" style="margin-top:12px"><button class="rs-btn ok" id="vValider">Valider et programmer</button></div>' +
        '<label class="rs-champ">À refaire ? Dites ce qui ne va pas</label><textarea id="vCommentaire" rows="2" placeholder="Ex. : sous-titres trop rapides sur H3, couper le blanc au début du corps B…"></textarea>' +
        '<div class="rs-outils" style="margin-top:6px"><button class="rs-btn ko petit" id="vRefaire">Renvoyer en montage</button></div>' : '') + '</div>';
  }
  function jourDe(d) { var x = new Date(d); return x.getFullYear() + '-' + (x.getMonth() + 1) + '-' + x.getDate(); }
  async function repartir(parentId, n) {
    var deja = await rest('GET', 'social_contenus?select=date_prevue,parent_id&statut=eq.programme&date_prevue=gte.' + encodeURIComponent(new Date().toISOString()));
    var parJour = {}, dejaParent = {};
    deja.forEach(function (d) { var k = jourDe(d.date_prevue); parJour[k] = (parJour[k] || 0) + 1; if (d.parent_id === parentId) dejaParent[k] = (dejaParent[k] || 0) + 1; });
    var dates = [], j = 1;
    while (dates.length < n && j < 400) {
      var d = new Date(); d.setDate(d.getDate() + j); j++;
      var k = jourDe(d), pris = parJour[k] || 0;
      if ((dejaParent[k] || 0) >= PAR_FICHE || pris >= MAX_JOUR) continue;
      // créneaux étalés sur la journée (pas tous le matin) : on saute d'un pas fixe dans la grille
      var c = CRENEAUX[(pris * 37) % CRENEAUX.length];
      d.setHours(c[0], c[1] + Math.floor(Math.random() * 6), 0, 0);
      parJour[k] = pris + 1; dejaParent[k] = (dejaParent[k] || 0) + 1; dates.push(d.toISOString());
    }
    return dates;
  }
  function brancherVersions(v, c, l) {
    var bv = v.querySelector('#vValider'), br = v.querySelector('#vRefaire');
    if (bv) bv.onclick = async function () {
      var garder = {}; v.querySelectorAll('[data-garder]').forEach(function (i) { garder[i.dataset.garder] = i.checked; });
      var ok = l.filter(function (x) { return garder[x.id]; }), non = l.filter(function (x) { return !garder[x.id]; });
      if (!ok.length) { toast('Aucune version gardée : renvoyez plutôt en montage'); return; }
      if (!confirm(ok.length + ' version' + (ok.length > 1 ? 's' : '') + ' à programmer, une par jour. On y va ?')) return;
      bv.disabled = true;
      try {
        // on alterne accroches et corps pour que les premiers jours testent déjà des combinaisons différentes
        ok.sort(function (a, b) { var x = (a.script || {}).version || {}, y = (b.script || {}).version || {}; return ((x.rang || 0) - (y.rang || 0)) || (a.id - b.id); });
        var dates = await repartir(c.id, ok.length);
        if (dates.length < ok.length) throw new Error('Pas assez de créneaux libres');
        var essais = await essaisProgrammes();
        var champs = ok.map(function (x, i) { return Object.assign({ statut: 'programme', date_prevue: dates[i] }, formatDuJour(x, dates[i], essais)); });
        await Promise.all(ok.map(function (x, i) { return rest('PATCH', 'social_contenus?id=eq.' + x.id, champs[i]); })
          .concat(non.map(function (x) { return rest('PATCH', 'social_contenus?id=eq.' + x.id, { statut: 'archive' }); })));
        await rest('PATCH', 'social_contenus?id=eq.' + c.id, { statut: 'programme', date_prevue: null });
        toast('Programmé : du ' + dt(dates[0]) + ' au ' + dt(dates[dates.length - 1])); v.remove(); afficher();
      } catch (e) { bv.disabled = false; toast(e.message); }
    };
    if (br) br.onclick = async function () {
      var t = v.querySelector('#vCommentaire').value.trim();
      if (!t) { toast('Dites ce qu\'il faut changer'); return; }
      try {
        await rest('PATCH', 'social_contenus?id=eq.' + c.id, { statut: 'montage', script: Object.assign({}, c.script || {}, { a_refaire: { commentaire: t, le: new Date().toISOString() } }) });
        toast('Renvoyé en montage'); v.remove(); afficher();
      } catch (e) { toast(e.message); }
    };
  }
  function publicationHtml(c, nouveau) {
    var p = (c && c.publication) || {};
    var rx = c && c.script && c.script.remix;
    var src = rx ? '<div class="rs-note" style="margin-bottom:8px">Remix ' + (rx.source_lien ? 'de <a href="' + lienSur(rx.source_lien) + '" target="_blank" rel="noopener">ce réel</a>' : '') +
      ' : ' + esc((rx.changements || []).map(function (k) { var d = CHANGEMENTS.find(function (x) { return x[0] === k; }); return d ? d[1].toLowerCase() : k; }).join(', ')) + (rx.consigne ? '. ' + esc(rx.consigne) : '') + '</div>' : '';
    if (c && c.ig_media_id) return '<div class="rs-carte rs-pub"><h3>Publication Instagram</h3>' + src + '<div class="rs-note">Publié' + (p.repli ? ' en réel normal (essai refusé par Meta : ' + esc(p.erreur_essai || '') + ')' : '') + (c.lien ? ' : <a href="' + lienSur(c.lien) + '" target="_blank" rel="noopener">voir sur Instagram</a>' : '') + '</div></div>';
    var etat = p.etat === 'erreur' ? '<div class="rs-pub-err">La publication a échoué : ' + esc(p.erreur || '') + (nouveau ? '' : ' <button class="rs-btn petit" id="fRelancer">Relancer</button>') + '</div>'
      : p.etat === 'repli' ? '<div class="rs-note">L\'essai a été refusé par Meta (' + esc(p.erreur_essai || '') + ') : la vidéo repart en réel normal au prochain passage.</div>'
      : p.etat === 'conteneur' ? '<div class="rs-note">Meta prépare la vidéo, publication dans quelques minutes.</div>'
      : p.etat === 'publication' ? '<div class="rs-note">Publication en cours…</div>' : '';
    var f = c && c.fichier && p.etat !== 'attente_fichier';
    return '<div class="rs-carte rs-pub"><h3>Publication Instagram</h3>' + src +
      '<div class="rs-note">' + (f ? 'Vidéo reçue du PC. <a href="' + esc(c.fichier) + '" target="_blank" rel="noopener">voir</a>' : p.etat === 'attente_fichier' ? 'Le PC est en train d\'envoyer la vidéo…' : 'La vidéo arrivera du PC quand elle sera montée.') + '</div>' +
      (f ? '<label class="rs-check"><input type="checkbox" id="fAuto"' + (c.statut === 'programme' ? ' checked' : '') + '> Publication automatique à la date prévue</label>' : '') +
      etat + '</div>';
  }
  function packHtml(sc) {
    var cs = sc.corps || {};
    var nh = (sc.hooks || []).length, nc = ['A', 'B', 'C', 'D'].filter(function (k) { return cs[k]; }).length;
    var na = Array.isArray(sc.appels) && sc.appels.length ? sc.appels.length : 1, nv = nh * nc * na;
    return '<div class="rs-carte rs-pack" style="margin-top:12px"><h3>Pack : ' + nh + ' accroche' + (nh > 1 ? 's' : '') + ' × ' + nc + ' corps' + (na > 1 ? ' × ' + na + ' appels' : '') + ' = ' + nv + ' version' + (nv > 1 ? 's' : '') + '</h3>' +
      (sc.funnel ? '<div class="rs-meta">' + tag(String(sc.funnel).toUpperCase() + (sc.angle ? ' · ' + sc.angle : ''), 'bleu') + (sc.origine ? tag(sc.origine, 'or') : '') + '</div>' : '') +
      '<div class="rs-note">Lot ' + esc(sc.lot) + ' (' + esc(sc.theme_lot || '') + '). Accroche face caméra (5 s), corps en voix off (20 à 25 s), appel face caméra (5 s). Toutes les accroches se raccordent à tous les corps.</div>' +
      '<h4>Accroches, face caméra</h4>' + (sc.hooks || []).map(function (h) {
        return '<div class="rs-ligne-l"><b>' + esc(h.n) + '</b><span>« ' + esc(h.texte) + ' »</span><span class="rs-note">' + esc(h.accessoire || '') + '</span></div>';
      }).join('') +
      '<h4>Corps, en voix off</h4>' + ['A', 'B', 'C', 'D'].filter(function (k) { return cs[k]; }).map(function (k) {
        return '<div class="rs-ligne-l"><b>' + k + '</b><span><b>' + esc(cs[k].type) + '.</b> ' + esc(cs[k].texte) + '</span></div>';
      }).join('') +
      // phrase qui dit qui est Paul et ce qu'on vend (après le corps), puis l'appel : affichées telles qu'elles seront dites
      (sc.pont ? '<h4>Qui je suis et ce que je vends (après le corps)</h4><div class="rs-ligne-l"><span>« ' + esc(sc.pont) + ' »</span></div>' : '') +
      (Array.isArray(sc.appels) && sc.appels.length
        ? '<h4>Appels (' + sc.appels.length + ')</h4>' + sc.appels.map(function (a, i) { return '<div class="rs-ligne-l"><b>' + (i + 1) + '</b><span>« ' + esc(a) + ' »</span></div>'; }).join('')
        : '<h4>Appel</h4><div class="rs-note">« ' + esc(sc.appel || sc.cta || '') + ' »</div>') +
      (sc.bandeau ? '<div class="rs-note">Bandeau pendant l\'accroche : « ' + esc(sc.bandeau) + ' »</div>' : '') + '</div>';
  }
  async function accroches(choisir) {
    var b = R.cache.biblio || (R.cache.biblio = await rest('GET', 'social_bibliotheque?select=*&type=eq.accroche&order=id'));
    var v = panneau('<div class="rs-panneau-tete"><div><h2>Idées d\'accroches</h2><div class="rs-note">Remplissez 4 champs, choisissez une phrase.</div></div><button class="rs-btn" data-fermer>Fermer</button></div>' +
      '<div class="rs-form2"><div><label class="rs-champ">Métier</label><input data-g="metier" value="boucher"></div><div><label class="rs-champ">Le problème</label><input data-g="douleur" value="fermé à 19 h"></div>' +
      '<div><label class="rs-champ">Le résultat promis</label><input data-g="resultat" value="récupérer les commandes du soir"></div><div><label class="rs-champ">Un chiffre</label><input data-g="chiffre" value="12 commandes"></div></div><div id="gRes" style="margin-top:12px"></div>');
    function gen() {
      var val = {}; v.querySelectorAll('[data-g]').forEach(function (i) { val[i.dataset.g] = i.value.trim(); });
      var map = { 'métier': val.metier, 'situation': val.douleur, 'douleur': val.douleur, 'problème': val.douleur, 'constat surprenant': val.douleur, 'promesse': val.resultat, 'résultat': val.resultat, 'chiffre': val.chiffre };
      v.querySelector('#gRes').innerHTML = b.map(function (m) {
        var h = m.texte.replace(/\[([^\]]+)\]/g, function (x, k) { var y = map[k.toLowerCase()]; if (!y) return x; return /^[A-ZÉ]/.test(k) ? y.charAt(0).toUpperCase() + y.slice(1) : y; });
        if (/\[/.test(h)) return '';
        return '<div class="rs-hook"><span>' + esc(h) + '</span><button class="rs-btn petit" data-h="' + esc(h) + '">Choisir</button></div>';
      }).join('') || '<div class="rs-note">Aucun modèle complet avec ces champs.</div>';
      v.querySelectorAll('[data-h]').forEach(function (bt) { bt.onclick = function () { choisir(bt.dataset.h); v.remove(); }; });
    }
    v.querySelectorAll('[data-g]').forEach(function (i) { i.oninput = gen; });
    gen();
  }

  // ───────────────────────────── Long format ─────────────────────────────
  async function vueLong(z) {
    var res = await Promise.all([rest('GET', 'social_projets?select=*&statut=neq.archive&order=id.desc'), rest('GET', 'social_contenus?select=id,titre,statut,projet_id&projet_id=not.is.null')]);
    var ps = res[0] || [], ex = res[1] || [];
    function trouve(p, ch) { return ex.find(function (x) { return x.projet_id === p.id && (x.titre === ch.accroche || x.titre === ch.titre); }); }
    z.innerHTML = '<div class="rs-outils"><button class="rs-btn" id="lNouveau">+ Nouvelle vidéo longue</button><span class="rs-note">Chaque chapitre devient un réel : « Créer le réel » l\'envoie dans le Studio.</span></div>' +
      ps.map(function (p) {
        var img = /^https:\/\/i\.ytimg\.com\//.test(p.fichier || '') ? p.fichier : null;
        var faits = (p.plan || []).filter(function (ch) { return trouve(p, ch); }).length;
        var chap = (p.plan || []).map(function (ch, i) {
          var c = trouve(p, ch);
          return '<div class="rs-chap"><span class="rs-chap-t">' + esc(ch.debut || '') + '</span><div><b>' + esc(ch.titre) + '</b>' + (ch.accroche ? '<div class="rs-note">« ' + esc(ch.accroche) + ' »</div>' : '') + '</div>' +
            (c ? tag(c.statut === 'publie' ? 'publié' : 'dans le studio', c.statut === 'publie' ? 'ok' : 'bleu') : '<button class="rs-btn petit" data-creer="' + p.id + ':' + i + '">Créer le réel</button>') + '</div>';
        }).join('');
        return '<div class="rs-carte rs-long"><div class="rs-long-tete">' + (img ? '<a href="' + lienSur(p.lien) + '" target="_blank" rel="noopener"><img src="' + lienSur(img) + '" alt="" loading="lazy"></a>' : '') +
          '<div><h3 style="display:block">' + esc(p.titre) + '</h3><div class="rs-note">' + esc(p.promesse || '') + '</div><div class="rs-outils" style="margin-top:8px">' +
          (p.lien ? '<a class="rs-btn petit" href="' + lienSur(p.lien) + '" target="_blank" rel="noopener">Voir sur YouTube</a>' : '') +
          tag(faits + ' / ' + (p.plan || []).length + ' extraits faits', faits ? 'ok' : '') + ((p.plan || []).length > faits ? '<button class="rs-btn petit" data-tout="' + p.id + '">Tout envoyer au studio</button>' : '') + '<button class="rs-btn petit" data-edit="' + p.id + '">Modifier</button></div></div></div>' +
          '<div class="rs-chaps">' + (chap || '<div class="rs-note">Ajoutez les chapitres avec « Modifier ».</div>') + '</div></div>';
      }).join('');
    async function creer(p, liste) {
      var a = liste.filter(function (ch) { return !trouve(p, ch); });
      if (!a.length) { toast('Déjà dans le studio'); return; }
      await rest('POST', 'social_contenus', a.map(function (ch) {
        return { titre: ch.accroche || ch.titre, accroche: ch.accroche || null, format: 'extrait', statut: 'montage', projet_id: p.id, essai: true,
          notes: 'Extrait de « ' + p.titre + ' » : ' + ch.titre + (ch.debut ? ', de ' + ch.debut : '') + (ch.fin ? ' à ' + ch.fin : '') + (p.lien ? '\n' + p.lien : ''), script: { valeur: ch.titre } };
      }));
      toast(a.length + ' réel' + (a.length > 1 ? 's' : '') + ' dans le studio (En montage)'); afficher();
    }
    z.querySelectorAll('[data-creer]').forEach(function (b) { b.onclick = function () { var x = b.dataset.creer.split(':'); var p = ps.find(function (q) { return String(q.id) === x[0]; }); creer(p, [p.plan[Number(x[1])]]).catch(function (e) { toast(e.message); }); }; });
    z.querySelectorAll('[data-tout]').forEach(function (b) { b.onclick = function () { var p = ps.find(function (q) { return String(q.id) === b.dataset.tout; }); creer(p, p.plan || []).catch(function (e) { toast(e.message); }); }; });
    z.querySelectorAll('[data-edit]').forEach(function (b) { b.onclick = function () { projet(ps.find(function (q) { return String(q.id) === b.dataset.edit; })); }; });
    z.querySelector('#lNouveau').onclick = function () { projet(null); };
  }
  function projet(p) {
    var nouveau = !p; p = p || { titre: '', plan: [] };
    var plan = (p.plan || []).map(function (x) { return Object.assign({}, x); });
    var v = panneau('<div class="rs-panneau-tete"><h2>' + (nouveau ? 'Nouvelle vidéo longue' : 'Modifier la vidéo') + '</h2><div class="rs-outils"><button class="rs-btn or" id="pSauver">Enregistrer</button><button class="rs-btn" data-fermer>Fermer</button></div></div>' +
      '<label class="rs-champ">Titre</label><input id="pTitre" style="width:100%" value="' + esc(p.titre) + '">' +
      '<label class="rs-champ">La promesse de la vidéo</label><input id="pPromesse" style="width:100%" value="' + esc(p.promesse || '') + '">' +
      '<label class="rs-champ">Lien YouTube</label><input id="pLien" style="width:100%" value="' + esc(p.lien || '') + '">' +
      '<h3 style="margin-top:16px">Chapitres <button class="rs-btn petit" id="pAjout">+ Chapitre</button></h3><div id="pPlan"></div>');
    function dessiner() {
      v.querySelector('#pPlan').innerHTML = plan.map(function (ch, i) {
        return '<div class="rs-ligne-chap"><input data-i="' + i + '" data-k="debut" placeholder="0:00" value="' + esc(ch.debut || '') + '"><input data-i="' + i + '" data-k="titre" placeholder="Chapitre" value="' + esc(ch.titre || '') + '"><input data-i="' + i + '" data-k="accroche" placeholder="Accroche du réel" value="' + esc(ch.accroche || '') + '"><button class="rs-btn petit ko" data-s="' + i + '">×</button></div>';
      }).join('');
      v.querySelectorAll('#pPlan input').forEach(function (i) { i.oninput = function () { plan[i.dataset.i][i.dataset.k] = i.value; }; });
      v.querySelectorAll('[data-s]').forEach(function (b) { b.onclick = function () { plan.splice(Number(b.dataset.s), 1); dessiner(); }; });
    }
    dessiner();
    v.querySelector('#pAjout').onclick = function () { plan.push({ titre: '', accroche: '' }); dessiner(); };
    v.querySelector('#pSauver').onclick = async function () {
      var lien = v.querySelector('#pLien').value.trim();
      var idYt = (lien.match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/) || [])[1];
      var d = { titre: v.querySelector('#pTitre').value.trim() || 'Vidéo sans titre', promesse: v.querySelector('#pPromesse').value || null, lien: lien || null, plan: plan.filter(function (x) { return x.titre || x.accroche; }), type: 'long_format' };
      if (idYt) d.fichier = 'https://i.ytimg.com/vi/' + idYt + '/hqdefault.jpg';
      try { if (nouveau) await rest('POST', 'social_projets', Object.assign({ statut: 'idee' }, d)); else await rest('PATCH', 'social_projets?id=eq.' + p.id, d); v.remove(); afficher(); } catch (e) { toast(e.message); }
    };
  }

  // ───────────────────────────── Tendances de la semaine ─────────────────────────────
  function lundi(d) { d = new Date(d); var j = (d.getDay() + 6) % 7; d.setDate(d.getDate() - j); d.setHours(0, 0, 0, 0); return d; }
  // Mode de reproduction (stats.mode, rempli par la tâche du lundi) : rien n'est à tourner, pas de facecam.
  var MODES = { clic: ['En un clic', 'ok', 'Remix d\'un de nos réels (plans de commerce, voix off, sous-titres, carte DÉMO)'],
    motion: ['Motion design', 'bleu', 'Animation façon réel de Saïd : maquettes de téléphone, chiffres en orange, carte DÉMO'],
    carrousel: ['En carrousel', 'or', 'Carrousel de photos avec le texte sur les images, sans voix off, dernière image « Écris DÉMO »'] };
  MODES.photos = MODES.carrousel; // anciennes sélections
  // Deux sources : les commerçants de la niche (tendances normales) et les comptes qui conseillent les
  // commerçants (Marvin Ndiaye, Alex Hormozi…), rangés avec source = 'createurs' (demande de Paul, 13/12).
  var sourceTendances = 'niche';
  async function vueTendances(z) {
    var tous = await rest('GET', 'social_tendances?select=*&semaine=not.is.null&order=semaine.desc,rang.asc&limit=120');
    function deSource(t) { return t.source === 'createurs' ? 'createurs' : 'niche'; }
    var aTester = { niche: 0, createurs: 0 }, sems = {};
    tous.forEach(function (t) { var k = deSource(t); if (!sems[k]) sems[k] = t.semaine; if (t.semaine === sems[k] && t.statut === 'a_tester') aTester[k]++; });
    var ts = tous.filter(function (t) { return deSource(t) === sourceTendances; });
    var sem = ts.length ? ts[0].semaine : null;
    var liste = ts.filter(function (t) { return t.semaine === sem; });
    function interet(t) { var i = Number((t.stats || {}).interet); return isNaN(i) ? -1 : i; }
    liste.sort(function (a, b) { return (interet(b) - interet(a)) || ((a.rang || 99) - (b.rang || 99)); });
    var prochain = new Date(lundi(new Date()).getTime() + 7 * 86400000);
    var conseils = sourceTendances === 'createurs';
    var onglets = '<div class="rs-outils" style="margin:0 0 10px">' + [['niche', 'Tendances de la niche'], ['createurs', 'Comptes conseils aux commerçants']].map(function (o) {
      return '<button class="rs-btn petit' + (sourceTendances === o[0] ? ' or' : '') + '" data-source="' + o[0] + '">' + o[1] + (aTester[o[0]] ? ' (' + aTester[o[0]] + ')' : '') + '</button>';
    }).join('') + '</div>';
    var intro = conseils
      ? 'Ici, les vidéos qui marchent le mieux chez les comptes qui <b>conseillent les commerçants et les patrons</b> (Marvin Ndiaye, Alex Hormozi, Philippe Etchebest, L\'echommerces…). Ils parlent souvent face caméra : on ne garde que <b>l\'idée</b>, réécrite pour un commerçant de bouche et refaite <b>dans notre style, sans facecam</b>. '
      : 'Chaque <b>lundi matin</b>, je passe en revue les vidéos qui marchent dans la niche et je garde les <b>10 qu\'on peut refaire à la manière de Marchéo</b> : dans notre style (plans de commerce, sous-titres blanc et orange, carte « Écris DÉMO »), <b>sans facecam</b>, en un clic dans le Studio, en motion design ou en carrousel (sans voix off). Elles sont classées par intérêt pour nous. ';
    z.innerHTML = onglets + '<div class="rs-info">' + intro +
      (sem ? 'Sélection du ' + new Date(sem).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) + '. ' : '') + 'Prochaine sélection : lundi ' + prochain.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) + '.</div>' +
      (liste.length ? '<div class="rs-tendances">' + liste.map(function (t, n) {
        var s = t.stats || {}, m = MODES[s.mode];
        var etat = t.statut === 'en_test' ? '<button class="rs-btn petit" data-aller="studio">Dans le Studio, colonne En montage</button>' : t.statut === 'abandonne' ? tag('écartée', 'ko') : '';
        return '<div class="rs-carte rs-tendance' + (t.statut === 'abandonne' ? ' rs-passe' : '') + '"><div class="rs-tendance-tete"><span class="rs-rang">' + (n + 1) + '</span>' +
          (t.couverture ? '<img src="' + lienSur(t.couverture) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
          '<div><b>' + esc(t.titre) + '</b><div class="rs-note">@' + esc(String(t.compte || '').replace(/^@/, '')) + (s.likes != null ? ' · ' + nb(s.likes) + ' J\'aime' : '') + (s.coms != null ? ' · ' + nb(s.coms) + ' com.' : '') + (s.surperf ? ' · ' + esc(String(s.surperf).replace('.', ',')) + '× son habitude' : '') + '</div>' +
          '<div class="rs-meta" style="margin-top:4px">' + (m ? '<span title="' + esc(m[2]) + '">' + tag(m[0], m[1]) + '</span>' : '') + (s.interet != null ? tag('intérêt ' + s.interet + '/10', s.interet >= 7 ? 'ok' : '') : '') + '</div></div></div>' +
          (t.pourquoi ? '<p><b>Pourquoi ça marche :</b> ' + esc(t.pourquoi) + '</p>' : '') +
          (t.adaptation ? '<p><b>Notre version :</b> ' + esc(t.adaptation) + '</p>' : '') +
          (s.modele ? '<p><b>Sur le modèle de :</b> ' + esc(s.modele) + '</p>' : '') +
          (Array.isArray(s.carrousel) && s.carrousel.length ? '<details class="rs-carrousel"><summary>En carrousel (' + s.carrousel.length + ' images, sans voix off)</summary><ol>' + s.carrousel.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ol></details>' : '') +
          '<div class="rs-outils" style="margin:8px 0 0">' + (t.lien ? '<a class="rs-btn petit" href="' + lienSur(t.lien) + '" target="_blank" rel="noopener">Voir la vidéo</a>' : '') +
          (t.statut === 'a_tester' ? '<button class="rs-btn petit or" data-faire="' + t.id + '">On la refait</button>' + (s.mode !== 'carrousel' && s.mode !== 'photos' ? '<button class="rs-btn petit" data-faire="' + t.id + '" data-carrousel="1">En carrousel</button>' : '') + '<button class="rs-btn petit" data-passer="' + t.id + '">Pas pour nous</button>' : etat) + '</div></div>';
      }).join('') + '</div>' : '<div class="rs-carte"><div class="rs-vide">' + (conseils ? 'La première sélection des comptes conseils arrive lundi matin.' : 'La première sélection arrive lundi matin.') + '<br>Pour lire les comptes de la niche, elle a besoin de l\'autorisation statistiques sur le jeton Meta (onglet Connexion).</div></div>');
    z.querySelectorAll('[data-faire]').forEach(function (b) {
      b.onclick = async function () {
        var t = liste.find(function (x) { return String(x.id) === b.dataset.faire; });
        var s = t.stats || {}, mode = b.dataset.carrousel ? 'carrousel' : (s.mode === 'photos' ? 'carrousel' : (MODES[s.mode] ? s.mode : 'clic')), modele = Number(s.modele_id) || null;
        var car = mode === 'carrousel';
        var v = panneau('<div class="rs-panneau-tete"><div><h2>' + (car ? 'On la refait en carrousel' : 'On la refait') + '</h2><div class="rs-note">« ' + esc(t.titre || '') + ' » (@' + esc(String(t.compte || '').replace(/^@/, '')) + ', ' + esc(MODES[mode][0].toLowerCase()) + '). Dis-moi comment tu la veux : je pars de ta note pour le montage.</div></div>' +
          '<div class="rs-outils"><button class="rs-btn or" id="tOk">Envoyer au montage</button><button class="rs-btn" data-fermer>Fermer</button></div></div>' +
          (t.adaptation ? '<label class="rs-champ">Ce que je proposais</label><div class="rs-legende">' + esc(t.adaptation) + '</div>' : '') +
          '<label class="rs-champ">Accroche</label><input id="tAcc" value="' + esc(s.accroche || '') + '">' +
          '<label class="rs-champ">Ta note : comment tu veux qu\'on la refasse, l\'angle à prendre</label><textarea id="tNote" rows="5" placeholder="Ex. : prends l\'angle du boucher qui perd des clients le samedi, finis sur le chiffre, ton plus direct."></textarea>' +
          '<div class="rs-note" style="margin-top:6px">Ta note passe avant ma proposition pendant le montage. Tu peux laisser vide.</div>');
        setTimeout(function () { var n = v.querySelector('#tNote'); if (n) n.focus(); }, 50);
        v.querySelector('#tOk').onclick = async function () {
        var note = v.querySelector('#tNote').value.trim(), acc = v.querySelector('#tAcc').value.trim() || s.accroche || null;
        var consigne = (note ? 'Note de Paul (prioritaire) : ' + note + '\n' : '') + (t.source === 'createurs' ? 'Idée d\'un compte conseil (@' : 'Tendance de la semaine (@') + String(t.compte || '').replace(/^@/, '') + ', ' + MODES[mode][0].toLowerCase() + ') : ' + (t.adaptation || t.titre) + (t.lien ? '\nModèle externe : ' + t.lien : '');
        var bo = this; bo.disabled = true;
        try {
          var fiche = { titre: 'Tendance : ' + t.titre, accroche: acc, format: car ? 'carrousel' : 'reel_essai', essai: !car, statut: 'montage', tags: ['tendance', mode], notes: consigne,
            script: { tendance: { id: t.id, mode: mode, lien: t.lien || null, adaptation: t.adaptation || null, modele_id: modele, note: note || null } } };
          if (car) fiche.script.carrousel = { diapos: Array.isArray(s.carrousel) ? s.carrousel : [], voix_off: false };
          if (mode === 'clic' && modele) {
            fiche.parent_id = modele; fiche.tags = ['remix', 'tendance', mode];
            fiche.script.remix = { source_id: modele, changements: ['accroche', 'cadrage', 'couleurs'], consigne: consigne };
          }
          var r = await rest('POST', 'social_contenus', fiche, 'return=representation');
          await rest('PATCH', 'social_tendances?id=eq.' + t.id, { statut: 'en_test', contenu_id: r[0].id }); toast('Ajoutée au Studio, colonne En montage'); v.remove(); afficher();
        } catch (e) { bo.disabled = false; toast(e.message); }
        };
      };
    });
    z.querySelectorAll('[data-aller]').forEach(function (b) { b.onclick = function () { aller(b.dataset.aller); }; });
    z.querySelectorAll('[data-source]').forEach(function (b) { b.onclick = function () { sourceTendances = b.dataset.source; afficher(); }; });
    z.querySelectorAll('[data-passer]').forEach(function (b) { b.onclick = async function () { try { await rest('PATCH', 'social_tendances?id=eq.' + b.dataset.passer, { statut: 'abandonne' }); afficher(); } catch (e) { toast(e.message); } }; });
  }

  // ───────────────────────────── Connexion ─────────────────────────────
  async function vueConnexion(z) {
    var c = await api('connexion');
    var ext = c.extension || {}, d = c.detail || {}, ig = d.instagram || {};
    var etat = { connecte: ['Connecté', 'ok'], non_connecte: ['Non connecté', 'ko'], a_verifier: ['À vérifier', 'or'], jeton_expire: ['Jeton expiré', 'ko'], sans_instagram: ['Page sans Instagram', 'or'] }[c.statut] || [c.statut, ''];
    var enLigne = ext.vue_le && (Date.now() - new Date(ext.vue_le).getTime()) < 20 * 60000;
    z.innerHTML = '<div class="rs-deux"><div class="rs-carte"><h3>Instagram + Facebook (Meta) ' + tag(etat[0], etat[1]) + '</h3>' +
      (c.statut === 'connecte' ? '<div class="rs-ligne-l"><span>Compte</span><b>@' + esc(ig.username || '') + ' · ' + nb(ig.followers_count) + ' abonnés</b></div><div class="rs-ligne-l"><span>Page</span><b>' + esc(d.page || '') + '</b></div>' +
        '<div class="rs-ligne-l"><span>Mise à jour automatique</span><b>4 fois par jour · dernière ' + depuis(c.derniere_synchro) + '</b></div><div class="rs-ligne-l"><span>Jeton</span><b>expire le ' + dt(c.expire_le) + '</b></div>' : '') +
      (d.stats_refusees ? '<div class="rs-erreur" style="margin-top:10px"><b>Il manque l\'autorisation statistiques.</b> Meta donne nos publications mais pas les vues, partages et enregistrements, ni les comptes de la niche pour les tendances. Refaites le jeton en cochant aussi <code>instagram_manage_insights</code>, puis collez-le ci-dessous.</div>' : '') +
      (d.fb_erreur ? '<div class="rs-erreur" style="margin-top:10px"><b>Les réels ne partent pas sur la Page Facebook.</b> ' + esc(d.fb_erreur) + ' Refaites le jeton en cochant aussi <code>pages_manage_posts</code>, puis collez-le ci-dessous.</div>' : '') +
      '<label class="rs-champ">Nouveau jeton Meta (commence par EAA…)</label><input id="cJeton" type="password" autocomplete="off" style="width:100%" placeholder="Collez le jeton longue durée">' +
      '<div class="rs-outils" style="margin-top:8px"><button class="rs-btn or" id="cEnreg">Enregistrer et synchroniser</button>' + (c.statut === 'connecte' ? '<button class="rs-btn" id="cSync">Synchroniser maintenant</button>' : '') + '</div>' +
      '<p class="rs-note">Le jeton reste sur le serveur, il n\'est jamais réaffiché. Pour le faire : developers.facebook.com/tools/explorer → votre application → cochez <code>instagram_basic</code>, <code>instagram_manage_insights</code>, <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>business_management</code>, <code>instagram_content_publish</code>, <code>pages_manage_posts</code> (publication sur la Page Facebook) → « Generate Access Token » → prolongez-le dans « Access Token Debugger ».</p></div>' +
      '<div class="rs-carte"><h3>Extension Marchéo Social (PC) ' + tag(enLigne ? 'en marche' : 'hors ligne', enLigne ? 'ok' : 'ko') + '</h3><div class="rs-ligne-l"><span>Version</span><b>' + esc(ext.version || '—') + '</b></div><div class="rs-ligne-l"><span>Dernier signe de vie</span><b>' + depuis(ext.vue_le) + '</b></div>' +
      '<p class="rs-note">Elle fait les J\'aime, les abonnements, les partages dans les groupes et envoie les conseils validés. Le PC doit rester allumé avec Chrome ouvert.</p></div></div>';
    async function synchro(b) { if (b) { b.disabled = true; b.textContent = 'Synchronisation…'; } var r = await meta('synchro', { max: 500 }); await api('scores').catch(function () {}); toast(r.lus + ' publications à jour' + (r.stats_refusees ? ' (sans les vues : autorisation manquante)' : '')); }
    z.querySelector('#cEnreg').onclick = async function () {
      var j = z.querySelector('#cJeton').value.trim(); if (!j) return;
      this.disabled = true; this.textContent = 'Synchronisation…';
      try { await api('connexion_jeton', { jeton: j }); z.querySelector('#cJeton').value = ''; await meta('verifier'); await synchro(); meta('veille').catch(function () {}); } catch (e) { toast(e.message); }
      afficher();
    };
    var s = z.querySelector('#cSync'); if (s) s.onclick = async function () { try { await synchro(s); } catch (e) { toast(e.message); } afficher(); };
  }

  var VUES = { apercu: vueApercu, valider: vueValider, studio: vueStudio, long: vueLong, tendances: vueTendances, connexion: vueConnexion };

  async function precharger() { try { var t = await api('conseils'); pastilleMenu((t || []).filter(function (c) { return c.statut === 'a_valider'; }).length); } catch (e) {} }

  window.reseauxOuvrirPage = ouvrir;
  window.reseauxPrecharger = precharger;
})();
