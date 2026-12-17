/* Équipe IA de Marchéo — page de l'admin (17/12/2026).
 * Un seul chat avec le Directeur IA, et tout ce que fait l'équipe : projets, tâches, échanges entre agents,
 * agents et compétences, validations, livrables, mémoire commune, coûts.
 * Lecture : tables ia_* (réservées à l'admin par RLS). Écriture : uniquement par la fonction equipe-ia,
 * qui vérifie le rôle admin. Rien ici ne touche aux agents existants.
 */
(function () {
  'use strict';
  var URL_SB = 'https://epvdzhzwfmtnioedyfgm.supabase.co';
  var CLE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVwdmR6aHp3Zm10bmlvZWR5ZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY0NDYwMTgsImV4cCI6MjA5MjAyMjAxOH0.NnMHas3OCJxfqQW3lUG9LDrklsuO_c9-Xpm41K5q1uc';

  var etat = { onglet: 'chat', projet: null, projets: [], agents: [], minuterie: null, envoi: false, ouvert: false };

  // ───────── Outils ─────────
  function jeton() {
    try { if (typeof sessionAdmin !== 'undefined' && sessionAdmin) return sessionAdmin; } catch (e) {}
    try { var s = JSON.parse(localStorage.getItem('session_admin') || 'null'); if (s && s.access_token) return s.access_token; } catch (e) {}
    return null;
  }
  function entetes() { return { apikey: CLE_ANON, Authorization: 'Bearer ' + (jeton() || CLE_ANON), 'Content-Type': 'application/json' }; }
  async function lire(chemin) {
    var r = await fetch(URL_SB + '/rest/v1/' + chemin, { headers: entetes() });
    if (!r.ok) throw new Error('Lecture impossible (' + r.status + ')');
    return r.json();
  }
  async function action(corps) {
    var r = await fetch(URL_SB + '/functions/v1/equipe-ia', { method: 'POST', headers: entetes(), body: JSON.stringify(corps) });
    var j = await r.json().catch(function () { return { ok: false, raison: 'réponse illisible' }; });
    if (!r.ok || j.ok === false) throw new Error(j.raison || ('erreur ' + r.status));
    return j;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function md(s) {
    // Markdown simple et sûr : titres, gras, italique, listes, liens http(s), tableaux affichés tels quels.
    var lignes = esc(s).split('\n'), out = [], liste = null;
    function fermer() { if (liste) { out.push('</' + liste + '>'); liste = null; } }
    lignes.forEach(function (l) {
      var t = l.trim(), m;
      if ((m = t.match(/^(#{1,4})\s+(.*)$/))) { fermer(); var n = Math.min(m[1].length + 2, 6); out.push('<h' + n + '>' + inline(m[2]) + '</h' + n + '>'); return; }
      if ((m = t.match(/^[-*•]\s+(.*)$/))) { if (liste !== 'ul') { fermer(); out.push('<ul>'); liste = 'ul'; } out.push('<li>' + inline(m[1]) + '</li>'); return; }
      if ((m = t.match(/^\d+[.)]\s+(.*)$/))) { if (liste !== 'ol') { fermer(); out.push('<ol>'); liste = 'ol'; } out.push('<li>' + inline(m[1]) + '</li>'); return; }
      fermer();
      if (!t) { out.push('<div class="ia-espace"></div>'); return; }
      if (/^\|/.test(t)) { out.push('<div class="ia-tab">' + inline(t) + '</div>'); return; }
      out.push('<p>' + inline(t) + '</p>');
    });
    fermer();
    return out.join('');
  }
  function inline(s) {
    return s
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  }
  function depuis(v) {
    if (!v) return '';
    var m = Math.round((Date.now() - new Date(v).getTime()) / 60000);
    if (m < 1) return 'à l\'instant'; if (m < 60) return 'il y a ' + m + ' min';
    var h = Math.round(m / 60); if (h < 48) return 'il y a ' + h + ' h';
    return 'il y a ' + Math.round(h / 24) + ' j';
  }
  function usd(v) { return (Number(v) || 0).toFixed(2).replace('.', ',') + ' $'; }
  function toast(m) { var t = document.createElement('div'); t.className = 'rs-toast'; t.textContent = m; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200); }
  function nomAgent(code) {
    if (code === 'paul') return 'Paul';
    if (code === 'systeme') return 'Système';
    var a = etat.agents.find(function (x) { return x.code === code; });
    return a ? a.nom : code;
  }
  var STATUTS = {
    en_cours: ['En cours', 'bleu'], attente_paul: ['Attend Paul', 'or'], termine: ['Terminé', 'ok'], arrete: ['Arrêté', 'gris'], echec: ['Échec', 'ko'],
    attente: ['En attente', 'gris'], prete: ['Prête', 'bleu'], attente_sous_taches: ['Attend ses sous-tâches', 'gris'], faite: ['Faite', 'ok'],
    bloquee: ['Attend Paul', 'or'], annulee: ['Annulée', 'gris'],
    acceptee: ['Acceptée', 'ok'], refusee: ['Refusée', 'gris'], executee: ['Faite', 'ok'], a_faire_par_paul: ['À faire par Paul', 'or'],
  };
  function pastille(s) { var x = STATUTS[s] || [s, 'gris']; return '<span class="ia-pastille ' + x[1] + '">' + esc(x[0]) + '</span>'; }

  // ───────── Page ─────────
  function racine() { return document.getElementById('page-equipe'); }

  function squelette() {
    var r = racine(); if (!r) return;
    r.innerHTML =
      '<div class="rs ia">' +
      '<div class="rs-tete"><div><h1>Équipe IA</h1><p>Parle au Directeur IA : il répartit le travail entre les agents, fait vérifier et te rend un livrable. Rien n\'est publié, envoyé ni dépensé sans ton accord.</p></div>' +
      '<div class="ia-kpis" id="iaKpis"></div></div>' +
      '<div class="rs-onglets" id="iaOnglets">' +
      ['chat:Chat', 'taches:Projets et tâches', 'echanges:Échanges entre agents', 'validations:Validations', 'livrables:Livrables', 'agents:Agents et compétences', 'memoire:Mémoire', 'couts:Coûts']
        .map(function (o) { var p = o.split(':'); return '<button data-o="' + p[0] + '">' + p[1] + (p[0] === 'validations' ? ' <span class="rs-pastille" id="iaNbVal" hidden></span>' : '') + '</button>'; }).join('') +
      '</div><div id="iaCorps"></div></div>';
    r.querySelectorAll('#iaOnglets button').forEach(function (b) { b.onclick = function () { etat.onglet = b.dataset.o; afficher(); }; });
  }

  async function chargerBase() {
    var res = await Promise.all([
      lire('ia_agents?select=code,nom,genre,role,specialites,modele,outils,sources,fiche,actif,ordre&order=ordre'),
      lire('ia_projets?select=id,titre,statut,cout_usd,budget_usd,blocage,cree_le,maj&order=maj.desc&limit=60'),
      lire('ia_validations?select=id&statut=eq.attente'),
      lire('ia_conso?select=jour,cout_usd&jour=gte.' + debutMois()),
      lire('ia_etat?select=valeur&cle=eq.reglages'),
    ]);
    etat.agents = res[0]; etat.projets = res[1];
    var nbVal = res[2].length, conso = res[3], reg = (res[4][0] || {}).valeur || {};
    var auj = aujourdhui(), jour = 0, mois = 0;
    conso.forEach(function (c) { mois += Number(c.cout_usd); if (c.jour === auj) jour += Number(c.cout_usd); });
    var enCours = etat.projets.filter(function (p) { return p.statut === 'en_cours'; }).length;
    var k = document.getElementById('iaKpis');
    if (k) k.innerHTML =
      kpi('Aujourd\'hui', usd(jour), 'sur ' + usd(reg.plafond_jour_usd || 2)) +
      kpi('Ce mois', usd(mois), 'sur ' + usd(reg.plafond_mois_usd || 40)) +
      kpi('Projets actifs', enCours, '') +
      kpi('À valider', nbVal, '');
    var b = document.getElementById('iaNbVal'); if (b) { b.hidden = !nbVal; b.textContent = nbVal; }
    var nav = document.getElementById('navPastilleEquipe'); if (nav) { nav.hidden = !nbVal; nav.textContent = nbVal; }
  }
  function kpi(l, v, s) { return '<div class="ia-kpi"><span>' + esc(l) + '</span><b>' + esc(v) + '</b>' + (s ? '<small>' + esc(s) + '</small>' : '') + '</div>'; }
  function aujourdhui() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }); }
  function debutMois() { return aujourdhui().slice(0, 8) + '01'; }

  async function afficher() {
    var c = document.getElementById('iaCorps'); if (!c) return;
    document.querySelectorAll('#iaOnglets button').forEach(function (b) { b.classList.toggle('actif', b.dataset.o === etat.onglet); });
    try {
      await chargerBase();
      var f = { chat: vueChat, taches: vueTaches, echanges: vueEchanges, validations: vueValidations, livrables: vueLivrables, agents: vueAgents, memoire: vueMemoire, couts: vueCouts }[etat.onglet];
      await f(c);
    } catch (e) {
      c.innerHTML = '<div class="rs-carte">Impossible de charger l\'équipe IA : ' + esc(e.message) + '</div>';
    }
  }

  // ───────── Chat ─────────
  function listeProjets() {
    return '<div class="ia-projets"><button class="rs-btn or ia-nouveau" data-p="">+ Nouvelle demande</button>' +
      etat.projets.map(function (p) {
        return '<button class="ia-projet' + (etat.projet === p.id ? ' actif' : '') + '" data-p="' + p.id + '"><b>' + esc(p.titre) + '</b><span>' + pastille(p.statut) + ' · ' + usd(p.cout_usd) + ' · ' + depuis(p.maj) + '</span></button>';
      }).join('') + '</div>';
  }

  async function vueChat(c) {
    var p = etat.projets.find(function (x) { return x.id === etat.projet; });
    var msgs = p ? await lire('ia_messages?select=id,de,a,genre,texte,donnees,cree_le&projet_id=eq.' + p.id + '&genre=in.(chat,systeme,validation)&order=id') : [];
    var taches = p ? await lire('ia_taches?select=id,agent,statut,titre&projet_id=eq.' + p.id + '&order=id') : [];
    var actives = taches.filter(function (t) { return ['prete', 'en_cours', 'attente', 'attente_sous_taches'].indexOf(t.statut) >= 0; });
    var html = '<div class="ia-chat">' + listeProjets() + '<div class="ia-fil">';
    if (!p) {
      html += '<div class="ia-accueil"><h3>Que veux-tu confier à l\'équipe ?</h3><p>Exemples : « Prépare une stratégie pour trouver 100 nouveaux primeurs en Normandie », « Analyse pourquoi les inscriptions ne vont pas au bout », « Propose 10 idées de réels pour les fromagers ».</p></div>';
    } else {
      html += '<div class="ia-fil-tete"><div><b>' + esc(p.titre) + '</b> ' + pastille(p.statut) + '</div><div class="ia-fil-act">' +
        '<span>' + usd(p.cout_usd) + ' / ' + usd(p.budget_usd) + '</span>' +
        (p.statut === 'attente_paul' && /Budget/.test(p.blocage || '') ? '<button class="rs-btn petit" data-act="budget">+2 $</button>' : '') +
        (['en_cours', 'attente_paul'].indexOf(p.statut) >= 0 ? '<button class="rs-btn petit ko" data-act="arreter">Arrêter</button>' : '') +
        '</div></div><div class="ia-messages" id="iaMessages">';
      msgs.forEach(function (m) {
        var moi = m.de === 'paul';
        var classe = m.genre === 'systeme' ? 'sys' : m.genre === 'validation' ? 'val' : (moi ? 'moi' : 'lui');
        html += '<div class="ia-msg ' + classe + '"><div class="ia-msg-de">' + esc(nomAgent(m.de)) + (m.genre === 'validation' && !moi ? ' propose une action' : '') + ' · ' + depuis(m.cree_le) + '</div><div class="ia-msg-t">' + md(m.texte) + '</div></div>';
      });
      if (actives.length) {
        html += '<div class="ia-travail"><span class="ia-point"></span> L\'équipe travaille : ' + actives.map(function (t) { return esc(nomAgent(t.agent)) + ' (' + esc(STATUTS[t.statut][0].toLowerCase()) + ')'; }).join(', ') + '</div>';
      }
      if (p.statut === 'attente_paul' && p.blocage) html += '<div class="ia-bloc">' + esc(p.blocage) + '</div>';
      html += '</div>';
    }
    html += '<div class="ia-saisie"><textarea id="iaTexte" rows="2" placeholder="' + (p ? 'Répondre ou demander une suite au Directeur…' : 'Écris ta demande au Directeur IA…') + '"></textarea>' + boutonMicro() + '<button class="rs-btn or" id="iaEnvoyer">Envoyer</button></div>';
    html += '</div></div>';
    var ancien = document.getElementById('iaTexte'); var brouillon = ancien ? ancien.value : '';
    c.innerHTML = html;
    var zone = document.getElementById('iaMessages'); if (zone) zone.scrollTop = zone.scrollHeight;
    var ta = document.getElementById('iaTexte'); ta.value = brouillon;
    c.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { etat.projet = b.dataset.p ? Number(b.dataset.p) : null; afficher(); }; });
    document.getElementById('iaEnvoyer').onclick = envoyer;
    var bm = document.getElementById('iaMicro'); if (bm) bm.onclick = basculerMicro;
    ta.onkeydown = function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) envoyer(); };
    c.querySelectorAll('[data-act]').forEach(function (b) {
      b.onclick = async function () {
        if (b.dataset.act === 'arreter' && !confirm('Arrêter ce projet et annuler ses tâches en cours ?')) return;
        b.disabled = true;
        try { await action({ action: b.dataset.act, projet_id: etat.projet }); toast(b.dataset.act === 'budget' ? 'Budget augmenté de 2 $.' : 'Projet arrêté.'); } catch (e) { toast(e.message); }
        afficher();
      };
    });
  }

  // ───────── Dictée vocale (17/12) ─────────
  // Reconnaissance vocale du navigateur (Chrome, Edge) : gratuite, aucun appel à l'API Claude.
  // Le texte dicté s'écrit dans la zone de saisie ; Paul relit puis clique Envoyer.
  var Reco = window.SpeechRecognition || window.webkitSpeechRecognition;
  var micro = { reco: null, actif: false, base: '', final: '', provisoire: '' };
  function boutonMicro() {
    if (!Reco) return '<button class="rs-btn ia-micro" id="iaMicro" disabled title="Dictée vocale indisponible dans ce navigateur : utilise Chrome ou Edge">🎤</button>';
    return '<button class="rs-btn ia-micro' + (micro.actif ? ' actif' : '') + '" id="iaMicro" title="' + (micro.actif ? 'Arrêter la dictée' : 'Parler au Directeur IA (dictée en français)') + '">' + (micro.actif ? '■ Stop' : '🎤') + '</button>';
  }
  function majMicro() {
    var b = document.getElementById('iaMicro'); if (!b) return;
    b.classList.toggle('actif', micro.actif);
    b.textContent = micro.actif ? '■ Stop' : '🎤';
    b.title = micro.actif ? 'Arrêter la dictée' : 'Parler au Directeur IA (dictée en français)';
    var ta = document.getElementById('iaTexte');
    if (ta) ta.placeholder = micro.actif ? 'Je t\'écoute… parle normalement, puis clique sur Stop.' : (etat.projet ? 'Répondre ou demander une suite au Directeur…' : 'Écris ta demande au Directeur IA…');
  }
  function ecrireDictee(provisoire) {
    var ta = document.getElementById('iaTexte'); if (!ta) return;
    var dicte = (micro.final + (provisoire ? ' ' + provisoire : '')).replace(/\s+/g, ' ').trim();
    ta.value = micro.base + (micro.base && dicte ? ' ' : '') + dicte;
    ta.scrollTop = ta.scrollHeight;
  }
  function arreterMicro() {
    micro.actif = false;
    if (micro.reco) { try { micro.reco.stop(); } catch (e) {} }
    majMicro();
  }
  function basculerMicro() {
    if (micro.actif) { arreterMicro(); return; }
    var ta = document.getElementById('iaTexte');
    micro.base = ta ? ta.value.trim() : ''; micro.final = ''; micro.provisoire = '';
    var r = new Reco();
    r.lang = 'fr-FR'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    r.onresult = function (ev) {
      if (r !== micro.reco) return;
      var provisoire = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) micro.final += ' ' + t; else provisoire += t;
      }
      micro.provisoire = provisoire;
      ecrireDictee(provisoire);
    };
    r.onerror = function (ev) {
      if (r !== micro.reco) return;
      if (ev.error === 'no-speech' || ev.error === 'aborted') return; // silence : on relance dans onend
      arreterMicro();
      toast(ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? 'Micro refusé : autorise le micro pour ce site (icône à gauche de l\'adresse).' :
        ev.error === 'audio-capture' ? 'Aucun micro détecté.' : ev.error === 'network' ? 'Dictée impossible : pas de connexion.' : 'Dictée arrêtée (' + ev.error + ').');
    };
    r.onend = function () {
      if (r !== micro.reco) return;
      ecrireDictee(micro.provisoire); micro.provisoire = ''; // garder la fin de phrase si le navigateur coupe avant de la valider
      if (micro.actif) { // Chrome coupe après un silence : on reprend tant que Paul n'a pas cliqué Stop
        micro.base = (document.getElementById('iaTexte') || { value: '' }).value.trim(); micro.final = '';
        try { r.start(); } catch (e) { arreterMicro(); }
      }
    };
    micro.reco = r; micro.actif = true;
    try { r.start(); } catch (e) { arreterMicro(); toast('Dictée impossible : ' + e.message); return; }
    majMicro();
    if (ta) ta.focus();
  }

  async function envoyer() {
    if (micro.actif) arreterMicro();
    var ta = document.getElementById('iaTexte'); var texte = (ta.value || '').trim();
    if (!texte || etat.envoi) return;
    etat.envoi = true; var b = document.getElementById('iaEnvoyer'); b.disabled = true; b.textContent = 'Envoi…';
    try {
      var r = await action({ action: 'message', texte: texte, projet_id: etat.projet || undefined });
      ta.value = ''; etat.projet = r.projet_id; toast('Message transmis au Directeur IA.');
    } catch (e) { toast('Envoi impossible : ' + e.message); }
    etat.envoi = false; afficher();
  }

  // ───────── Projets et tâches ─────────
  async function vueTaches(c) {
    var p = etat.projet || (etat.projets[0] && etat.projets[0].id);
    if (!p) { c.innerHTML = '<div class="rs-carte">Aucun projet pour l\'instant.</div>'; return; }
    etat.projet = p;
    var t = await lire('ia_taches?select=id,parent_id,agent,demandeur,genre,titre,consigne,depend_de,statut,essais,tours,cout_usd,resultat,erreur,cree_le,fini_le&projet_id=eq.' + p + '&order=id');
    var parId = {}; t.forEach(function (x) { x.enfants = []; parId[x.id] = x; });
    var racines = [];
    t.forEach(function (x) { if (x.parent_id && parId[x.parent_id]) parId[x.parent_id].enfants.push(x); else racines.push(x); });
    function bloc(x) {
      var g = x.genre === 'question' ? 'Question' : x.genre === 'verification' ? 'Relecture' : 'Mission';
      return '<details class="ia-tache"><summary><span class="ia-t-num">#' + x.id + '</span> <b>' + esc(nomAgent(x.agent)) + '</b> · ' + g + ' : ' + esc(x.titre) + ' ' + pastille(x.statut) +
        '<small>' + usd(x.cout_usd) + ' · ' + x.tours + ' appel' + (x.tours > 1 ? 's' : '') + (x.depend_de && x.depend_de.length ? ' · après ' + x.depend_de.map(function (d) { return '#' + d; }).join(', ') : '') + '</small></summary>' +
        '<div class="ia-t-corps"><div class="ia-t-l">Demandé par ' + esc(nomAgent(x.demandeur)) + ' :</div>' + md(x.consigne) +
        (x.resultat ? '<div class="ia-t-l">Résultat :</div>' + md(x.resultat) : '') +
        (x.erreur ? '<div class="ia-t-l ko">Erreur :</div><p>' + esc(x.erreur) + '</p>' : '') + '</div>' +
        (x.enfants.length ? '<div class="ia-t-enfants">' + x.enfants.map(bloc).join('') + '</div>' : '') + '</details>';
    }
    c.innerHTML = '<div class="ia-chat">' + listeProjets() + '<div class="ia-arbre">' + racines.map(bloc).join('') + '</div></div>';
    c.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { if (!b.dataset.p) { etat.projet = null; etat.onglet = 'chat'; } else etat.projet = Number(b.dataset.p); afficher(); }; });
    var premier = c.querySelector('.ia-arbre > details'); if (premier) premier.open = true;
  }

  // ───────── Échanges entre agents ─────────
  async function vueEchanges(c) {
    var filtre = etat.projet ? '&projet_id=eq.' + etat.projet : '';
    var m = await lire('ia_messages?select=id,projet_id,tache_id,de,a,genre,texte,cree_le&genre=in.(delegation,question,reponse,resultat,verification)' + filtre + '&order=id.desc&limit=120');
    var libelle = { delegation: 'confie une mission à', question: 'pose une question à', reponse: 'répond à', resultat: 'rend son résultat à', verification: 'relecture pour' };
    c.innerHTML = '<div class="rs-outils"><span>' + (etat.projet ? 'Projet #' + etat.projet + ' ' : 'Tous les projets ') + '</span>' + (etat.projet ? '<button class="rs-btn petit" id="iaTous">Voir tous les projets</button>' : '') + '</div>' +
      (m.length ? m.map(function (x) {
        return '<details class="ia-echange"><summary><b>' + esc(nomAgent(x.de)) + '</b> ' + libelle[x.genre] + ' <b>' + esc(nomAgent(x.a)) + '</b> <small>tâche #' + (x.tache_id || '-') + ' · ' + depuis(x.cree_le) + '</small><div class="ia-apercu">' + esc(String(x.texte).slice(0, 180)) + '</div></summary><div class="ia-t-corps">' + md(x.texte) + '</div></details>';
      }).join('') : '<div class="rs-carte">Aucun échange pour l\'instant.</div>');
    var b = document.getElementById('iaTous'); if (b) b.onclick = function () { etat.projet = null; afficher(); };
  }

  // ───────── Validations ─────────
  async function vueValidations(c) {
    var NOMS_CHAMPS = { titre: 'Titre', accroche: 'Accroche', format: 'Format', notes: 'Notes', compte: 'Compte', reseau: 'Réseau', raison: 'Pourquoi', echeance: 'Échéance', montant: 'Montant', budget: 'Budget', cible: 'Cible', texte: 'Texte' };
    function detailsLisibles(d) {
      if (!d || typeof d !== 'object') return d ? '<div class="ia-details-l">' + esc(String(d)) + '</div>' : '';
      return '<dl class="ia-details-l">' + Object.keys(d).map(function (k) {
        var v = d[k]; if (v && typeof v === 'object') v = JSON.stringify(v);
        return '<dt>' + esc(NOMS_CHAMPS[k] || k) + '</dt><dd>' + esc(String(v)) + '</dd>';
      }).join('') + '</dl>';
    }
    var v = await lire('ia_validations?select=id,projet_id,agent,type,titre,details,statut,resultat,cree_le,decide_le&order=id.desc&limit=80');
    var types = { veille_compte: 'Ajouter un compte à la veille', cible_sociale: 'Ajouter une cible à Marchéo Social', studio_idee: 'Créer une idée dans le Studio', crm_tache: 'Ajouter un rappel au CRM', publicite: 'Publicité (à faire par toi)', publication: 'Publication (à faire par toi)', envoi: 'Envoi (à faire par toi)', modification_site: 'Modification du site (à faire par toi)', autre: 'Autre' };
    var att = v.filter(function (x) { return x.statut === 'attente'; }), autres = v.filter(function (x) { return x.statut !== 'attente'; });
    function carte(x) {
      return '<div class="rs-carte ia-val"><div class="ia-val-tete"><b>' + esc(x.titre) + '</b> ' + pastille(x.statut) + '</div>' +
        '<div class="ia-val-meta">' + esc(types[x.type] || x.type) + ' · proposé par ' + esc(nomAgent(x.agent)) + ' · projet #' + (x.projet_id || '-') + ' · ' + depuis(x.cree_le) + '</div>' +
        detailsLisibles(x.details) + (x.resultat ? '<div class="ia-val-meta">' + esc(x.resultat) + '</div>' : '') +
        (x.statut === 'attente' ? '<div class="ia-val-act"><button class="rs-btn ok petit" data-v="' + x.id + '" data-d="acceptee">Accepter</button><button class="rs-btn petit" data-v="' + x.id + '" data-d="refusee">Refuser</button></div>' : '') + '</div>';
    }
    c.innerHTML = '<p class="ia-aide">Les agents proposent, tu décides. Quatre actions sont faites automatiquement après ton accord, toujours par la porte d\'entrée habituelle de l\'agent concerné (veille, cibles de l\'extension, idées du Studio, rappels du CRM). Les autres restent à faire par toi.</p>' +
      '<h3 class="ia-h">En attente (' + att.length + ')</h3>' + (att.length ? att.map(carte).join('') : '<div class="rs-carte">Rien à valider.</div>') +
      (autres.length ? '<h3 class="ia-h">Déjà décidées</h3>' + autres.map(carte).join('') : '');
    c.querySelectorAll('[data-v]').forEach(function (b) {
      b.onclick = async function () {
        b.disabled = true;
        try { var r = await action({ action: 'valider', validation_id: Number(b.dataset.v), decision: b.dataset.d }); toast(r.resultat || (b.dataset.d === 'acceptee' ? 'Accepté.' : 'Refusé.')); } catch (e) { toast(e.message); }
        afficher();
      };
    });
  }

  // ───────── Livrables ─────────
  async function vueLivrables(c) {
    var l = await lire('ia_projets?select=id,titre,livrable,cout_usd,maj&livrable=not.is.null&order=maj.desc&limit=40');
    c.innerHTML = l.length ? l.map(function (p) {
      return '<details class="ia-livrable"><summary><b>' + esc(p.titre) + '</b> <small>projet #' + p.id + ' · ' + usd(p.cout_usd) + ' · ' + depuis(p.maj) + '</small></summary><div class="ia-t-corps">' + md(p.livrable) +
        '<button class="rs-btn petit" data-copie="' + p.id + '">Copier le texte</button></div></details>';
    }).join('') : '<div class="rs-carte">Aucun livrable pour l\'instant.</div>';
    c.querySelectorAll('[data-copie]').forEach(function (b) {
      b.onclick = function () { var p = l.find(function (x) { return x.id === Number(b.dataset.copie); }); navigator.clipboard.writeText(p.livrable).then(function () { toast('Copié.'); }); };
    });
    var d = c.querySelector('details'); if (d) d.open = true;
  }

  // ───────── Agents ─────────
  async function vueAgents(c) {
    var stats = await lire('ia_taches?select=agent,statut&limit=2000');
    var parAgent = {};
    stats.forEach(function (s) { var a = parAgent[s.agent] = parAgent[s.agent] || { total: 0, faites: 0 }; a.total++; if (s.statut === 'faite') a.faites++; });
    var ia = etat.agents.filter(function (a) { return a.genre === 'ia'; }), ex = etat.agents.filter(function (a) { return a.genre === 'existant'; });
    function carteIa(a) {
      var s = parAgent[a.code] || { total: 0, faites: 0 };
      return '<div class="rs-carte ia-agent"><h3>' + esc(a.nom) + '<small>' + esc((a.modele || '').replace('claude-', '').replace(/-/g, ' ')) + '</small></h3><p>' + esc(a.role) + '</p>' +
        '<div class="ia-tags">' + a.specialites.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div>' +
        '<div class="ia-val-meta">Outils : ' + esc(a.outils.join(', ')) + '</div><div class="ia-val-meta">Données lues : ' + esc(a.sources.join(', ')) + '</div>' +
        '<div class="ia-val-meta">' + s.faites + ' tâche' + (s.faites > 1 ? 's' : '') + ' faite' + (s.faites > 1 ? 's' : '') + ' sur ' + s.total + '</div></div>';
    }
    function carteEx(a) {
      var f = a.fiche || {};
      return '<div class="rs-carte ia-agent ex"><h3>' + esc(a.nom) + '<small>déjà en place</small></h3><p>' + esc(a.role) + '</p>' +
        (f.declencheurs ? '<div class="ia-val-meta">Quand : ' + esc(f.declencheurs) + '</div>' : '') +
        (f.regles ? '<div class="ia-val-meta">Règles gardées : ' + esc(f.regles.join(' ; ')) + '</div>' : '') +
        (f.files_entree ? '<div class="ia-val-meta">Missions possibles par : ' + esc(f.files_entree.join(' ; ')) + '</div>' : '') +
        (f.etat ? '<div class="ia-val-meta or">État : ' + esc(f.etat) + '</div>' : '') +
        '<div class="ia-val-meta">Piloté par : ' + esc(nomAgent(f.pilote_par || '')) + (f.lecture_ia ? ' · lu par l\'équipe (source « ' + esc(f.lecture_ia) + ' »)' : '') + '</div></div>';
    }
    c.innerHTML = '<h3 class="ia-h">Équipe IA (' + ia.length + ')</h3><div class="ia-grille">' + ia.map(carteIa).join('') + '</div>' +
      '<h3 class="ia-h">Agents et automatisations déjà en place (' + ex.length + ')</h3><p class="ia-aide">Ils continuent de tourner exactement comme avant. L\'équipe IA lit leurs données et peut leur confier des missions par leur porte d\'entrée habituelle, après ton accord.</p><div class="ia-grille">' + ex.map(carteEx).join('') + '</div>';
  }

  // ───────── Mémoire ─────────
  async function vueMemoire(c) {
    var m = await lire('ia_memoire?select=domaine,cle,contenu,agent,source,maj&order=domaine,cle');
    var dom = {};
    m.forEach(function (x) { (dom[x.domaine] = dom[x.domaine] || []).push(x); });
    c.innerHTML = '<p class="ia-aide">Ce que toute l\'équipe sait et respecte. Les règles de Paul ne peuvent pas être changées par les agents.</p>' + Object.keys(dom).map(function (d) {
      return '<h3 class="ia-h">' + esc(d.replace(/_/g, ' ')) + '</h3>' + dom[d].map(function (x) {
        return '<div class="rs-carte ia-mem"><b>' + esc(x.cle.replace(/_/g, ' ')) + '</b><p>' + esc(x.contenu) + '</p><small>' + esc(x.agent ? nomAgent(x.agent) : (x.source || '')) + ' · ' + depuis(x.maj) + '</small></div>';
      }).join('');
    }).join('');
  }

  // ───────── Coûts ─────────
  async function vueCouts(c) {
    var x = await lire('ia_conso?select=jour,agent,modele,entree,sortie,cache_lecture,recherches,cout_usd&jour=gte.' + debutMois() + '&order=jour.desc&limit=5000');
    var red = await lire('social_api_conso?select=jour,cout_usd&jour=gte.' + debutMois()).catch(function () { return []; });
    var parJour = {}, parAgent = {}, total = 0, redTotal = 0;
    x.forEach(function (r) {
      var c2 = Number(r.cout_usd); total += c2;
      parJour[r.jour] = (parJour[r.jour] || 0) + c2;
      var a = parAgent[r.agent] = parAgent[r.agent] || { cout: 0, appels: 0, recherches: 0 };
      a.cout += c2; a.appels++; a.recherches += r.recherches || 0;
    });
    red.forEach(function (r) { redTotal += Number(r.cout_usd); });
    c.innerHTML = '<div class="rs-grille">' +
      '<div class="rs-carte rs-kpi"><div class="rs-kpi-l">Équipe IA ce mois</div><div class="rs-kpi-v">' + usd(total) + '</div><div class="rs-kpi-s">plafond 40 $ par mois, 2 $ par jour</div></div>' +
      '<div class="rs-carte rs-kpi"><div class="rs-kpi-l">Rédaction automatique ce mois</div><div class="rs-kpi-v">' + usd(redTotal) + '</div><div class="rs-kpi-s">agent existant, inchangé</div></div>' +
      '<div class="rs-carte rs-kpi"><div class="rs-kpi-l">Total API Claude ce mois</div><div class="rs-kpi-v">' + usd(total + redTotal) + '</div><div class="rs-kpi-s">l\'équipe s\'arrête seule à 90 $</div></div></div>' +
      '<div class="rs-deux"><div class="rs-carte"><h3>Par agent</h3><table class="rs-table"><tr><th>Agent</th><th>Appels</th><th>Recherches web</th><th>Coût</th></tr>' +
      Object.keys(parAgent).sort(function (a, b) { return parAgent[b].cout - parAgent[a].cout; }).map(function (k) { var a = parAgent[k]; return '<tr><td>' + esc(nomAgent(k)) + '</td><td>' + a.appels + '</td><td>' + a.recherches + '</td><td>' + usd(a.cout) + '</td></tr>'; }).join('') +
      '</table></div><div class="rs-carte"><h3>Par jour</h3><table class="rs-table"><tr><th>Jour</th><th>Coût</th></tr>' +
      Object.keys(parJour).sort().reverse().map(function (j) { return '<tr><td>' + esc(j) + '</td><td>' + usd(parJour[j]) + '</td></tr>'; }).join('') + '</table></div></div>';
  }

  // ───────── Ouverture et rafraîchissement ─────────
  window.equipeOuvrirPage = function () {
    if (!racine()) return;
    if (!document.getElementById('iaCorps')) squelette();
    etat.ouvert = true;
    afficher();
    clearInterval(etat.minuterie);
    etat.minuterie = setInterval(function () {
      var page = racine();
      if (!page || !page.classList.contains('actif')) { clearInterval(etat.minuterie); return; }
      var ta = document.getElementById('iaTexte');
      if (micro.actif) return; // ne pas couper une dictée en cours
      if (document.hidden || (ta && document.activeElement === ta && ta.value)) return; // ne pas gêner la saisie
      if (['chat', 'validations'].indexOf(etat.onglet) >= 0) afficher(); // les onglets à volets dépliables ne se rafraîchissent pas seuls
    }, 10000);
  };
})();
