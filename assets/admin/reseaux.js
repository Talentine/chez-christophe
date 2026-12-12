/* CRM réseaux sociaux — admin Marchéo.
 *
 * Page « Réseaux sociaux » : pilotage de l'outil Marchéo Social (extension Chrome qui agit sur Instagram et
 * Facebook), studio de création (contenus, projets long format, méthode Hormozi), statistiques, veille,
 * tendances et connexion à l'API officielle de Meta.
 *
 * Données : fonction serveur public.social_crm (lecture + actions en liste blanche, admin seulement), tables
 * social_contenus / social_projets / social_veille / social_tendances / social_bibliotheque (RLS admin),
 * fonction Edge social-meta (Graph API). Rien n'est envoyé à Instagram ou Facebook depuis cette page :
 * l'outil agit au prochain passage selon les réglages.
 */
(function () {
  'use strict';

  var URL_SB = 'https://epvdzhzwfmtnioedyfgm.supabase.co';
  var CLE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVwdmR6aHp3Zm10bmlvZWR5ZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY0NDYwMTgsImV4cCI6MjA5MjAyMjAxOH0.NnMHas3OCJxfqQW3lUG9LDrklsuO_c9-Xpm41K5q1uc';

  var ONGLETS = [
    ['apercu', 'Vue d\'ensemble'],
    ['valider', 'À valider'],
    ['studio', 'Studio'],
    ['performances', 'Performances'],
    ['projets', 'Long format'],
    ['methode', 'Accroches & méthode'],
    ['veille', 'Veille & tendances'],
    ['comptes', 'Commerçants'],
    ['groupes', 'Groupes Facebook'],
    ['activite', 'Activité'],
    ['pilotage', 'Pilotage de l\'outil'],
    ['connexions', 'Connexions']
  ];
  var STATUTS = [
    ['idee', 'Idées'], ['script', 'Script'], ['tournage', 'Tournage'], ['montage', 'Montage'],
    ['pret', 'Prêt'], ['programme', 'Programmé'], ['publie', 'Publié'], ['analyse', 'Analysé']
  ];
  var FORMATS = [['reel', 'Réel'], ['reel_essai', 'Réel d\'essai'], ['carrousel', 'Carrousel'], ['post', 'Publication'], ['story', 'Story'],
    ['long_format', 'Long format'], ['extrait', 'Extrait de long format'], ['youtube', 'YouTube'], ['live', 'Live']];
  var TYPES_ACCROCHE = ['Étiquette', 'Conditionnelle', 'Ordre', 'Affirmation choc', 'Question', 'Chiffre', 'Récit', 'Scène', 'Prix', 'Secret', 'Avant/Après', 'Liste'];
  var PILIERS = ['Conseils commerçants', 'Preuve / témoignage', 'Coulisses Marchéo', 'Produit Marchéo', 'Éducation réseaux sociaux', 'Tendance / humour'];
  var METRIQUES = [['vues', 'Vues'], ['portee', 'Portée'], ['likes', 'J\'aime'], ['commentaires', 'Commentaires'], ['partages', 'Partages'], ['enregistrements', 'Enregistrements'], ['abonnes', 'Abonnés gagnés']];
  var SERIES = [
    ['ig_story', 'Stories aimées (IG)', '#F58230'], ['ig_like', 'Publications aimées (IG)', '#F4B942'],
    ['fb_like', 'J\'aime Pages (FB)', '#6FA8FF'], ['fb_partage', 'Partages groupes (FB)', '#3B6FD8'],
    ['ig_abonnement', 'Abonnements (IG)', '#5BBE3A'], ['fb_abonnement', 'Abonnements (FB)', '#2A7F18']
  ];
  var OBJECTIF_ESSAIS = 10;

  var R = { onglet: 'apercu', racine: null, cache: {}, tri: { performances: ['score', -1] } };

  // ───────────────────────────── Outils ─────────────────────────────
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function lienSur(u) { return /^https:\/\//i.test(String(u || '')) ? esc(u) : ''; }
  function nb(v) { var n = Number(v); return isFinite(n) ? n.toLocaleString('fr-FR') : '—'; }
  function dt(v, heure) {
    if (!v) return '—';
    var d = new Date(v); if (isNaN(d)) return '—';
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + (heure === false ? '' : ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));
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
  function toast(m) {
    var t = document.createElement('div'); t.className = 'rs-toast'; t.textContent = m; document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }
  async function api(op, p) {
    var r = await fetch(URL_SB + '/rest/v1/rpc/social_crm', {
      method: 'POST',
      headers: { apikey: CLE_ANON, Authorization: 'Bearer ' + (jeton() || CLE_ANON), 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_op: op, p: p || {} })
    });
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
    var r = await fetch(URL_SB + '/functions/v1/social-meta', {
      method: 'POST',
      headers: { apikey: CLE_ANON, Authorization: 'Bearer ' + (jeton() || ''), 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ action: action }, corps || {}))
    });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error || ('Erreur ' + r.status));
    return j;
  }
  function el(html) { var d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }
  function zone() { return R.racine && R.racine.querySelector('#rsContenu'); }
  function erreur(e) { var z = zone(); if (z) z.innerHTML = '<div class="rs-erreur">' + esc(e && e.message || e) + '</div>'; }
  function tag(t, c) { return '<span class="rs-tag ' + (c || '') + '">' + esc(t) + '</span>'; }
  function texteDe(t) {
    if (t == null) return '';
    if (Array.isArray(t)) return t.join('\n');
    if (typeof t === 'string') return t;
    return JSON.stringify(t);
  }
  function opts(liste, val) {
    return liste.map(function (o) { var v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('');
  }
  function interrupteur(id, coche, attrs) {
    return '<label class="rs-interrupteur"><input type="checkbox" id="' + id + '"' + (coche ? ' checked' : '') + ' ' + (attrs || '') + '><span></span></label>';
  }

  // ───────────────────────────── Ouverture ─────────────────────────────
  function ouvrir() {
    var page = document.getElementById('page-reseaux');
    if (!page) return;
    if (!R.racine) {
      page.innerHTML = '<div class="rs" id="rsRacine">' +
        '<div class="rs-tete"><div><h1>Réseaux sociaux</h1><p>Instagram marcheo.fr et Page Facebook Marchéo.fr : création, publication, analyse et prospection.</p></div>' +
        '<div><button class="rs-btn" id="rsActualiser">Actualiser</button></div></div>' +
        '<nav class="rs-onglets" id="rsOnglets"></nav><div id="rsContenu"></div></div>';
      R.racine = page.querySelector('#rsRacine');
      R.racine.querySelector('#rsActualiser').onclick = function () { R.cache = {}; afficher(); };
      try { var o = localStorage.getItem('rs_onglet'); if (o && ONGLETS.some(function (x) { return x[0] === o; })) R.onglet = o; } catch (e) {}
    }
    dessinerOnglets();
    afficher();
  }
  function dessinerOnglets() {
    var nav = R.racine.querySelector('#rsOnglets');
    nav.innerHTML = ONGLETS.map(function (o) {
      var p = o[0] === 'valider' && R.cache.nbValider ? '<span class="rs-pastille">' + R.cache.nbValider + '</span>' : '';
      return '<button data-o="' + o[0] + '" class="' + (o[0] === R.onglet ? 'actif' : '') + '">' + esc(o[1]) + p + '</button>';
    }).join('');
    nav.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () { R.onglet = b.dataset.o; try { localStorage.setItem('rs_onglet', R.onglet); } catch (e) {} dessinerOnglets(); afficher(); };
    });
  }
  async function afficher() {
    var z = zone(); if (!z) return;
    z.innerHTML = '<div class="rs-vide">Chargement…</div>';
    try {
      var f = VUES[R.onglet] || VUES.apercu;
      await f(z);
    } catch (e) { erreur(e); }
  }

  // ───────────────────────────── Vue d'ensemble ─────────────────────────────
  async function vueApercu(z) {
    var t = await api('tableau');
    R.cache.nbValider = t.a_valider || 0; dessinerOnglets();
    var k = t.kpi || {};
    function kpi(cle, titre) {
      var v = k[cle] || {};
      return '<div class="rs-carte rs-kpi"><div class="rs-kpi-l">' + esc(titre) + '</div><div class="rs-kpi-v">' + nb(v.auj || 0) + '</div>' +
        '<div class="rs-kpi-s">aujourd\'hui · ' + nb(v.j7 || 0) + ' sur 7 j · ' + nb(v.j30 || 0) + ' sur 30 j</div></div>';
    }
    var ab = t.abonnes || {};
    var pl = t.plan || {}; var quotas = pl.plafonds || {}, fait = pl.fait || {}, libs = pl.libelles || {};
    var noms = { ig_story: 'Stories aimées', ig_like: 'Publications aimées (IG)', ig_abonnement: 'Abonnements IG', fb_abonnement: 'Abonnements FB', fb_jaime: 'J\'aime Pages FB', fb_partage: 'Partages groupes', ig_conseil_envoi: 'Conseils stories', ig_dm_envoi: 'Messages', ig_commentaire: 'Commentaires IG', fb_commentaire: 'Commentaires FB', ig_ouverture_envoi: 'Premiers messages' };
    var lignesQ = Object.keys(noms).filter(function (c) { return quotas[c] > 0 || fait[c] > 0; }).map(function (c) {
      var p = quotas[c] ? Math.min(100, Math.round(100 * (fait[c] || 0) / quotas[c])) : 0;
      return '<div class="rs-ligne-q"><div><b>' + esc(noms[c] || libs[c] || c) + '</b><div class="rs-barre"><i style="width:' + p + '%"></i></div></div><div style="text-align:right">' + nb(fait[c] || 0) + ' / ' + nb(quotas[c] || 0) + '</div></div>';
    }).join('');
    var dp = t.dernier_passage || {};
    var c = t.contenus || {};
    z.innerHTML =
      (t.a_valider ? '<div class="rs-info"><b>' + t.a_valider + ' conseil' + (t.a_valider > 1 ? 's' : '') + ' story à valider</b> avant 21 h. <button class="rs-btn petit or" data-aller="valider">Les voir</button></div>' : '') +
      '<div class="rs-grille">' + kpi('ig_story', 'Stories aimées (Instagram)') + kpi('ig_like', 'Publications aimées (Instagram)') + kpi('fb_like', 'J\'aime sur des Pages (Facebook)') +
      kpi('fb_partage', 'Partages dans les groupes') + kpi('ig_abonnement', 'Abonnements Instagram') + kpi('fb_abonnement', 'Abonnements Facebook') +
      '<div class="rs-carte rs-kpi"><div class="rs-kpi-l">Nouveaux abonnés marcheo.fr</div><div class="rs-kpi-v">' + nb(ab.auj || 0) + '</div><div class="rs-kpi-s">aujourd\'hui · ' + nb(ab.j7 || 0) + ' sur 7 j</div></div>' +
      '<div class="rs-carte rs-kpi"><div class="rs-kpi-l">Contenus publiés (30 j)</div><div class="rs-kpi-v">' + nb(c.publies30 || 0) + '</div><div class="rs-kpi-s">' + nb(c.vues30 || 0) + ' vues · ' + nb(c.programmes || 0) + ' programmés</div></div></div>' +
      '<div class="rs-deux"><div class="rs-carte"><h3>Activité de l\'outil, 14 jours</h3>' + graphe(t.serie || []) + '</div>' +
      '<div class="rs-carte"><h3>Aujourd\'hui, par rapport aux plafonds</h3>' + (lignesQ || '<div class="rs-vide">Rien de prévu.</div>') + '</div></div>' +
      '<div class="rs-deux"><div class="rs-carte"><h3>Santé de l\'outil</h3>' +
        '<div class="rs-ligne-q"><span>Dernier passage</span><b>' + depuis(dp.le) + '</b></div>' +
        '<div class="rs-ligne-q"><span>Passages aujourd\'hui</span><b>' + nb(t.passages_auj || 0) + '</b></div>' +
        '<div class="rs-ligne-q"><span>Blocages Instagram/Facebook (7 j)</span><b>' + (t.blocages7 ? tag(t.blocages7, 'ko') : tag('aucun', 'ok')) + '</b></div>' +
        '<div class="rs-ligne-q"><span>Alertes non traitées</span><b>' + nb(t.alertes || 0) + '</b></div>' +
        '<div class="rs-ligne-q"><span>Commerçants suivis</span><b>' + nb((t.suivis || {}).instagram) + ' IG · ' + nb((t.suivis || {}).facebook) + ' FB</b></div>' +
        '<div class="rs-ligne-q"><span>Groupes Facebook où partager</span><b>' + nb((t.groupes || {}).autorises) + ' / ' + nb((t.groupes || {}).total) + '</b></div>' +
        (t.silence ? '<p class="rs-note">Mode « offreur » : ' + esc(t.silence.raison || '') + '</p>' : '') +
      '</div><div class="rs-carte"><h3>Production de contenus</h3>' + pipelineMini(c.pipeline || {}) + '<p class="rs-note">Objectif : ' + OBJECTIF_ESSAIS + ' réels d\'essai par jour. Le studio suit chaque contenu de l\'idée à l\'analyse.</p>' +
        '<button class="rs-btn petit" data-aller="studio">Ouvrir le studio</button></div></div>';
    z.querySelectorAll('[data-aller]').forEach(function (b) { b.onclick = function () { R.onglet = b.dataset.aller; dessinerOnglets(); afficher(); }; });
  }
  function graphe(serie) {
    if (!serie.length) return '<div class="rs-vide">Pas encore de données.</div>';
    var max = 1;
    serie.forEach(function (j) { var s = 0; SERIES.forEach(function (x) { s += (j.n || {})[x[0]] || 0; }); if (s > max) max = s; });
    var cols = serie.map(function (j) {
      var tot = 0;
      var segs = SERIES.map(function (x) { var v = (j.n || {})[x[0]] || 0; tot += v; return v ? '<i title="' + esc(x[1] + ' : ' + v) + '" style="height:' + (100 * v / max) + 'px;background:' + x[2] + '"></i>' : ''; }).join('');
      return '<div class="rs-col" title="' + esc(j.jour + ' : ' + tot + ' actions') + '">' + segs + '</div>';
    }).join('');
    var x = serie.map(function (j) { return '<span>' + esc(String(j.jour).slice(8, 10)) + '</span>'; }).join('');
    return '<div class="rs-graph">' + cols + '</div><div class="rs-graph-x">' + x + '</div><div class="rs-legende">' +
      SERIES.map(function (s) { return '<span><i style="background:' + s[2] + '"></i>' + esc(s[1]) + '</span>'; }).join('') + '</div>';
  }
  function pipelineMini(p) {
    return STATUTS.map(function (s) {
      return '<div class="rs-ligne-q"><span>' + esc(s[1]) + '</span><b style="text-align:right">' + nb(p[s[0]] || 0) + '</b></div>';
    }).join('');
  }

  // ───────────────────────────── À valider ─────────────────────────────
  async function vueValider(z) {
    var res = await Promise.all([api('conseils'), api('alertes')]);
    var conseils = res[0] || [], alertes = res[1] || [];
    var aval = conseils.filter(function (c) { return c.statut === 'a_valider'; });
    R.cache.nbValider = aval.length; dessinerOnglets();
    var autres = conseils.filter(function (c) { return c.statut !== 'a_valider'; }).slice(0, 15);
    function carte(c) {
      var imgs = (c.stories || []).slice(0, 4).map(function (s) { return '<a href="' + lienSur('https://www.instagram.com' + (String(s.url || '').indexOf('/') === 0 ? s.url : '/')) + '" target="_blank" rel="noopener"><img loading="lazy" referrerpolicy="no-referrer" src="' + lienSur(s.image) + '" alt=""></a>'; }).join('');
      if (!imgs) imgs = (c.images || []).slice(0, 4).map(function (u) { return '<a href="' + lienSur(u) + '" target="_blank" rel="noopener"><img loading="lazy" referrerpolicy="no-referrer" src="' + lienSur(u) + '" alt=""></a>'; }).join('');
      return '<div class="rs-carte" style="margin-bottom:12px"><div class="rs-conseil"><div class="rs-conseil-imgs">' + (imgs || '<span class="rs-note">Images des stories expirées</span>') + '</div><div>' +
        '<h3><span>' + esc(c.nom || c.compte) + ' <span class="rs-note">' + esc(c.compte) + '</span></span><span>' + tag('n°' + c.id) + '</span></h3>' +
        '<textarea data-texte="' + c.id + '" rows="4">' + esc(texteDe(c.texte)) + '</textarea>' +
        '<div class="rs-outils" style="margin-top:8px"><button class="rs-btn ok" data-valider="' + c.id + '">Valider (envoi vers 21 h)</button>' +
        '<button class="rs-btn ko" data-refuser="' + c.id + '">Refuser</button>' +
        '<a class="rs-btn petit" href="' + lienSur(c.lien) + '" target="_blank" rel="noopener">Voir ses stories</a></div>' +
        '<p class="rs-note">Écrit ' + depuis(c.ecrit_le) + '. Vous pouvez modifier le texte avant de valider : c\'est votre version qui part.</p></div></div></div>';
    }
    z.innerHTML = '<div class="rs-carte" style="margin-bottom:16px"><h3>Conseils stories à valider (' + aval.length + ')</h3>' +
      (aval.length ? '' : '<div class="rs-vide">Rien à valider pour l\'instant. Les conseils du soir sont écrits entre 17 h et 20 h.</div>') + '</div>' +
      aval.map(carte).join('') +
      '<div class="rs-carte" style="margin-bottom:16px"><h3>Derniers conseils</h3><div class="rs-defile"><table class="rs-table"><tr><th>Compte</th><th>Statut</th><th>Texte</th><th>Envoyé</th></tr>' +
      (autres.map(function (c) { return '<tr><td>' + esc(c.compte) + '</td><td>' + tag(c.statut, c.statut === 'envoye' ? 'ok' : (c.statut === 'refuse' || c.statut === 'abandonne' ? 'ko' : '')) + '</td><td>' + esc(texteDe(c.texte) || c.decision || '').slice(0, 220) + '</td><td>' + dt(c.envoye_le) + '</td></tr>'; }).join('') || '<tr><td colspan="4" class="rs-vide">Aucun.</td></tr>') +
      '</table></div></div>' +
      '<div class="rs-carte"><h3>Alertes de l\'outil (' + alertes.length + ')</h3><div class="rs-defile"><table class="rs-table"><tr><th>Quand</th><th>Type</th><th>Message</th><th></th></tr>' +
      (alertes.map(function (a) { return '<tr><td>' + dt(a.cree_le) + '</td><td>' + tag(a.genre || '—', 'or') + '</td><td>' + esc(a.texte || '').slice(0, 600) + (a.lien ? ' <a href="' + lienSur(a.lien) + '" target="_blank" rel="noopener">ouvrir</a>' : '') + '</td><td><button class="rs-btn petit" data-traiter="' + a.id + '">Traité</button></td></tr>'; }).join('') || '<tr><td colspan="4" class="rs-vide">Aucune alerte en attente.</td></tr>') +
      '</table></div></div>';
    z.querySelectorAll('[data-valider]').forEach(function (b) {
      b.onclick = async function () {
        var id = b.dataset.valider; var t = z.querySelector('[data-texte="' + id + '"]').value.trim();
        if (!t) { toast('Le texte est vide'); return; }
        b.disabled = true;
        try { await api('conseil_valider', { id: Number(id), texte: t }); toast('Validé : il partira au passage de 21 h 10'); afficher(); } catch (e) { b.disabled = false; toast(e.message); }
      };
    });
    z.querySelectorAll('[data-refuser]').forEach(function (b) {
      b.onclick = async function () { if (!confirm('Refuser ce conseil ? Il ne partira pas.')) return; try { await api('conseil_refuser', { id: Number(b.dataset.refuser) }); afficher(); } catch (e) { toast(e.message); } };
    });
    z.querySelectorAll('[data-traiter]').forEach(function (b) {
      b.onclick = async function () { try { await api('alerte_traiter', { id: Number(b.dataset.traiter) }); b.closest('tr').remove(); } catch (e) { toast(e.message); } };
    });
  }

  // ───────────────────────────── Studio ─────────────────────────────
  async function chargerContenus() {
    R.cache.contenus = await rest('GET', 'social_contenus?select=*&order=maj.desc&limit=1500');
    return R.cache.contenus;
  }
  async function vueStudio(z) {
    var cs = await chargerContenus();
    var auj = new Date(); auj.setHours(0, 0, 0, 0);
    var essaisAuj = cs.filter(function (c) { return c.essai || c.format === 'reel_essai'; }).filter(function (c) { var d = c.date_prevue || c.publie_le; return d && new Date(d) >= auj && new Date(d) < new Date(auj.getTime() + 86400000); }).length;
    z.innerHTML = '<div class="rs-outils"><button class="rs-btn or" id="rsNouveau">+ Nouveau contenu</button>' +
      '<input id="rsFiltre" placeholder="Rechercher (titre, accroche, code)…" style="min-width:220px">' +
      '<select id="rsFormat"><option value="">Tous les formats</option>' + opts(FORMATS, '') + '</select>' +
      '<span class="rs-tag ' + (essaisAuj >= OBJECTIF_ESSAIS ? 'ok' : 'or') + '">Réels d\'essai aujourd\'hui : ' + essaisAuj + ' / ' + OBJECTIF_ESSAIS + '</span>' +
      '<button class="rs-btn petit" id="rsVueCal">Calendrier 14 jours</button></div>' +
      '<div id="rsKanban"></div><div id="rsCal" style="margin-top:16px"></div>';
    function dessiner() {
      var q = z.querySelector('#rsFiltre').value.toLowerCase(), f = z.querySelector('#rsFormat').value;
      var liste = cs.filter(function (c) { return (!f || c.format === f) && (!q || ((c.titre || '') + ' ' + (c.accroche || '') + ' ' + (c.code || '')).toLowerCase().indexOf(q) >= 0); });
      z.querySelector('#rsKanban').innerHTML = '<div class="rs-kanban">' + STATUTS.map(function (s) {
        var items = liste.filter(function (c) { return c.statut === s[0]; });
        if (s[0] === 'publie' || s[0] === 'analyse') items = items.sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).slice(0, 40);
        return '<div class="rs-col-k" data-statut="' + s[0] + '"><h4><span>' + esc(s[1]) + '</span><span>' + items.length + '</span></h4>' +
          items.map(carteContenu).join('') + '</div>';
      }).join('') + '</div>';
      brancherKanban(z);
    }
    z.querySelector('#rsFiltre').oninput = dessiner;
    z.querySelector('#rsFormat').onchange = dessiner;
    z.querySelector('#rsNouveau').onclick = function () { editerContenu(null); };
    z.querySelector('#rsVueCal').onclick = function () { calendrier(z.querySelector('#rsCal'), cs); };
    dessiner();
  }
  function carteContenu(c) {
    var s = c.stats || {};
    return '<div class="rs-carte-c" draggable="true" data-id="' + c.id + '"><b>' + esc(c.titre) + '</b>' +
      (c.accroche && c.accroche !== c.titre ? '<div class="rs-note" style="margin-bottom:4px">« ' + esc(c.accroche).slice(0, 90) + ' »</div>' : '') +
      '<div class="rs-meta">' + (c.code ? tag(c.code) : '') + tag((FORMATS.find(function (f) { return f[0] === c.format; }) || [0, c.format])[1], c.format === 'reel_essai' ? 'or' : '') +
      (c.gagnant ? tag('★ fonctionne', 'ok') : '') + (c.date_prevue ? tag(dt(c.date_prevue), 'bleu') : '') +
      (s.vues != null ? tag(nb(s.vues) + ' vues') : '') + (c.score != null ? tag('score ' + Math.round(c.score)) : '') + '</div></div>';
  }
  function brancherKanban(z) {
    z.querySelectorAll('.rs-carte-c').forEach(function (c) {
      c.onclick = function () { var x = (R.cache.contenus || []).find(function (k) { return String(k.id) === c.dataset.id; }); editerContenu(x); };
      c.ondragstart = function (e) { e.dataTransfer.setData('text/plain', c.dataset.id); };
    });
    z.querySelectorAll('.rs-col-k').forEach(function (col) {
      col.ondragover = function (e) { e.preventDefault(); col.classList.add('survol'); };
      col.ondragleave = function () { col.classList.remove('survol'); };
      col.ondrop = async function (e) {
        e.preventDefault(); col.classList.remove('survol');
        var id = e.dataTransfer.getData('text/plain'); if (!id) return;
        try { await rest('PATCH', 'social_contenus?id=eq.' + encodeURIComponent(id), { statut: col.dataset.statut }); var x = R.cache.contenus.find(function (k) { return String(k.id) === id; }); if (x) x.statut = col.dataset.statut; afficher(); }
        catch (err) { toast(err.message); }
      };
    });
  }
  function calendrier(box, cs) {
    var auj = new Date(); auj.setHours(0, 0, 0, 0);
    var jours = [];
    for (var i = 0; i < 14; i++) jours.push(new Date(auj.getTime() + i * 86400000));
    box.innerHTML = '<div class="rs-carte"><h3>Calendrier de publication, 14 jours <span class="rs-note">objectif ' + OBJECTIF_ESSAIS + ' réels d\'essai par jour</span></h3><div class="rs-cal">' + jours.map(function (d) {
      var items = cs.filter(function (c) { var x = c.date_prevue || c.publie_le; if (!x) return false; x = new Date(x); return x >= d && x < new Date(d.getTime() + 86400000); });
      var ess = items.filter(function (c) { return c.essai || c.format === 'reel_essai'; }).length;
      return '<div><div class="rs-jour"><span>' + d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + '</span>' + tag(ess + '/' + OBJECTIF_ESSAIS, ess >= OBJECTIF_ESSAIS ? 'ok' : 'or') + '</div>' +
        items.map(function (c) { return '<div class="rs-item" data-id="' + c.id + '">' + esc(dt(c.date_prevue || c.publie_le).slice(6)) + ' ' + esc(c.titre) + '</div>'; }).join('') + '</div>';
    }).join('') + '</div></div>';
    box.querySelectorAll('.rs-item').forEach(function (it) { it.onclick = function () { editerContenu(cs.find(function (c) { return String(c.id) === it.dataset.id; })); }; });
  }

  // Fiche contenu (création, script Hormozi, statistiques, remix)
  function panneau(html) {
    var v = el('<div class="rs-voile rs"><div class="rs-panneau">' + html + '</div></div>');
    v.onclick = function (e) { if (e.target === v) v.remove(); };
    document.body.appendChild(v);
    var f = v.querySelector('[data-fermer]'); if (f) f.onclick = function () { v.remove(); };
    return v;
  }
  function verifierScript(c) {
    var acc = (c.accroche || '').trim(), leg = c.legende || '', sc = c.script || {};
    var tags = (String(c.hashtags || '') + ' ' + leg).match(/#[\w\u00C0-\u00FF]+/g) || [];
    return [
      [acc && acc.split(/\s+/).length <= 12, 'Accroche courte (12 mots au plus)'],
      [/\d|boucher|primeur|fromag|boulang|poisson|traiteur|charcut|commer|caviste|épic|artisan|producteur|marché/i.test(acc), 'L\'accroche interpelle un métier ou donne un chiffre'],
      [!!(sc.retenir || '').trim(), 'Une boucle qui retient (problème, tension, « le 3e point… »)'],
      [!!(sc.valeur || '').trim(), 'La valeur est donnée (la promesse de l\'accroche est tenue)'],
      [!!(sc.preuve || '').trim(), 'Une preuve (chiffre, vrai commerçant, avant/après)'],
      [!!(sc.appel || '').trim() && !/DÉMO|DEMO/i.test(sc.appel + ' ' + leg), 'Appel doux, sans « écris DÉMO » (position d\'offreur)'],
      [tags.length <= 5, '5 mots-dièse au plus (' + tags.length + ')'],
      [!!sc.texte_ecran, 'Accroche écrite à l\'écran dès la 1re image'],
      [!!sc.charte, 'Charte : logo marchéo.fr en haut, blanc et orange, une seule police']
    ];
  }
  function editerContenu(c) {
    var nouveau = !c;
    c = c || { titre: '', format: 'reel', statut: 'idee', plateformes: ['instagram'], script: {}, stats: {} };
    var sc = c.script || {}, s = c.stats || {};
    var dv = c.date_prevue ? new Date(new Date(c.date_prevue).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    var v = panneau('<div class="rs-panneau-tete"><div><h2>' + (nouveau ? 'Nouveau contenu' : esc(c.titre)) + '</h2><div class="rs-note">' + (c.code ? esc(c.code) + ' · ' : '') + (c.publie_le ? 'publié le ' + dt(c.publie_le) : 'pas encore publié') + (c.lien ? ' · <a href="' + lienSur(c.lien) + '" target="_blank" rel="noopener">voir</a>' : '') + '</div></div>' +
      '<div class="rs-outils"><button class="rs-btn or" id="cSauver">Enregistrer</button>' + (nouveau ? '' : '<button class="rs-btn" id="cRemix">Remixer (version d\'essai)</button><button class="rs-btn ko petit" id="cSuppr">Supprimer</button>') + '<button class="rs-btn" data-fermer>Fermer</button></div></div>' +
      '<div class="rs-form2">' +
        '<div><label class="rs-champ">Titre</label><input id="cTitre" value="' + esc(c.titre) + '"></div>' +
        '<div><label class="rs-champ">Code (R001, T032…)</label><input id="cCode" value="' + esc(c.code || '') + '"></div>' +
        '<div><label class="rs-champ">Format</label><select id="cFormat">' + opts(FORMATS, c.format) + '</select></div>' +
        '<div><label class="rs-champ">Étape</label><select id="cStatut">' + opts(STATUTS, c.statut) + '<option value="archive"' + (c.statut === 'archive' ? ' selected' : '') + '>Archivé</option></select></div>' +
        '<div><label class="rs-champ">Pilier éditorial</label><input id="cPilier" list="rsPiliers" value="' + esc(c.pilier || '') + '"><datalist id="rsPiliers">' + PILIERS.map(function (p) { return '<option value="' + esc(p) + '">'; }).join('') + '</datalist></div>' +
        '<div><label class="rs-champ">Métier visé</label><input id="cCible" value="' + esc(c.cible || '') + '" placeholder="boucher, primeur, tous…"></div>' +
        '<div><label class="rs-champ">Publication prévue</label><input id="cDate" type="datetime-local" value="' + dv + '"></div>' +
        '<div><label class="rs-champ">Plateformes</label><select id="cPlat"><option value="instagram">Instagram</option><option value="instagram,facebook"' + ((c.plateformes || []).indexOf('facebook') >= 0 ? ' selected' : '') + '>Instagram + Facebook</option><option value="facebook"' + ((c.plateformes || []).join() === 'facebook' ? ' selected' : '') + '>Facebook</option><option value="youtube"' + ((c.plateformes || []).indexOf('youtube') >= 0 ? ' selected' : '') + '>YouTube</option></select></div>' +
      '</div>' +
      '<label class="rs-champ" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="cEssai"' + (c.essai || c.format === 'reel_essai' ? ' checked' : '') + '> Réel d\'essai (montré d\'abord aux non-abonnés)</label>' +
      '<label class="rs-champ" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="cGagnant"' + (c.gagnant ? ' checked' : '') + '> ★ Réel qui fonctionne (à remixer)</label>' +
      '<div class="rs-carte" style="margin-top:14px"><h3>Script (méthode Hormozi : accroche → retenir → récompenser)</h3><div class="rs-script">' +
        '<div><label class="rs-champ">1. Accroche (0 à 3 s : dite ET écrite à l\'écran)</label><input id="cAccroche" style="width:100%" value="' + esc(c.accroche || '') + '"><select id="cTypeAcc" style="margin-top:6px"><option value="">Type d\'accroche…</option>' + opts(TYPES_ACCROCHE, c.type_accroche) + '</select> <button class="rs-btn petit" id="cIdees">Idées d\'accroches</button></div>' +
        '<div><label class="rs-champ">2. Retenir (le problème, la tension, la boucle ouverte)</label><textarea id="cRetenir">' + esc(sc.retenir || '') + '</textarea></div>' +
        '<div><label class="rs-champ">3. Récompenser (la valeur : Un… Deux… Trois…)</label><textarea id="cValeur">' + esc(sc.valeur || '') + '</textarea></div>' +
        '<div><label class="rs-champ">4. Preuve (chiffre, vrai commerçant, avant/après)</label><textarea id="cPreuve" rows="2">' + esc(sc.preuve || '') + '</textarea></div>' +
        '<div><label class="rs-champ">5. Appel doux</label><input id="cAppel" style="width:100%" value="' + esc(sc.appel || '') + '" placeholder="Envoie ce réel à un commerçant qui en a besoin."></div>' +
        '<div><label class="rs-champ">Plans / tournage</label><textarea id="cPlans">' + esc(sc.plans || '') + '</textarea></div>' +
      '</div><label class="rs-check"><input type="checkbox" id="cEcran"' + (sc.texte_ecran ? ' checked' : '') + '> Accroche écrite à l\'écran dès la 1re image</label>' +
      '<label class="rs-check"><input type="checkbox" id="cCharte"' + (sc.charte ? ' checked' : '') + '> Charte respectée (logo marchéo.fr en haut, blanc et orange #F58230, une seule police)</label>' +
      '<div id="cVerif" style="margin-top:8px"></div></div>' +
      '<label class="rs-champ">Légende</label><textarea id="cLegende" rows="5">' + esc(c.legende || '') + '</textarea>' +
      '<div class="rs-form2"><div><label class="rs-champ">Mots-dièse (5 au plus)</label><input id="cTags" value="' + esc(c.hashtags || '') + '"></div>' +
      '<div><label class="rs-champ">Fichier vidéo (chemin PC, Drive…)</label><input id="cFichier" value="' + esc(c.fichier || '') + '"></div>' +
      '<div><label class="rs-champ">Lien de la publication</label><input id="cLien" value="' + esc(c.lien || '') + '"></div>' +
      '<div><label class="rs-champ">Durée (s)</label><input id="cDuree" type="number" value="' + esc(c.duree_s || '') + '"></div></div>' +
      '<div class="rs-carte" style="margin-top:14px"><h3>Statistiques' + (c.stats_maj ? ' <span class="rs-note">mises à jour ' + depuis(c.stats_maj) + (c.source === 'meta' ? ' (Meta)' : '') + '</span>' : '') + '</h3><div class="rs-form2">' +
        METRIQUES.map(function (m) { return '<div><label class="rs-champ">' + esc(m[1]) + '</label><input type="number" data-stat="' + m[0] + '" value="' + esc(s[m[0]] != null ? s[m[0]] : '') + '"></div>'; }).join('') +
      '</div>' + (c.score != null ? '<p class="rs-note">Score : <b>' + Math.round(c.score) + ' / 100</b> (rang parmi tous nos contenus : vues, portée, J\'aime, commentaires, partages, enregistrements, abonnés).</p>' : '') + '</div>' +
      '<label class="rs-champ">Notes</label><textarea id="cNotes">' + esc(c.notes || '') + '</textarea>' +
      '<div id="cEnfants"></div>');
    function lire() {
      var stats = {}; v.querySelectorAll('[data-stat]').forEach(function (i) { if (i.value !== '') stats[i.dataset.stat] = Number(i.value); });
      var d = v.querySelector('#cDate').value;
      return {
        titre: v.querySelector('#cTitre').value.trim() || v.querySelector('#cAccroche').value.trim() || 'Sans titre',
        code: v.querySelector('#cCode').value.trim() || null,
        format: v.querySelector('#cFormat').value, statut: v.querySelector('#cStatut').value,
        pilier: v.querySelector('#cPilier').value.trim() || null, cible: v.querySelector('#cCible').value.trim() || null,
        date_prevue: d ? new Date(d).toISOString() : null,
        plateformes: v.querySelector('#cPlat').value.split(','),
        essai: v.querySelector('#cEssai').checked || v.querySelector('#cFormat').value === 'reel_essai',
        gagnant: v.querySelector('#cGagnant').checked,
        accroche: v.querySelector('#cAccroche').value.trim() || null, type_accroche: v.querySelector('#cTypeAcc').value || null,
        script: { retenir: v.querySelector('#cRetenir').value, valeur: v.querySelector('#cValeur').value, preuve: v.querySelector('#cPreuve').value,
          appel: v.querySelector('#cAppel').value, plans: v.querySelector('#cPlans').value, texte_ecran: v.querySelector('#cEcran').checked, charte: v.querySelector('#cCharte').checked },
        legende: v.querySelector('#cLegende').value || null, hashtags: v.querySelector('#cTags').value.trim() || null,
        fichier: v.querySelector('#cFichier').value.trim() || null, lien: v.querySelector('#cLien').value.trim() || null,
        duree_s: v.querySelector('#cDuree').value ? Number(v.querySelector('#cDuree').value) : null,
        stats: Object.assign({}, c.stats || {}, stats), notes: v.querySelector('#cNotes').value || null
      };
    }
    function verif() {
      var l = verifierScript(lire()); var ok = l.filter(function (x) { return x[0]; }).length;
      v.querySelector('#cVerif').innerHTML = '<b style="font-size:13px">Contrôle avant publication : ' + ok + ' / ' + l.length + '</b>' +
        l.map(function (x) { return '<div class="rs-check ' + (x[0] ? 'ok' : '') + '">' + (x[0] ? '✓' : '○') + ' ' + esc(x[1]) + '</div>'; }).join('');
    }
    v.querySelectorAll('input,textarea,select').forEach(function (i) { i.addEventListener('input', verif); i.addEventListener('change', verif); });
    verif();
    v.querySelector('#cIdees').onclick = function () { generateurAccroches(function (h) { v.querySelector('#cAccroche').value = h; verif(); }, v.querySelector('#cCible').value); };
    v.querySelector('#cSauver').onclick = async function () {
      var d = lire();
      var statsChangent = JSON.stringify(d.stats) !== JSON.stringify(c.stats || {});
      if (statsChangent) d.stats_maj = new Date().toISOString();
      try {
        var r;
        if (nouveau) r = await rest('POST', 'social_contenus', d, 'return=representation');
        else r = await rest('PATCH', 'social_contenus?id=eq.' + c.id, d, 'return=representation');
        var ligne = r && r[0];
        if (statsChangent && ligne && Object.keys(d.stats).length) {
          var st = { contenu_id: ligne.id, source: 'saisie' }; METRIQUES.forEach(function (m) { if (d.stats[m[0]] != null) st[m[0]] = d.stats[m[0]]; });
          await rest('POST', 'social_contenus_stats', st);
          await api('scores').catch(function () {});
        }
        toast('Enregistré'); v.remove(); afficher();
      } catch (e) { toast(e.message); }
    };
    if (!nouveau) {
      v.querySelector('#cSuppr').onclick = async function () { if (!confirm('Supprimer ce contenu du studio ? (la publication Instagram n\'est pas touchée)')) return; try { await rest('DELETE', 'social_contenus?id=eq.' + c.id); v.remove(); afficher(); } catch (e) { toast(e.message); } };
      v.querySelector('#cRemix').onclick = async function () {
        var d = lire();
        var copie = { titre: d.titre + ' (remix)', format: 'reel_essai', essai: true, statut: 'idee', parent_id: c.id, pilier: d.pilier, cible: d.cible,
          plateformes: ['instagram'], accroche: null, type_accroche: null, script: Object.assign({}, d.script, { texte_ecran: false, charte: false }),
          legende: d.legende, hashtags: d.hashtags, fichier: d.fichier, notes: 'Remix de ' + (c.code || ('n°' + c.id)) + ' : garder le corps, changer l\'accroche, la couverture et 2-3 éléments visuels (cadrage, couleurs, ordre des plans).' };
        try { var r = await rest('POST', 'social_contenus', copie, 'return=representation'); toast('Remix créé : choisissez une nouvelle accroche'); v.remove(); await chargerContenus(); editerContenu(r[0]); } catch (e) { toast(e.message); }
      };
      var enfants = (R.cache.contenus || []).filter(function (k) { return k.parent_id === c.id; });
      if (enfants.length) v.querySelector('#cEnfants').innerHTML = '<div class="rs-carte" style="margin-top:14px"><h3>Versions remixées (' + enfants.length + ')</h3>' + enfants.map(function (k) { return '<div class="rs-ligne-q"><span>' + esc(k.titre) + ' ' + tag(k.statut) + '</span><b>' + (k.stats && k.stats.vues != null ? nb(k.stats.vues) + ' vues' : '') + '</b></div>'; }).join('') + '</div>';
    }
  }

  // ───────────────────────────── Performances ─────────────────────────────
  async function vuePerformances(z) {
    var cs = await chargerContenus();
    var publies = cs.filter(function (c) { return c.stats && Object.keys(c.stats).length; });
    var tri = R.tri.performances;
    function val(c, k) { if (k === 'score') return c.score || 0; if (k === 'date') return c.publie_le ? new Date(c.publie_le).getTime() : 0; return Number((c.stats || {})[k]) || 0; }
    function rendre() {
      var gag = z.querySelector('#pGagnants').checked;
      var liste = publies.filter(function (c) { return !gag || c.gagnant; }).sort(function (a, b) { return tri[1] * (val(a, tri[0]) - val(b, tri[0])); });
      var tot = { vues: 0, likes: 0, partages: 0, enregistrements: 0, commentaires: 0 };
      liste.forEach(function (c) { Object.keys(tot).forEach(function (k) { tot[k] += Number((c.stats || {})[k]) || 0; }); });
      var parType = {};
      liste.forEach(function (c) { var t = c.type_accroche || 'non classé'; parType[t] = parType[t] || { n: 0, vues: 0 }; parType[t].n++; parType[t].vues += Number((c.stats || {}).vues) || 0; });
      z.querySelector('#pResume').innerHTML = '<div class="rs-grille">' + ['vues', 'likes', 'partages', 'enregistrements', 'commentaires'].map(function (k) {
        return '<div class="rs-carte rs-kpi"><div class="rs-kpi-l">' + esc((METRIQUES.find(function (m) { return m[0] === k; }) || [0, k])[1]) + '</div><div class="rs-kpi-v">' + nb(tot[k]) + '</div><div class="rs-kpi-s">moyenne ' + nb(liste.length ? Math.round(tot[k] / liste.length) : 0) + ' par contenu</div></div>';
      }).join('') + '</div>' +
      '<div class="rs-carte" style="margin-bottom:16px"><h3>Quelles accroches marchent ? (vues moyennes par type)</h3>' +
      Object.keys(parType).sort(function (a, b) { return parType[b].vues / parType[b].n - parType[a].vues / parType[a].n; }).map(function (t) {
        var m = Math.round(parType[t].vues / parType[t].n); var max = Math.max.apply(null, Object.keys(parType).map(function (x) { return parType[x].vues / parType[x].n; })) || 1;
        return '<div class="rs-ligne-q"><div><b>' + esc(t) + '</b> <span class="rs-note">' + parType[t].n + ' contenus</span><div class="rs-barre"><i style="width:' + Math.round(100 * m / max) + '%"></i></div></div><div style="text-align:right">' + nb(m) + '</div></div>';
      }).join('') + '</div>';
      var cols = [['score', 'Score'], ['date', 'Publié'], ['vues', 'Vues'], ['portee', 'Portée'], ['likes', 'J\'aime'], ['commentaires', 'Com.'], ['partages', 'Partages'], ['enregistrements', 'Enreg.']];
      z.querySelector('#pTable').innerHTML = '<div class="rs-carte"><div class="rs-defile"><table class="rs-table"><tr><th>Contenu</th>' +
        cols.map(function (c) { return '<th data-tri="' + c[0] + '">' + esc(c[1]) + (tri[0] === c[0] ? (tri[1] < 0 ? ' ↓' : ' ↑') : '') + '</th>'; }).join('') + '<th></th></tr>' +
        liste.slice(0, 300).map(function (c) {
          var s = c.stats || {};
          return '<tr class="rs-cliquable" data-id="' + c.id + '"><td><b>' + esc(c.titre).slice(0, 80) + '</b><div class="rs-note">' + (c.code ? esc(c.code) + ' · ' : '') + esc(c.type_accroche || '') + (c.gagnant ? ' ' + tag('★', 'ok') : '') + '</div></td>' +
            '<td>' + (c.score != null ? Math.round(c.score) : '—') + '</td><td>' + dt(c.publie_le, false) + '</td>' +
            ['vues', 'portee', 'likes', 'commentaires', 'partages', 'enregistrements'].map(function (k) { return '<td>' + (s[k] != null ? nb(s[k]) : '—') + '</td>'; }).join('') +
            '<td><button class="rs-btn petit" data-gagnant="' + c.id + '">' + (c.gagnant ? 'Retirer ★' : '★ Fonctionne') + '</button></td></tr>';
        }).join('') + '</table></div>' + (liste.length ? '' : '<div class="rs-vide">Aucune statistique : importez l\'export Meta Business Suite ou connectez Meta dans « Connexions ».</div>') + '</div>';
      z.querySelectorAll('[data-tri]').forEach(function (th) { th.onclick = function () { var k = th.dataset.tri; R.tri.performances = tri = [k, tri[0] === k ? -tri[1] : -1]; rendre(); }; });
      z.querySelectorAll('tr[data-id]').forEach(function (tr) { tr.onclick = function (e) { if (e.target.closest('button')) return; editerContenu(cs.find(function (c) { return String(c.id) === tr.dataset.id; })); }; });
      z.querySelectorAll('[data-gagnant]').forEach(function (b) {
        b.onclick = async function () { var c = cs.find(function (k) { return String(k.id) === b.dataset.gagnant; }); try { await rest('PATCH', 'social_contenus?id=eq.' + c.id, { gagnant: !c.gagnant }); c.gagnant = !c.gagnant; rendre(); } catch (e) { toast(e.message); } };
      });
    }
    z.innerHTML = '<div class="rs-outils"><label style="display:flex;gap:6px;align-items:center;font-size:13px;color:var(--a-ink-2)"><input type="checkbox" id="pGagnants"> Seulement les « réels qui fonctionnent »</label>' +
      '<button class="rs-btn" id="pScores">Recalculer les scores</button><button class="rs-btn" id="pImport">Importer un export Meta (CSV)</button><input type="file" id="pFichier" accept=".csv" hidden></div>' +
      '<div id="pResume"></div><div id="pTable"></div>';
    z.querySelector('#pGagnants').onchange = rendre;
    z.querySelector('#pScores').onclick = async function () { try { var r = await api('scores'); toast(r.notes + ' contenus notés'); afficher(); } catch (e) { toast(e.message); } };
    z.querySelector('#pImport').onclick = function () { z.querySelector('#pFichier').click(); };
    z.querySelector('#pFichier').onchange = function (e) { var f = e.target.files[0]; if (f) importerCsv(f); };
    rendre();
  }

  // Import de l'export « Insights → Contenu → Exporter » de Meta Business Suite
  function lireCsv(texte) {
    var lignes = [], ligne = [], champ = '', guil = false, sep = null;
    texte = texte.replace(/^﻿/, '');
    var premiere = texte.split('\n')[0];
    sep = (premiere.split(';').length > premiere.split(',').length) ? ';' : ',';
    for (var i = 0; i < texte.length; i++) {
      var ch = texte[i];
      if (guil) { if (ch === '"') { if (texte[i + 1] === '"') { champ += '"'; i++; } else guil = false; } else champ += ch; }
      else if (ch === '"') guil = true;
      else if (ch === sep) { ligne.push(champ); champ = ''; }
      else if (ch === '\n') { ligne.push(champ.replace(/\r$/, '')); lignes.push(ligne); ligne = []; champ = ''; }
      else champ += ch;
    }
    if (champ || ligne.length) { ligne.push(champ); lignes.push(ligne); }
    return lignes.filter(function (l) { return l.some(function (x) { return x.trim(); }); });
  }
  async function importerCsv(fichier) {
    var lignes = lireCsv(await fichier.text());
    if (lignes.length < 2) { toast('Fichier vide'); return; }
    var tete = lignes[0].map(function (h) { return h.trim().toLowerCase(); });
    function col(noms) { for (var i = 0; i < noms.length; i++) { var k = tete.indexOf(noms[i]); if (k >= 0) return k; } return -1; }
    var C = {
      id: col(['post id', 'id de la publication', 'identifiant de la publication']),
      desc: col(['description']), date: col(['publish time', 'heure de publication', 'date de publication']),
      lien: col(['permalink', 'lien permanent']), type: col(['post type', 'type de publication']), duree: col(['duration (sec)', 'durée (s)', 'durée (sec)']),
      compte: col(['account username', 'nom d\'utilisateur du compte']),
      vues: col(['views', 'vues', 'impressions']), portee: col(['reach', 'couverture', 'portée']), likes: col(['likes', 'j\'aime', 'mentions j\'aime']),
      partages: col(['shares', 'partages']), abonnes: col(['follows', 'abonnements', 'nouveaux abonnés']), commentaires: col(['comments', 'commentaires']), enregistrements: col(['saves', 'enregistrements'])
    };
    if (C.id < 0) { toast('Colonne « Post ID » introuvable : est-ce bien l\'export de Meta Business Suite ?'); return; }
    var n = 0, err = 0, total = lignes.length - 1;
    toast('Import de ' + total + ' lignes…');
    for (var i = 1; i < lignes.length; i++) {
      var l = lignes[i]; var id = (l[C.id] || '').trim(); if (!id) continue;
      var num = function (k) { if (C[k] < 0) return null; var v = String(l[C[k]] || '').replace(/[\s ]/g, '').replace(',', '.'); return v === '' ? null : Number(v); };
      var desc = C.desc >= 0 ? l[C.desc] : '';
      var type = C.type >= 0 ? String(l[C.type]).toLowerCase() : '';
      var stats = {}; ['vues', 'portee', 'likes', 'partages', 'abonnes', 'commentaires', 'enregistrements'].forEach(function (k) { var x = num(k); if (x != null && isFinite(x)) stats[k] = x; });
      var date = C.date >= 0 ? new Date(l[C.date]) : null;
      var ligne = { ig_media_id: id, titre: (String(desc || '').split('\n')[0] || 'Publication').slice(0, 120), legende: desc || null,
        format: /reel/.test(type) ? 'reel' : (/carrousel|carousel/.test(type) ? 'carrousel' : (/story/.test(type) ? 'story' : 'post')),
        statut: 'publie', publie_le: date && !isNaN(date) ? date.toISOString() : null, lien: C.lien >= 0 ? (l[C.lien] || null) : null,
        duree_s: num('duree'), stats: stats, stats_maj: new Date().toISOString(), source: 'export Meta' };
      try {
        var ex = await rest('GET', 'social_contenus?select=id,statut,titre&ig_media_id=eq.' + encodeURIComponent(id));
        var cid;
        if (ex && ex[0]) { await rest('PATCH', 'social_contenus?id=eq.' + ex[0].id, { stats: stats, stats_maj: ligne.stats_maj, lien: ligne.lien, publie_le: ligne.publie_le, duree_s: ligne.duree_s }); cid = ex[0].id; }
        else { var r = await rest('POST', 'social_contenus', ligne, 'return=representation'); cid = r[0].id; }
        var st = { contenu_id: cid, source: 'export Meta' }; Object.keys(stats).forEach(function (k) { st[k] = stats[k]; });
        await rest('POST', 'social_contenus_stats', st);
        n++;
      } catch (e) { err++; }
    }
    await api('scores').catch(function () {});
    toast(n + ' contenus importés' + (err ? ', ' + err + ' erreurs' : ''));
    afficher();
  }

  // ───────────────────────────── Projets long format ─────────────────────────────
  async function vueProjets(z) {
    var res = await Promise.all([rest('GET', 'social_projets?select=*&order=maj.desc'), chargerContenus()]);
    var ps = res[0] || [], cs = res[1] || [];
    z.innerHTML = '<div class="rs-info"><b>Mode projet long format</b> : une vidéo longue (YouTube, réel long, tournage en boutique) est préparée comme un projet, avec sa grande promesse, son plan en chapitres, puis <b>découpée en extraits</b>. Chaque chapitre devient un réel dans le studio, relié au projet.</div>' +
      '<div class="rs-outils"><button class="rs-btn or" id="pjNouveau">+ Nouveau projet</button></div>' +
      '<div class="rs-grille" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">' +
      (ps.map(function (p) {
        var ex = cs.filter(function (c) { return c.projet_id === p.id; });
        var vues = ex.reduce(function (a, c) { return a + (Number((c.stats || {}).vues) || 0); }, 0);
        return '<div class="rs-carte rs-cliquable" data-p="' + p.id + '" style="cursor:pointer"><h3><span>' + esc(p.titre) + '</span>' + tag(p.statut) + '</h3>' +
          '<div class="rs-note">' + esc(p.promesse || p.objectif || '') + '</div><div class="rs-meta" style="margin-top:8px;display:flex;gap:4px;flex-wrap:wrap">' + tag((p.plan || []).length + ' chapitres') + tag(ex.length + ' extraits') + (vues ? tag(nb(vues) + ' vues') : '') + '</div></div>';
      }).join('') || '<div class="rs-vide">Aucun projet. Créez-en un pour votre prochaine vidéo longue.</div>') + '</div>';
    z.querySelector('#pjNouveau').onclick = function () { editerProjet(null, cs); };
    z.querySelectorAll('[data-p]').forEach(function (d) { d.onclick = function () { editerProjet(ps.find(function (p) { return String(p.id) === d.dataset.p; }), cs); }; });
  }
  function editerProjet(p, cs) {
    var nouveau = !p; p = p || { titre: '', type: 'long_format', statut: 'idee', plan: [] };
    var plan = (p.plan || []).slice();
    var v = panneau('<div class="rs-panneau-tete"><div><h2>' + (nouveau ? 'Nouveau projet long format' : esc(p.titre)) + '</h2></div><div class="rs-outils"><button class="rs-btn or" id="pjSauver">Enregistrer</button>' + (nouveau ? '' : '<button class="rs-btn" id="pjDecouper">Découper en extraits</button>') + '<button class="rs-btn" data-fermer>Fermer</button></div></div>' +
      '<div class="rs-form2"><div><label class="rs-champ">Titre</label><input id="pjTitre" value="' + esc(p.titre) + '"></div>' +
      '<div><label class="rs-champ">Type</label><select id="pjType">' + opts([['long_format', 'Vidéo longue'], ['serie', 'Série'], ['campagne', 'Campagne'], ['remix', 'Remix de gagnants']], p.type) + '</select></div>' +
      '<div><label class="rs-champ">Étape</label><select id="pjStatut">' + opts([['idee', 'Idée'], ['ecriture', 'Écriture'], ['tournage', 'Tournage'], ['montage', 'Montage'], ['decoupe', 'Découpe en extraits'], ['publie', 'Publié'], ['archive', 'Archivé']], p.statut) + '</select></div>' +
      '<div><label class="rs-champ">Public visé</label><input id="pjCible" value="' + esc(p.cible || '') + '"></div></div>' +
      '<label class="rs-champ">Grande promesse (le résultat rêvé, Hormozi)</label><input id="pjPromesse" style="width:100%" value="' + esc(p.promesse || '') + '" placeholder="Poster un produit qui donne faim, en 5 minutes">' +
      '<label class="rs-champ">Objectif</label><input id="pjObjectif" style="width:100%" value="' + esc(p.objectif || '') + '" placeholder="Abonnés, démos, notoriété…">' +
      '<div class="rs-form2"><div><label class="rs-champ">Vidéo source (chemin, Drive, YouTube)</label><input id="pjFichier" value="' + esc(p.fichier || '') + '"></div><div><label class="rs-champ">Lien publié</label><input id="pjLien" value="' + esc(p.lien || '') + '"></div></div>' +
      '<div class="rs-carte" style="margin-top:14px"><h3>Plan en chapitres <button class="rs-btn petit" id="pjAjout">+ Chapitre</button></h3><div id="pjPlan"></div><p class="rs-note">Chaque chapitre = une idée = un extrait possible. Donnez à chacun une accroche qui tient seule.</p></div>' +
      '<label class="rs-champ">Notes</label><textarea id="pjNotes">' + esc(p.notes || '') + '</textarea><div id="pjExtraits"></div>');
    function dessinerPlan() {
      v.querySelector('#pjPlan').innerHTML = plan.map(function (c, i) {
        return '<div style="display:grid;grid-template-columns:1fr 1fr 80px 80px 30px;gap:6px;margin-bottom:6px"><input data-i="' + i + '" data-k="titre" placeholder="Chapitre" value="' + esc(c.titre || '') + '"><input data-i="' + i + '" data-k="accroche" placeholder="Accroche de l\'extrait" value="' + esc(c.accroche || '') + '"><input data-i="' + i + '" data-k="debut" placeholder="début" value="' + esc(c.debut || '') + '"><input data-i="' + i + '" data-k="fin" placeholder="fin" value="' + esc(c.fin || '') + '"><button class="rs-btn petit ko" data-suppr="' + i + '">×</button></div>';
      }).join('') || '<div class="rs-note">Aucun chapitre.</div>';
      v.querySelectorAll('#pjPlan input').forEach(function (i) { i.oninput = function () { plan[i.dataset.i][i.dataset.k] = i.value; }; });
      v.querySelectorAll('[data-suppr]').forEach(function (b) { b.onclick = function () { plan.splice(Number(b.dataset.suppr), 1); dessinerPlan(); }; });
    }
    dessinerPlan();
    v.querySelector('#pjAjout').onclick = function () { plan.push({ titre: '', accroche: '' }); dessinerPlan(); };
    function lire() {
      return { titre: v.querySelector('#pjTitre').value.trim() || 'Projet sans titre', type: v.querySelector('#pjType').value, statut: v.querySelector('#pjStatut').value,
        cible: v.querySelector('#pjCible').value || null, promesse: v.querySelector('#pjPromesse').value || null, objectif: v.querySelector('#pjObjectif').value || null,
        fichier: v.querySelector('#pjFichier').value || null, lien: v.querySelector('#pjLien').value || null, plan: plan, notes: v.querySelector('#pjNotes').value || null };
    }
    v.querySelector('#pjSauver').onclick = async function () {
      try { if (nouveau) await rest('POST', 'social_projets', lire()); else await rest('PATCH', 'social_projets?id=eq.' + p.id, lire()); toast('Projet enregistré'); v.remove(); afficher(); } catch (e) { toast(e.message); }
    };
    if (!nouveau) {
      var ex = cs.filter(function (c) { return c.projet_id === p.id; });
      v.querySelector('#pjExtraits').innerHTML = '<div class="rs-carte" style="margin-top:14px"><h3>Extraits reliés (' + ex.length + ')</h3>' + (ex.map(function (c) { return '<div class="rs-ligne-q"><span>' + esc(c.titre) + ' ' + tag(c.statut) + '</span><b>' + (c.stats && c.stats.vues != null ? nb(c.stats.vues) + ' vues' : '') + '</b></div>'; }).join('') || '<div class="rs-note">Aucun extrait pour l\'instant.</div>') + '</div>';
      v.querySelector('#pjDecouper').onclick = async function () {
        var d = lire(); var deja = ex.map(function (c) { return c.titre; });
        var nouveaux = d.plan.filter(function (c) { return (c.titre || c.accroche) && deja.indexOf(c.titre || c.accroche) < 0; });
        if (!nouveaux.length) { toast('Aucun nouveau chapitre à découper'); return; }
        try {
          await rest('PATCH', 'social_projets?id=eq.' + p.id, Object.assign(d, { statut: 'decoupe' }));
          await rest('POST', 'social_contenus', nouveaux.map(function (c) {
            return { titre: c.titre || c.accroche, accroche: c.accroche || null, format: 'extrait', statut: 'montage', projet_id: p.id, cible: d.cible, essai: true,
              fichier: d.fichier, notes: 'Extrait de « ' + d.titre + ' »' + (c.debut ? ' de ' + c.debut : '') + (c.fin ? ' à ' + c.fin : ''), script: { valeur: c.titre || '' } };
          }));
          toast(nouveaux.length + ' extraits créés dans le studio (étape Montage)'); v.remove(); afficher();
        } catch (e) { toast(e.message); }
      };
    }
  }

  // ───────────────────────────── Accroches & méthode ─────────────────────────────
  async function chargerBiblio() { R.cache.biblio = await rest('GET', 'social_bibliotheque?select=*&order=type,categorie,id'); return R.cache.biblio; }
  function remplir(modele, v) {
    var map = { 'métier': v.metier, 'situation': v.douleur, 'douleur': v.douleur, 'promesse': v.resultat, 'résultat': v.resultat, 'produit': v.produit, 'chiffre': v.chiffre, 'délai': v.delai, 'prénom': v.prenom, 'événement récent': v.evenement, 'habitude': v.habitude, 'affirmation contre-intuitive': v.choc, 'constat surprenant': v.douleur, 'chose': 'site', 'prix': '2 000 €', 'problème': v.douleur, 'sujet': v.produit };
    return modele.replace(/\[([^\]]+)\]/g, function (m, k) { var x = map[k.toLowerCase()]; if (!x) return m; return /^[A-ZÉ]/.test(k) ? x.charAt(0).toUpperCase() + x.slice(1) : x; });
  }
  async function generateurAccroches(choisir, metier) {
    var b = R.cache.biblio || await chargerBiblio();
    var modeles = b.filter(function (x) { return x.type === 'accroche'; });
    var v = panneau('<div class="rs-panneau-tete"><div><h2>Générateur d\'accroches</h2><div class="rs-note">À partir des modèles de la bibliothèque (méthode Hormozi + nos réels qui ont marché).</div></div><button class="rs-btn" data-fermer>Fermer</button></div>' +
      '<div class="rs-form2">' + [['metier', 'Métier', metier || 'boucher'], ['produit', 'Produit', 'viande'], ['douleur', 'Douleur / situation', 'fermes à 19 h'], ['resultat', 'Résultat promis', 'récupérer les commandes du soir'],
        ['chiffre', 'Chiffre', '12 commandes'], ['delai', 'Délai', 'une semaine'], ['prenom', 'Prénom + métier', 'Saïd, boucher corse'], ['evenement', 'Événement récent', 'inscrit il y a 3 jours'],
        ['habitude', 'Habitude à arrêter', 'poster tes produits sans prix'], ['choc', 'Affirmation choc', 'Ne fais surtout pas de site internet']].map(function (f) {
        return '<div><label class="rs-champ">' + esc(f[1]) + '</label><input data-g="' + f[0] + '" value="' + esc(f[2]) + '"></div>';
      }).join('') + '</div><div id="gRes" style="margin-top:12px"></div>');
    function gen() {
      var val = {}; v.querySelectorAll('[data-g]').forEach(function (i) { val[i.dataset.g] = i.value.trim(); });
      v.querySelector('#gRes').innerHTML = modeles.map(function (m) {
        var h = remplir(m.texte, val);
        return '<div class="rs-hook"><span>' + tag(m.categorie || '') + ' ' + esc(h) + '</span><button class="rs-btn petit" data-h="' + esc(h) + '">' + (choisir ? 'Choisir' : 'Copier') + '</button></div>';
      }).join('');
      v.querySelectorAll('[data-h]').forEach(function (bt) {
        bt.onclick = function () { if (choisir) { choisir(bt.dataset.h); v.remove(); } else { try { navigator.clipboard.writeText(bt.dataset.h); toast('Copié'); } catch (e) {} } };
      });
    }
    v.querySelectorAll('[data-g]').forEach(function (i) { i.oninput = gen; });
    gen();
  }
  async function vueMethode(z) {
    var b = await chargerBiblio();
    var groupes = { regle: 'Règles', structure: 'Structures de réels', accroche: 'Modèles d\'accroches', appel: 'Appels à l\'action', idee: 'Idées' };
    z.innerHTML = '<div class="rs-outils"><button class="rs-btn or" id="mGen">Générer des accroches</button><button class="rs-btn" id="mAjout">+ Ajouter à la bibliothèque</button></div>' +
      Object.keys(groupes).map(function (t) {
        var items = b.filter(function (x) { return x.type === t; });
        if (!items.length && t === 'idee') return '';
        return '<div class="rs-carte" style="margin-bottom:12px"><h3>' + esc(groupes[t]) + ' (' + items.length + ')</h3>' + items.map(function (x) {
          return '<div class="rs-hook"><div><div>' + (x.categorie ? tag(x.categorie, t === 'regle' ? 'or' : '') + ' ' : '') + esc(x.texte) + '</div>' +
            (x.exemple ? '<div class="rs-note">Exemple : ' + esc(x.exemple) + '</div>' : '') + (x.notes ? '<div class="rs-note">' + esc(x.notes) + '</div>' : '') + '</div>' +
            '<button class="rs-btn petit ko" data-suppr="' + x.id + '" title="Supprimer">×</button></div>';
        }).join('') + '</div>';
      }).join('');
    z.querySelector('#mGen').onclick = function () { generateurAccroches(null); };
    z.querySelector('#mAjout').onclick = function () {
      var v = panneau('<div class="rs-panneau-tete"><h2>Ajouter à la bibliothèque</h2><div class="rs-outils"><button class="rs-btn or" id="bSauver">Enregistrer</button><button class="rs-btn" data-fermer>Fermer</button></div></div>' +
        '<label class="rs-champ">Type</label><select id="bType">' + opts(Object.keys(groupes).map(function (k) { return [k, groupes[k]]; }), 'accroche') + '</select>' +
        '<label class="rs-champ">Catégorie</label><input id="bCat" style="width:100%" placeholder="Étiquette, Méthode Hormozi, Tournage…">' +
        '<label class="rs-champ">Texte (utilisez [Métier], [douleur], [promesse], [Chiffre], [délai], [Prénom]… dans les modèles)</label><textarea id="bTexte"></textarea>' +
        '<label class="rs-champ">Exemple</label><input id="bEx" style="width:100%"><label class="rs-champ">Notes</label><textarea id="bNotes"></textarea>');
      v.querySelector('#bSauver').onclick = async function () {
        var t = v.querySelector('#bTexte').value.trim(); if (!t) return;
        try { await rest('POST', 'social_bibliotheque', { type: v.querySelector('#bType').value, categorie: v.querySelector('#bCat').value || null, texte: t, exemple: v.querySelector('#bEx').value || null, notes: v.querySelector('#bNotes').value || null }); v.remove(); afficher(); } catch (e) { toast(e.message); }
      };
    };
    z.querySelectorAll('[data-suppr]').forEach(function (bt) { bt.onclick = async function () { if (!confirm('Supprimer cet élément ?')) return; try { await rest('DELETE', 'social_bibliotheque?id=eq.' + bt.dataset.suppr); afficher(); } catch (e) { toast(e.message); } }; });
  }

  // ───────────────────────────── Veille & tendances ─────────────────────────────
  async function vueVeille(z) {
    var res = await Promise.all([rest('GET', 'social_veille?select=*&order=type,cle'), rest('GET', 'social_tendances?select=*&order=maj.desc')]);
    var ve = res[0] || [], te = res[1] || [];
    z.innerHTML = '<div class="rs-deux"><div class="rs-carte"><h3>Comptes surveillés <button class="rs-btn petit" id="vMaj">Relever maintenant (Meta)</button></h3>' +
      '<div class="rs-outils"><input id="vCle" placeholder="pseudo Instagram"><select id="vType">' + opts([['inspiration', 'Inspiration'], ['concurrent', 'Concurrent'], ['niche', 'Niche'], ['createur', 'Créateur'], ['client', 'Client']], 'inspiration') + '</select><button class="rs-btn" id="vAjout">Ajouter</button></div>' +
      (ve.map(function (x) {
        var pubs = (x.publications || []).slice().sort(function (a, b) { return ((b.likes || 0) + 3 * (b.coms || 0)) - ((a.likes || 0) + 3 * (a.coms || 0)); }).slice(0, 3);
        return '<div class="rs-ev" style="padding:9px 0;border-bottom:1px solid var(--a-line)"><div style="display:flex;justify-content:space-between;gap:8px"><b><a href="https://www.instagram.com/' + encodeURIComponent(String(x.cle).replace(/^@/, '')) + '/" target="_blank" rel="noopener">@' + esc(String(x.cle).replace(/^@/, '')) + '</a></b><span>' + tag(x.type) + ' ' + ((x.profil || {}).abonnes != null ? tag(nb(x.profil.abonnes) + ' abonnés', 'bleu') : '') + ' <button class="rs-btn petit ko" data-vsuppr="' + x.id + '">×</button></span></div>' +
          (pubs.length ? pubs.map(function (p) { return '<div class="rs-note">♥ ' + nb(p.likes) + ' · 💬 ' + nb(p.coms) + ' — <a href="' + lienSur(p.lien) + '" target="_blank" rel="noopener">' + esc(String(p.leg || 'voir').slice(0, 90)) + '</a></div>'; }).join('') : '<div class="rs-note">' + (x.maj ? 'Aucune publication lue.' : 'Pas encore relevé.') + '</div>') + '</div>';
      }).join('') || '<div class="rs-vide">Ajoutez les comptes qui vous inspirent, vos concurrents (sites de click & collect, agences) et les commerçants modèles.</div>') +
      '<p class="rs-note">Relevé automatique chaque matin dès que Meta est connecté (abonnés, dernières publications avec J\'aime et commentaires).</p></div>' +
      '<div class="rs-carte"><h3>Tendances du moment par mot-dièse</h3><div class="rs-outils"><input id="tTags" value="boucherie, primeur, fromagerie, commercedeproximite" style="flex:1;min-width:200px"><button class="rs-btn" id="tCher">Chercher (Meta)</button></div><div id="tRes" class="rs-note">Les publications les plus fortes du moment pour chaque mot-dièse (Instagram limite à 30 mots-dièse différents par semaine).</div></div></div>' +
      '<div class="rs-carte"><h3>Tableau des tendances à tester <button class="rs-btn petit or" id="tAjout">+ Tendance</button></h3><div class="rs-kanban">' +
      [['a_tester', 'À tester'], ['en_test', 'En test'], ['adopte', 'Adoptée'], ['abandonne', 'Abandonnée']].map(function (s) {
        var items = te.filter(function (x) { return x.statut === s[0]; });
        return '<div class="rs-col-k"><h4><span>' + s[1] + '</span><span>' + items.length + '</span></h4>' + items.map(function (x) {
          return '<div class="rs-carte-c" data-t="' + x.id + '"><b>' + esc(x.titre) + '</b><div class="rs-meta">' + tag(x.type) + (x.lien ? ' <a href="' + lienSur(x.lien) + '" target="_blank" rel="noopener">exemple</a>' : '') + '</div>' + (x.description ? '<div class="rs-note">' + esc(x.description).slice(0, 160) + '</div>' : '') + '</div>';
        }).join('') + '</div>';
      }).join('') + '</div></div>';
    z.querySelector('#vAjout').onclick = async function () {
      var c = z.querySelector('#vCle').value.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/.*$/, '').toLowerCase();
      if (!/^[a-z0-9._]{2,30}$/.test(c)) { toast('Pseudo invalide'); return; }
      try { await rest('POST', 'social_veille', { plateforme: 'instagram', cle: c, type: z.querySelector('#vType').value }); afficher(); } catch (e) { toast(e.message); }
    };
    z.querySelectorAll('[data-vsuppr]').forEach(function (b) { b.onclick = async function () { try { await rest('DELETE', 'social_veille?id=eq.' + b.dataset.vsuppr); afficher(); } catch (e) { toast(e.message); } }; });
    z.querySelector('#vMaj').onclick = async function () { try { var r = await meta('veille'); toast((r.comptes || []).filter(function (x) { return x.ok; }).length + ' comptes relevés'); afficher(); } catch (e) { toast(e.message); } };
    z.querySelector('#tCher').onclick = async function () {
      var tags = z.querySelector('#tTags').value.split(/[,\s]+/).filter(Boolean);
      var box = z.querySelector('#tRes'); box.innerHTML = 'Recherche…';
      try {
        var r = await meta('hashtags', { tags: tags });
        box.innerHTML = (r.resultats || []).map(function (h) {
          if (!h.ok) return '<div><b>#' + esc(h.tag) + '</b> : ' + esc(h.erreur) + '</div>';
          var top = (h.medias || []).sort(function (a, b) { return ((b.likes || 0) + 3 * (b.coms || 0)) - ((a.likes || 0) + 3 * (a.coms || 0)); }).slice(0, 5);
          return '<div style="margin:8px 0"><b>#' + esc(h.tag) + '</b>' + top.map(function (m) { return '<div class="rs-hook"><span>♥ ' + nb(m.likes) + ' · 💬 ' + nb(m.coms) + ' — <a href="' + lienSur(m.lien) + '" target="_blank" rel="noopener">' + esc(String(m.leg || 'voir').slice(0, 110)) + '</a></span><button class="rs-btn petit" data-garder="' + esc(JSON.stringify({ titre: String(m.leg || '#' + h.tag).slice(0, 80), lien: m.lien, source: '#' + h.tag })) + '">Garder</button></div>'; }).join('') + '</div>';
        }).join('');
        box.querySelectorAll('[data-garder]').forEach(function (b) { b.onclick = async function () { var d = JSON.parse(b.dataset.garder); try { await rest('POST', 'social_tendances', { type: 'format', titre: d.titre, lien: d.lien, source: d.source }); b.textContent = 'Gardé'; b.disabled = true; } catch (e) { toast(e.message); } }; });
      } catch (e) { box.innerHTML = '<span class="rs-erreur">' + esc(e.message) + '</span>'; }
    };
    function editerTendance(x) {
      var nouveau = !x; x = x || { type: 'format', statut: 'a_tester', titre: '' };
      var v = panneau('<div class="rs-panneau-tete"><h2>' + (nouveau ? 'Nouvelle tendance' : esc(x.titre)) + '</h2><div class="rs-outils"><button class="rs-btn or" id="tSauver">Enregistrer</button>' + (nouveau ? '' : '<button class="rs-btn" id="tContenu">Créer un contenu</button><button class="rs-btn ko petit" id="tSuppr">Supprimer</button>') + '<button class="rs-btn" data-fermer>Fermer</button></div></div>' +
        '<label class="rs-champ">Titre</label><input id="tTitre" style="width:100%" value="' + esc(x.titre) + '">' +
        '<div class="rs-form2"><div><label class="rs-champ">Type</label><select id="tType">' + opts([['format', 'Format'], ['audio', 'Son'], ['accroche', 'Accroche'], ['hashtag', 'Mot-dièse'], ['sujet', 'Sujet'], ['montage', 'Montage']], x.type) + '</select></div>' +
        '<div><label class="rs-champ">Statut</label><select id="tStatut">' + opts([['a_tester', 'À tester'], ['en_test', 'En test'], ['adopte', 'Adoptée'], ['abandonne', 'Abandonnée']], x.statut) + '</select></div></div>' +
        '<label class="rs-champ">Lien d\'exemple</label><input id="tLien" style="width:100%" value="' + esc(x.lien || '') + '">' +
        '<label class="rs-champ">Comment l\'adapter à Marchéo</label><textarea id="tDesc">' + esc(x.description || '') + '</textarea>');
      v.querySelector('#tSauver').onclick = async function () {
        var d = { titre: v.querySelector('#tTitre').value.trim() || 'Tendance', type: v.querySelector('#tType').value, statut: v.querySelector('#tStatut').value, lien: v.querySelector('#tLien').value || null, description: v.querySelector('#tDesc').value || null };
        try { if (nouveau) await rest('POST', 'social_tendances', d); else await rest('PATCH', 'social_tendances?id=eq.' + x.id, d); v.remove(); afficher(); } catch (e) { toast(e.message); }
      };
      if (!nouveau) {
        v.querySelector('#tSuppr').onclick = async function () { try { await rest('DELETE', 'social_tendances?id=eq.' + x.id); v.remove(); afficher(); } catch (e) { toast(e.message); } };
        v.querySelector('#tContenu').onclick = async function () {
          try { var r = await rest('POST', 'social_contenus', { titre: x.titre, format: 'reel_essai', essai: true, statut: 'idee', notes: 'Tendance : ' + (x.description || '') + (x.lien ? ' — ' + x.lien : ''), pilier: 'Tendance / humour' }, 'return=representation');
            await rest('PATCH', 'social_tendances?id=eq.' + x.id, { statut: 'en_test', contenu_id: r[0].id }); v.remove(); toast('Contenu créé dans le studio'); afficher(); } catch (e) { toast(e.message); }
        };
      }
    }
    z.querySelector('#tAjout').onclick = function () { editerTendance(null); };
    z.querySelectorAll('[data-t]').forEach(function (d) { d.onclick = function () { editerTendance(te.find(function (x) { return String(x.id) === d.dataset.t; })); }; });
  }

  // ───────────────────────────── Commerçants (comptes) ─────────────────────────────
  async function vueComptes(z) {
    z.innerHTML = '<div class="rs-outils"><input id="kQ" placeholder="Rechercher un commerçant, un métier, une ville…" style="min-width:240px;flex:1">' +
      '<select id="kPlat"><option value="">Instagram et Facebook</option><option value="instagram">Instagram</option><option value="facebook">Facebook</option></select>' +
      '<select id="kStatut"><option value="">Tous les statuts</option>' + opts([['suivi', 'Suivi'], ['deja_suivi', 'Déjà suivi'], ['a_suivre', 'À suivre'], ['ecarte', 'Écarté']], '') + '</select>' +
      '<button class="rs-btn" id="kAjout">+ Commerçant à viser</button></div><div id="kListe"><div class="rs-vide">Chargement…</div></div>';
    var minuteur;
    async function charger() {
      var r = await api('comptes', { q: z.querySelector('#kQ').value, plateforme: z.querySelector('#kPlat').value, statut: z.querySelector('#kStatut').value, limite: 400 });
      var l = r.lignes || [];
      z.querySelector('#kListe').innerHTML = '<div class="rs-carte"><div class="rs-note" style="margin-bottom:8px">' + l.length + ' commerçants (les plus récemment touchés d\'abord)</div><div class="rs-defile"><table class="rs-table"><tr><th>Compte</th><th>Métier · ville</th><th>Statut</th><th>Nous suit</th><th>Stories (7 j)</th><th>Publi. (7 j)</th><th>Dernière action</th><th>Conversation</th><th>Priorité</th></tr>' +
        l.map(function (c) {
          var nom = c.plateforme === 'instagram' ? '@' + c.cle : (c.nom || c.cle);
          return '<tr class="rs-cliquable" data-id="' + c.id + '"><td><b>' + esc(nom) + '</b>' + (c.nom && c.plateforme === 'instagram' ? '<div class="rs-note">' + esc(c.nom) + '</div>' : '') + '<div>' + tag(c.plateforme === 'instagram' ? 'IG' : 'FB', c.plateforme === 'instagram' ? 'or' : 'bleu') + (c.fiche ? ' ' + tag('fiche') : '') + '</div></td>' +
            '<td>' + esc([c.metier, c.ville].filter(Boolean).join(' · ') || '—') + '</td><td>' + tag(c.statut, c.statut === 'suivi' || c.statut === 'deja_suivi' ? 'ok' : '') + '</td>' +
            '<td>' + (c.nous_suit ? tag('oui', 'ok') : '—') + '</td><td>' + nb(c.stories7 || 0) + '</td><td>' + nb(c.likes7 || 0) + '</td>' +
            '<td>' + (c.dernier ? esc(c.derniere_action || '') + '<div class="rs-note">' + depuis(c.dernier) + '</div>' : '—') + '</td><td>' + (c.fil ? tag(c.fil, c.a_lire ? 'or' : '') : '—') + '</td><td>' + esc(c.priorite != null ? c.priorite : '—') + '</td></tr>';
        }).join('') + '</table></div>' + (l.length ? '' : '<div class="rs-vide">Aucun commerçant trouvé.</div>') + '</div>';
      z.querySelectorAll('tr[data-id]').forEach(function (tr) { tr.onclick = function () { ficheCompte(Number(tr.dataset.id)); }; });
    }
    ['kQ', 'kPlat', 'kStatut'].forEach(function (id) { z.querySelector('#' + id).addEventListener(id === 'kQ' ? 'input' : 'change', function () { clearTimeout(minuteur); minuteur = setTimeout(function () { charger().catch(erreur); }, 300); }); });
    z.querySelector('#kAjout').onclick = function () {
      var v = panneau('<div class="rs-panneau-tete"><h2>Commerçant à viser</h2><div class="rs-outils"><button class="rs-btn or" id="aSauver">Ajouter</button><button class="rs-btn" data-fermer>Fermer</button></div></div>' +
        '<p class="rs-note">L\'outil s\'abonnera à ce compte en priorité, puis aimera ses stories et publications. Aucun message n\'est envoyé.</p>' +
        '<label class="rs-champ">Plateforme</label><select id="aPlat"><option value="instagram">Instagram</option><option value="facebook">Facebook</option></select>' +
        '<label class="rs-champ">Pseudo Instagram ou adresse de la Page Facebook</label><input id="aCle" style="width:100%">' +
        '<div class="rs-form2"><div><label class="rs-champ">Nom</label><input id="aNom"></div><div><label class="rs-champ">Métier</label><input id="aMetier"></div><div><label class="rs-champ">Ville</label><input id="aVille"></div><div><label class="rs-champ">Priorité (1 à 10)</label><input id="aPrio" type="number" value="8"></div></div>' +
        '<label class="rs-champ">Note (ce qu\'on sait, ce qu\'on aime chez lui)</label><textarea id="aNote"></textarea>');
      v.querySelector('#aSauver').onclick = async function () {
        var cle = v.querySelector('#aCle').value.trim(); if (!cle) return;
        try { await api('cible_ajouter', { plateforme: v.querySelector('#aPlat').value, cle: cle, nom: v.querySelector('#aNom').value || null, metier: v.querySelector('#aMetier').value || null, ville: v.querySelector('#aVille').value || null, priorite: Number(v.querySelector('#aPrio').value) || 8, note: v.querySelector('#aNote').value || null }); toast('Ajouté'); v.remove(); charger(); } catch (e) { toast(e.message); }
      };
    };
    await charger();
  }
  async function ficheCompte(id) {
    var f = await api('compte', { id: id });
    var c = f.cible || {}, x = f.contexte || {}, pr = x.profil || {}, kn = x.connaissances || {};
    var nom = c.plateforme === 'instagram' ? '@' + c.cle : (c.nom || c.cle);
    var lien = c.plateforme === 'instagram' ? 'https://www.instagram.com/' + encodeURIComponent(c.cle) + '/' : c.cle;
    var connaissances = Object.keys(kn).filter(function (k) { return kn[k] != null && kn[k] !== '' && !(Array.isArray(kn[k]) && !kn[k].length); }).map(function (k) {
      var val = kn[k]; var t = typeof val === 'object' ? (val.valeur != null ? val.valeur + (val.niveau ? ' (' + val.niveau + ')' : '') : JSON.stringify(val)) : val;
      return '<div class="rs-ligne-q" style="grid-template-columns:140px 1fr"><span>' + esc(k.replace(/_/g, ' ')) + '</span><b style="font-weight:500">' + esc(String(t)).slice(0, 400) + '</b></div>';
    }).join('');
    var v = panneau('<div class="rs-panneau-tete"><div><h2>' + esc(nom) + '</h2><div class="rs-note">' + esc([c.nom, c.metier, c.ville].filter(Boolean).join(' · ')) + ' · <a href="' + lienSur(lien) + '" target="_blank" rel="noopener">ouvrir le profil</a></div></div><button class="rs-btn" data-fermer>Fermer</button></div>' +
      '<div class="rs-carte" style="margin-bottom:12px"><h3>Suivi</h3><div class="rs-form2"><div><label class="rs-champ">Statut</label><select id="fStatut">' + opts([['a_suivre', 'À suivre'], ['suivi', 'Suivi'], ['deja_suivi', 'Déjà suivi'], ['ecarte', 'Écarté (ne plus toucher)']], c.statut) + '</select></div>' +
      '<div><label class="rs-champ">Priorité</label><input id="fPrio" type="number" value="' + esc(c.priorite != null ? c.priorite : '') + '"></div></div>' +
      '<label class="rs-champ">Note</label><textarea id="fNote">' + esc(c.note || '') + '</textarea><button class="rs-btn or" id="fSauver" style="margin-top:8px">Enregistrer</button></div>' +
      (pr['presentation (en-tête du profil tel qu\'affiché : nom, chiffres, catégorie, bio, lien)'] || pr.bio ? '<div class="rs-carte" style="margin-bottom:12px"><h3>Profil</h3><div class="rs-note" style="white-space:pre-wrap">' + esc(pr['presentation (en-tête du profil tel qu\'affiché : nom, chiffres, catégorie, bio, lien)'] || pr.bio) + '</div></div>' : '') +
      '<div class="rs-carte" style="margin-bottom:12px"><h3>Ce que l\'on sait du commerce</h3>' + (connaissances || '<div class="rs-note">Pas encore de fiche de connaissance.</div>') + '</div>' +
      ((x.publications || []).length ? '<div class="rs-carte" style="margin-bottom:12px"><h3>Dernières publications</h3>' + (x.publications || []).slice(0, 8).map(function (p) { return '<div class="rs-note" style="margin:4px 0">' + (p.code ? '<a href="https://www.instagram.com/p/' + encodeURIComponent(p.code) + '/" target="_blank" rel="noopener">' + esc(p.genre || 'voir') + '</a> · ' : '') + esc(String(p.alt || p.legende || '').slice(0, 200)) + '</div>'; }).join('') + '</div>' : '') +
      ((f.fils || []).length ? '<div class="rs-carte" style="margin-bottom:12px"><h3>Conversation</h3>' + f.fils.map(function (fl) { return '<div>' + tag(fl.statut || '') + ' <span class="rs-note">' + esc(fl.raison || '') + '</span></div>' + (Array.isArray(fl.messages) ? fl.messages.slice(-12).map(function (m) { return '<div class="rs-note" style="margin:4px 0"><b>' + esc(m.de || m.qui || '') + '</b> ' + esc(String(m.t || m.texte || '').slice(0, 300)) + '</div>'; }).join('') : ''); }).join('') + '</div>' : '') +
      '<div class="rs-carte"><h3>Historique (' + (f.journal || []).length + ')</h3><div class="rs-fil">' + (f.journal || []).map(function (j) {
        return '<div class="rs-ev">' + tag(j.action, j.action === 'like' ? '' : 'or') + ' ' + tag(j.statut, j.statut === 'fait' || j.statut === 'envoye' ? 'ok' : '') + ' <small>' + dt(j.le) + '</small>' + (j.texte ? '<div>' + esc(j.texte) + '</div>' : '') + (j.note ? '<div class="rs-note">' + esc(j.note) + '</div>' : '') + '</div>';
      }).join('') + '</div></div>');
    v.querySelector('#fSauver').onclick = async function () {
      try { await api('cible_maj', { id: id, statut: v.querySelector('#fStatut').value, priorite: v.querySelector('#fPrio').value === '' ? null : Number(v.querySelector('#fPrio').value), note: v.querySelector('#fNote').value }); toast('Enregistré'); } catch (e) { toast(e.message); }
    };
  }

  // ───────────────────────────── Groupes Facebook ─────────────────────────────
  async function vueGroupes(z) {
    var g = await api('groupes');
    var aut = g.filter(function (x) { return x.partage === 'autorise'; }).length;
    z.innerHTML = '<div class="rs-info">L\'outil partage nos publications dans les groupes où c\'est <b>autorisé</b> (un partage par groupe et par jour au plus). ' + aut + ' groupes autorisés sur ' + g.length + '. Pour partager plus, rejoignez d\'autres groupes avec la Page : ils apparaissent ici le lendemain.</div>' +
      '<div class="rs-carte"><div class="rs-defile"><table class="rs-table"><tr><th>Groupe</th><th>Thème</th><th>Partage</th><th>Partages faits</th><th>Dernier partage</th><th>Validation admin</th></tr>' +
      g.map(function (x) {
        return '<tr><td><a href="' + lienSur(x.cle) + '" target="_blank" rel="noopener"><b>' + esc(x.nom || x.cle) + '</b></a>' + (x.membres ? '<div class="rs-note">' + esc(x.membres) + ' membres</div>' : '') + '</td><td>' + esc(x.theme || '—') + '</td>' +
          '<td><select data-g="' + x.id + '">' + opts([['autorise', 'Autorisé'], ['a_juger', 'À juger'], ['interdit', 'Interdit'], ['impossible', 'Impossible']], x.partage) + '</select>' + (x.avis ? '<div class="rs-note">' + esc(String(x.avis).slice(0, 140)) + '</div>' : '') + '</td>' +
          '<td>' + nb(x.partages) + (x.echecs ? ' <span class="rs-note">(' + x.echecs + ' échecs)</span>' : '') + '</td><td>' + dt(x.dernier_partage_le) + '</td><td>' + (x.validation_admin ? tag('oui') : '—') + '</td></tr>';
      }).join('') + '</table></div></div>';
    z.querySelectorAll('[data-g]').forEach(function (s) { s.onchange = async function () { try { await api('groupe_maj', { id: Number(s.dataset.g), partage: s.value }); toast('Groupe mis à jour'); } catch (e) { toast(e.message); } }; });
  }

  // ───────────────────────────── Activité ─────────────────────────────
  async function vueActivite(z) {
    z.innerHTML = '<div class="rs-outils"><select id="aPlat"><option value="">Toutes les plateformes</option><option value="instagram">Instagram</option><option value="facebook">Facebook</option></select>' +
      '<select id="aAction"><option value="">Toutes les actions</option>' + opts([['like', 'J\'aime'], ['abonnement', 'Abonnement'], ['partage_groupe', 'Partage groupe'], ['reponse_story', 'Réponse story'], ['dm', 'Message'], ['commentaire', 'Commentaire']], '') + '</select></div>' +
      '<div class="rs-deux"><div class="rs-carte"><h3>Journal des actions</h3><div id="aJournal" class="rs-fil"></div></div><div><div class="rs-carte" style="margin-bottom:12px"><h3>Conversations</h3><div id="aFils" class="rs-fil"></div></div><div class="rs-carte"><h3>Passages et incidents</h3><div id="aDiag" class="rs-fil"></div></div></div></div>';
    async function journal() {
      var j = await api('journal', { plateforme: z.querySelector('#aPlat').value, action: z.querySelector('#aAction').value, limite: 250 });
      z.querySelector('#aJournal').innerHTML = j.map(function (x) {
        return '<div class="rs-ev"><small>' + dt(x.le) + '</small> ' + tag(x.plateforme === 'instagram' ? 'IG' : 'FB', x.plateforme === 'instagram' ? 'or' : 'bleu') + ' ' + tag(x.action) + ' <b>' + esc(x.compte || x.nom || '') + '</b> ' + (x.statut !== 'fait' ? tag(x.statut) : '') + (x.texte ? '<div>' + esc(x.texte) + '</div>' : '') + '</div>';
      }).join('') || '<div class="rs-vide">Rien.</div>';
    }
    z.querySelector('#aPlat').onchange = journal; z.querySelector('#aAction').onchange = journal;
    var res = await Promise.all([api('fils'), api('diag'), journal()]);
    z.querySelector('#aFils').innerHTML = (res[0] || []).slice(0, 60).map(function (f) {
      return '<div class="rs-ev"><b>' + esc(f.nom || f.compte || '') + '</b> ' + tag(f.statut || '', f.a_lire ? 'or' : '') + ' <small>' + depuis(f.maj) + '</small><div class="rs-note">' + esc(String(f.apercu || f.raison || '').slice(0, 160)) + '</div></div>';
    }).join('') || '<div class="rs-vide">Aucune conversation.</div>';
    z.querySelector('#aDiag').innerHTML = (res[1] || []).slice(0, 40).map(function (d) {
      var det = d.detail || {}; var txt = d.etape === 'passage' ? Object.keys(det.fait || {}).map(function (k) { return k + ' ' + det.fait[k]; }).join(', ') : JSON.stringify(det).slice(0, 160);
      return '<div class="rs-ev"><small>' + dt(d.le) + '</small> ' + tag(d.etape, d.niveau === 'alerte' ? 'ko' : '') + '<div class="rs-note">' + esc(txt) + '</div></div>';
    }).join('');
  }

  // ───────────────────────────── Pilotage de l'outil ─────────────────────────────
  async function vuePilotage(z) {
    var r = await api('reglages');
    var types = r.types || {}, pl = r.plan || {}, fait = pl.fait || {};
    var groupes = [
      ['Instagram', Object.keys(types).filter(function (k) { return types[k].plat === 'instagram'; })],
      ['Facebook', Object.keys(types).filter(function (k) { return types[k].plat === 'facebook'; })]
    ];
    var base = [['ig_story', 'J\'aime sur les stories', 'instagram'], ['ig_like', 'J\'aime sur les publications', 'instagram'], ['ig_abonnement', 'Abonnements', 'instagram'], ['fb_abonnement', 'Abonnements', 'facebook']];
    function ligneBase(b) {
      var actif = (r.actif || {})[b[0]]; if (b[0] === 'ig_story') actif = (types.ig_stories || {}).actif;
      return '<tr><td><b>' + esc(b[1]) + '</b><div class="rs-note">' + esc(b[0]) + '</div></td><td>' + (b[0] === 'ig_story' ? interrupteur('t_ig_stories', actif, 'data-chemin=\'["types","ig_stories","actif"]\'') : interrupteur('a_' + b[0], actif, 'data-chemin=\'["actif","' + b[0] + '"]\'')) + '</td>' +
        '<td><input class="rs-num" type="number" value="' + esc((r.plafonds || {})[b[0]] != null ? r.plafonds[b[0]] : '') + '" data-chemin=\'["plafonds","' + b[0] + '"]\'></td>' +
        '<td><input class="rs-num" type="number" value="' + esc((r.parPassage || {})[b[0]] != null ? r.parPassage[b[0]] : '') + '" data-chemin=\'["parPassage","' + b[0] + '"]\'></td><td>' + nb(fait[b[0]] || 0) + '</td></tr>';
    }
    function ligneType(k) {
      var t = types[k];
      return '<tr><td><b>' + esc(t.nom || k) + '</b><div class="rs-note">' + esc(k) + (t.desHeure ? ' · à partir de ' + esc(t.desHeure) : '') + '</div></td><td>' + interrupteur('t_' + k, t.actif, 'data-chemin=\'["types","' + k + '","actif"]\'') + '</td>' +
        '<td>' + (t.journal ? '<input class="rs-num" type="number" value="' + esc(t.plafond != null ? t.plafond : '') + '" data-chemin=\'["types","' + k + '","plafond"]\'>' : '<span class="rs-note">relevé</span>') + '</td>' +
        '<td><input class="rs-num" type="number" value="' + esc(t.parPassage != null ? t.parPassage : '') + '" data-chemin=\'["types","' + k + '","parPassage"]\'></td><td>' + nb(fait[k] || 0) + '</td></tr>';
    }
    var tete = '<tr><th>Action</th><th>Active</th><th>Plafond / jour</th><th>Par passage</th><th>Fait aujourd\'hui</th></tr>';
    z.innerHTML = '<div class="rs-info">Ces réglages pilotent l\'extension Marchéo Social sur le PC. Ils sont pris en compte <b>au prochain passage</b> (l\'extension relit les réglages toutes les 10 minutes). Chaque modification est sauvegardée et peut être annulée en bas de page.</div>' +
      '<div class="rs-carte" style="margin-bottom:12px"><h3>Général</h3><div class="rs-ligne-q" style="grid-template-columns:1fr auto"><span><b>Tout mettre en pause</b><div class="rs-note">Plus aucune action sur Instagram ni Facebook jusqu\'à réactivation.</div></span>' + interrupteur('gPause', r.pause === true || r.pause === 'true', 'data-chemin=\'["pause"]\'') + '</div>' +
      '<div class="rs-ligne-q" style="grid-template-columns:1fr auto"><span><b>Passages de la journée</b><div class="rs-note">Heures de départ, séparées par des virgules. Fin des actions avant ' + esc(r.finAvant || '') + '.</div></span><span></span></div><input id="gCreneaux" style="width:100%" value="' + esc((r.creneaux || []).join(', ')) + '"><button class="rs-btn petit" id="gCreneauxOk" style="margin-top:6px">Enregistrer les passages</button></div>' +
      '<div class="rs-carte" style="margin-bottom:12px"><h3>Actions de base</h3><div class="rs-defile"><table class="rs-table">' + tete + base.map(ligneBase).join('') + '</table></div></div>' +
      groupes.map(function (g) { return '<div class="rs-carte" style="margin-bottom:12px"><h3>' + g[0] + '</h3><div class="rs-defile"><table class="rs-table">' + tete + g[1].filter(function (k) { return k !== 'ig_stories'; }).map(ligneType).join('') + '</table></div></div>'; }).join('') +
      '<div class="rs-deux"><div class="rs-carte"><h3>Gros tour du soir</h3>' +
        '<div class="rs-ligne-q"><span>J\'aime sur les stories : à partir de</span><input data-chemin=\'["storiesSoir","de"]\' value="' + esc((r.storiesSoir || {}).de || '') + '" class="rs-num"></div>' +
        '<div class="rs-ligne-q"><span>Stories par passage le soir</span><input type="number" data-chemin=\'["storiesSoir","parPassage"]\' value="' + esc((r.storiesSoir || {}).parPassage || '') + '" class="rs-num"></div>' +
        '<div class="rs-ligne-q"><span>Stories réservées pour le soir (plafond avant)</span><input type="number" data-chemin=\'["storiesSoir","avant"]\' value="' + esc((r.storiesSoir || {}).avant || '') + '" class="rs-num"></div>' +
        '<div class="rs-ligne-q"><span>J\'aime Pages FB le soir (plafond)</span><input type="number" data-chemin=\'["grosSoir","types","fb_jaime","plafond"]\' value="' + esc((((r.grosSoir || {}).types || {}).fb_jaime || {}).plafond || '') + '" class="rs-num"></div>' +
        '<div class="rs-ligne-q"><span>J\'aime Pages FB par passage le soir</span><input type="number" data-chemin=\'["grosSoir","types","fb_jaime","parPassage"]\' value="' + esc((((r.grosSoir || {}).types || {}).fb_jaime || {}).parPassage || '') + '" class="rs-num"></div></div>' +
      '<div class="rs-carte"><h3>Partages et conseils</h3>' +
        '<div class="rs-ligne-q"><span>Jours entre deux partages dans un même groupe</span><input type="number" data-chemin=\'["partage","joursEntrePartages"]\' value="' + esc((r.partage || {}).joursEntrePartages || '') + '" class="rs-num"></div>' +
        '<div class="rs-ligne-q"><span>Partages préparés par jour</span><input type="number" data-chemin=\'["partage","demandesParJour"]\' value="' + esc((r.partage || {}).demandesParJour || '') + '" class="rs-num"></div>' +
        '<div class="rs-ligne-q"><span>Conseils stories par soir</span><input type="number" data-chemin=\'["conseil","demandesParJour"]\' value="' + esc((r.conseil || {}).demandesParJour || '') + '" class="rs-num"></div>' +
        '<div class="rs-ligne-q"><span>Conseils : validation par Paul</span>' + interrupteur('cVal', (r.conseil || {}).validationPaul, 'data-chemin=\'["conseil","validationPaul"]\'') + '</div></div></div>' +
      '<div class="rs-carte"><h3>Sauvegardes des réglages</h3>' + ((r.sauvegardes || []).map(function (s) { return '<div class="rs-ligne-q" style="grid-template-columns:1fr auto"><span>' + dt(s) + '</span><button class="rs-btn petit" data-rest="' + esc(s) + '">Revenir à cette version</button></div>'; }).join('') || '<div class="rs-note">Aucune.</div>') + '</div>';
    z.querySelectorAll('[data-chemin]').forEach(function (i) {
      i.addEventListener('change', async function () {
        var ch = JSON.parse(i.dataset.chemin), val;
        if (i.type === 'checkbox') val = i.checked;
        else if (i.type === 'number') { if (i.value === '') return; val = Number(i.value); }
        else val = i.value;
        try { await api('reglage', { chemin: ch, valeur: val }); toast('Réglage enregistré : pris en compte au prochain passage'); } catch (e) { toast(e.message); if (i.type === 'checkbox') i.checked = !i.checked; }
      });
    });
    z.querySelector('#gCreneauxOk').onclick = async function () {
      var l = z.querySelector('#gCreneaux').value.split(/[,\s]+/).filter(Boolean);
      if (!l.every(function (h) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(h); })) { toast('Format attendu : 07:40, 08:23, …'); return; }
      try { await api('reglage', { chemin: ['creneaux'], valeur: l.sort() }); toast('Passages enregistrés'); } catch (e) { toast(e.message); }
    };
    z.querySelectorAll('[data-rest]').forEach(function (b) { b.onclick = async function () { if (!confirm('Revenir aux réglages du ' + dt(b.dataset.rest) + ' ?')) return; try { await api('restaurer', { le: b.dataset.rest }); toast('Réglages restaurés'); afficher(); } catch (e) { toast(e.message); } }; });
  }

  // ───────────────────────────── Connexions ─────────────────────────────
  async function vueConnexions(z) {
    var c = await api('connexion');
    var ext = c.extension || {};
    var etat = { connecte: ['Connecté', 'ok'], non_connecte: ['Non connecté', 'ko'], a_verifier: ['Jeton enregistré, à vérifier', 'or'], jeton_expire: ['Jeton expiré', 'ko'], sans_instagram: ['Page sans compte Instagram relié', 'or'] }[c.statut] || [c.statut, ''];
    var ig = (c.detail || {}).instagram || {};
    z.innerHTML = '<div class="rs-deux"><div class="rs-carte"><h3>Meta : Instagram + Facebook (API officielle) ' + tag(etat[0], etat[1]) + '</h3>' +
      (c.statut === 'connecte' ? '<div class="rs-ligne-q"><span>Compte Instagram</span><b>@' + esc(ig.username || '?') + '</b></div><div class="rs-ligne-q"><span>Abonnés</span><b>' + nb(ig.followers_count) + '</b></div>' +
        '<div class="rs-ligne-q"><span>Page Facebook</span><b>' + esc((c.detail || {}).page || '—') + '</b></div><div class="rs-ligne-q"><span>Dernière synchro</span><b>' + depuis(c.derniere_synchro) + '</b></div>' +
        '<div class="rs-ligne-q"><span>Jeton</span><b>' + esc(c.jeton_fin || '') + (c.expire_le ? ' · expire le ' + dt(c.expire_le, false) : ' · sans expiration') + '</b></div>' : '') +
      '<div class="rs-outils" style="margin-top:10px"><button class="rs-btn" id="mVerif"' + (c.jeton ? '' : ' disabled') + '>Vérifier la connexion</button><button class="rs-btn or" id="mSync"' + (c.statut === 'connecte' ? '' : ' disabled') + '>Synchroniser nos publications</button>' + (c.jeton ? '<button class="rs-btn ko petit" id="mOubli">Retirer le jeton</button>' : '') + '</div>' +
      '<p class="rs-note">Une fois connecté, l\'admin récupère tout seul, 4 fois par jour, nos réels et publications avec leurs statistiques (vues, portée, J\'aime, commentaires, partages, enregistrements, durée moyenne de visionnage), et chaque matin les comptes surveillés. La recherche de tendances par mot-dièse s\'ouvre aussi.</p>' +
      '<label class="rs-champ">Jeton d\'accès Meta (commence par EAA…)</label><input id="mJeton" type="password" autocomplete="off" style="width:100%" placeholder="' + (c.jeton ? 'Un jeton est enregistré (' + esc(c.jeton_fin) + ') : collez-en un nouveau pour le remplacer' : 'Collez ici le jeton longue durée de la Page') + '">' +
      '<button class="rs-btn or" id="mEnreg" style="margin-top:8px">Enregistrer le jeton</button>' +
      '<p class="rs-note">Le jeton est rangé côté serveur et n\'est jamais réaffiché. Pour l\'obtenir : <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Explorateur de l\'API Graph</a> → votre application Meta → « Jeton d\'utilisateur » avec les autorisations <code>instagram_basic</code>, <code>instagram_manage_insights</code>, <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>business_management</code> → « Generate Access Token », puis prolongez-le en jeton longue durée (outil « Access Token Debugger » → « Extend Access Token »). Le compte Instagram marcheo.fr doit être professionnel et relié à la Page Marchéo.fr.</p></div>' +
      '<div><div class="rs-carte" style="margin-bottom:12px"><h3>Extension Marchéo Social (PC) ' + (ext.vue_le && (Date.now() - new Date(ext.vue_le).getTime()) < 15 * 60000 ? tag('en ligne', 'ok') : tag('hors ligne', 'ko')) + '</h3>' +
        '<div class="rs-ligne-q"><span>Version</span><b>' + esc(ext.version || '—') + '</b></div><div class="rs-ligne-q"><span>Dernier signe de vie</span><b>' + depuis(ext.vue_le) + '</b></div>' +
        '<p class="rs-note">C\'est elle qui agit sur Instagram et Facebook (J\'aime, abonnements, partages, conseils validés) avec les sessions ouvertes dans Chrome. Le PC doit rester allumé, Chrome ouvert sur marcheo.fr et la Page Marchéo.fr.</p></div>' +
      '<div class="rs-carte"><h3>Import manuel des statistiques</h3><p class="rs-note">Sans connexion Meta, importez l\'export de Meta Business Suite : Insights → Contenu → Exporter les données → onglet Instagram → compte marcheo.fr → « Cette année » → Générer → Télécharger. Puis « Performances » → « Importer un export Meta (CSV) ».</p></div></div></div>';
    z.querySelector('#mEnreg').onclick = async function () {
      var j = z.querySelector('#mJeton').value.trim(); if (!j) return;
      try { await api('connexion_jeton', { jeton: j }); z.querySelector('#mJeton').value = ''; toast('Jeton enregistré, vérification…'); try { await meta('verifier'); } catch (e) { toast(e.message); } afficher(); } catch (e) { toast(e.message); }
    };
    var b1 = z.querySelector('#mVerif'); if (b1) b1.onclick = async function () { b1.disabled = true; try { var r = await meta('verifier'); toast(r.statut === 'connecte' ? 'Connexion vérifiée' : 'Connecté, mais aucun compte Instagram relié à la Page'); } catch (e) { toast(e.message); } afficher(); };
    var b2 = z.querySelector('#mSync'); if (b2) b2.onclick = async function () { b2.disabled = true; b2.textContent = 'Synchronisation…'; try { var r = await meta('synchro', { max: 300 }); await api('scores').catch(function () {}); toast(r.lus + ' publications lues (' + r.crees + ' nouvelles)'); } catch (e) { toast(e.message); } afficher(); };
    var b3 = z.querySelector('#mOubli'); if (b3) b3.onclick = async function () { if (!confirm('Retirer le jeton Meta ? Les synchronisations s\'arrêteront.')) return; try { await api('connexion_oublier'); afficher(); } catch (e) { toast(e.message); } };
  }

  var VUES = {
    apercu: vueApercu, valider: vueValider, studio: vueStudio, performances: vuePerformances, projets: vueProjets, methode: vueMethode,
    veille: vueVeille, comptes: vueComptes, groupes: vueGroupes, activite: vueActivite, pilotage: vuePilotage, connexions: vueConnexions
  };

  // Pastille « à valider » dans le menu, au chargement de l'admin
  async function pastille() {
    try {
      var t = await api('tableau');
      R.cache.nbValider = t.a_valider || 0;
      var p = document.getElementById('navPastilleReseaux');
      if (p) { p.hidden = !R.cache.nbValider; p.textContent = R.cache.nbValider || ''; }
    } catch (e) {}
  }

  window.reseauxOuvrirPage = ouvrir;
  window.reseauxPrecharger = pastille;
})();
