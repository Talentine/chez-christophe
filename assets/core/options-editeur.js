/* ============================================================
 * Éditeur « Choix proposés au client » (app commerçant)
 *
 * Remplit catalogue.custom_fields.formule (voir formules.js) sans que le
 * commerçant voie le moindre format technique :
 *   - des modèles en un clic selon le métier (préparation du poisson,
 *     ouverture des huîtres, sauces & suppléments, composition…)
 *   - des questions : « 1 au choix » ou « plusieurs possibles », avec un
 *     prix facultatif par choix
 *   - la composition (une ligne par élément), le nombre de personnes,
 *     un message pour le client
 *   - un aperçu « comme le client »
 *
 * API : OptionsEditeur.monter(idConteneur, formule|null, { metier, produit })
 *       OptionsEditeur.lire(idConteneur) → formule | null
 * ============================================================ */
(function () {
  var etats = {};

  var MODELES = {
    poissonnerie: [
      { cle: 'prep', titre: 'Préparation du poisson', groupe: { label: 'Préparation',
        choix: ['Écaillé et vidé', 'En filets avec peau', 'En filets sans peau', 'En portefeuille', 'Vidé, non écaillé', 'Entier, sans préparation'] } },
      { cle: 'huitres', titre: 'Ouverture des huîtres', groupe: { label: 'Ouverture', choix: ['Non ouvertes', 'Ouvertes par nos soins'] } },
      { cle: 'sauces', titre: 'Sauces et suppléments', groupe: { label: 'Suppléments', multiple: true,
        choix: [{ label: 'Mayonnaise maison', prix: 3.5 }, { label: 'Aïoli maison', prix: 3.5 }, { label: 'Pain de seigle et beurre demi-sel', prix: 3.9 }] } },
      { cle: 'compo', titre: 'Composition du plateau', composition: true },
    ],
    fromagerie: [
      { cle: 'coupe', titre: 'Coupe du fromage', groupe: { label: 'Coupe',
        choix: ['En morceau', 'En tranches fines', 'En tranches épaisses', 'Râpé'] } },
      { cle: 'pers', titre: 'Nombre de personnes', groupe: { label: 'Nombre de personnes',
        choix: [{ label: '2 personnes', prix: 0 }, { label: '4 personnes', prix: 12 }, { label: '6 personnes', prix: 24 }, { label: '8 personnes', prix: 36 }] } },
      { cle: 'acc', titre: 'Accompagnements', groupe: { label: 'Accompagnements', multiple: true,
        choix: [{ label: 'Confiture de cerises noires', prix: 4.5 }, { label: 'Cerneaux de noix', prix: 3 }, { label: 'Pain aux figues', prix: 4.9 }] } },
      { cle: 'compo', titre: 'Composition du plateau', composition: true },
    ],
    restaurant: [
      { cle: 'entree', titre: 'Entrée au choix', groupe: { label: 'Entrée', choix: ['Salade composée', 'Salade de crudités'] } },
      { cle: 'plat', titre: 'Plat au choix', groupe: { label: 'Plat', choix: ['Plat du jour', 'Grillade du jour et frites'] } },
      { cle: 'dessert', titre: 'Dessert au choix', groupe: { label: 'Dessert', choix: ['Dessert du jour', 'Fromage blanc'] } },
      { cle: 'boisson', titre: 'Boisson au choix', groupe: { label: 'Boisson', choix: ['Eau 50 cl', 'Coca-Cola 33 cl', 'Orangina 33 cl'] } },
      { cle: 'sauce', titre: 'Sauce au choix', groupe: { label: 'Sauce', choix: ['Ketchup', 'Mayonnaise', 'Barbecue'] } },
      { cle: 'supp', titre: 'Suppléments payants', groupe: { label: 'Suppléments', multiple: true, choix: [{ label: 'Supplément fromage', prix: 1 }] } },
    ],
    _defaut: [
      { cle: 'choix', titre: 'Un choix à faire', groupe: { label: 'Votre choix', choix: ['Option 1', 'Option 2'] } },
      { cle: 'supp', titre: 'Suppléments payants', groupe: { label: 'Suppléments', multiple: true, choix: [{ label: 'Supplément', prix: 1 }] } },
      { cle: 'compo', titre: 'Composition', composition: true },
    ],
  };

  // Métiers de la restauration : mêmes modèles
  var ALIAS = { fastfood: 'restaurant', pizzeria: 'restaurant', traiteur: 'restaurant' };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function prixVersTexte(n) { return n > 0 ? Number(n).toFixed(2).replace('.', ',') : ''; }
  function texteVersPrix(s) { var n = parseFloat(String(s || '').replace(',', '.')); return n > 0 ? Math.round(n * 100) / 100 : 0; }

  // formule (base) → état éditable
  function versEtat(f) {
    f = f || {};
    return {
      type: f.type || null,
      composition_titre: f.composition_titre || null,
      compoActive: Array.isArray(f.composition) && f.composition.length > 0,
      composition: (f.composition || []).join('\n'),
      personnes: f.personnes || '',
      info: f.info || '',
      groupes: (f.groupes || []).map(function (g) {
        return {
          label: g.label || '',
          multiple: !!g.multiple,
          choix: (g.choix || []).map(function (c) {
            return typeof c === 'object' ? { label: c.label || '', prix: Number(c.prix) || 0 } : { label: String(c), prix: 0 };
          }),
        };
      }),
    };
  }

  var CSS = ''
    + '.oe{margin-bottom:14px;background:#f3f6fb;border:1px dashed #a9bcd6;border-radius:12px;padding:14px;}'
    + '.oe-t{font-size:13px;color:#24405f;font-weight:700;margin-bottom:4px;}'
    + '.oe-s{font-size:12px;color:#4a607a;line-height:1.5;margin-bottom:10px;}'
    + '.oe-mod{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px;}'
    + '.oe-chip{border:1.5px solid #c9d6e6;background:#fff;border-radius:50px;padding:8px 12px;font-size:12.5px;font-weight:600;font-family:inherit;color:#24405f;cursor:pointer;}'
    + '.oe-chip.on{opacity:.45;cursor:default;}'
    + '.oe-q{background:#fff;border:1px solid #dfe6ef;border-radius:12px;padding:12px;margin:10px 0;}'
    + '.oe-qh{display:flex;gap:8px;align-items:center;margin-bottom:8px;}'
    + '.oe-in{width:100%;padding:10px 12px;border:1.5px solid #e3e3e3;border-radius:10px;font-size:14px;font-family:inherit;background:#fff;box-sizing:border-box;}'
    + '.oe-del{border:none;background:#f4f4f4;border-radius:50%;width:32px;height:32px;flex:0 0 32px;font-size:14px;cursor:pointer;color:#777;}'
    + '.oe-seg{display:grid;grid-template-columns:1fr 1fr;background:#f1f3f6;border-radius:10px;padding:3px;margin-bottom:10px;}'
    + '.oe-seg button{border:none;background:none;border-radius:8px;padding:8px 6px;font-size:12px;font-weight:600;font-family:inherit;color:#5a6b80;cursor:pointer;}'
    + '.oe-seg button.on{background:#fff;color:#1c3550;box-shadow:0 1px 3px rgba(0,0,0,.08);}'
    + '.oe-row{display:grid;grid-template-columns:1fr 92px 32px;gap:6px;margin-bottom:6px;align-items:center;}'
    + '.oe-px{position:relative;}'
    + '.oe-px input{padding-right:22px;text-align:right;}'
    + '.oe-px span{position:absolute;right:9px;top:50%;transform:translateY(-50%);font-size:13px;color:#888;}'
    + '.oe-add{border:none;background:none;color:#24405f;font-weight:700;font-size:13px;font-family:inherit;cursor:pointer;padding:6px 0;}'
    + '.oe-lbl{font-size:12px;color:#5a6b80;display:block;margin:10px 0 4px;}'
    + '.oe-apercu{width:100%;margin-top:12px;border:1.5px solid #24405f;background:#fff;color:#24405f;border-radius:50px;padding:11px;font-size:14px;font-weight:700;font-family:inherit;cursor:pointer;}'
    + '.oe-vide{font-size:12.5px;color:#6a7c90;background:#fff;border-radius:10px;padding:10px 12px;margin-bottom:10px;}';

  function injecterCss() {
    if (document.getElementById('oeCss')) return;
    var s = document.createElement('style'); s.id = 'oeCss'; s.textContent = CSS;
    document.head.appendChild(s);
  }

  function rendre(id) {
    var el = document.getElementById(id), st = etats[id];
    if (!el || !st) return;
    var e = st.etat;
    var modeles = MODELES[ALIAS[st.metier] || st.metier] || MODELES._defaut;
    var labelsPris = e.groupes.map(function (g) { return g.label; });
    var vide = !e.groupes.length && !e.compoActive;

    var h = '<div class="oe"><div class="oe-t">Choix proposés au client <span style="font-weight:400;color:#6a7c90;font-size:11px;">(optionnel)</span></div>'
      + '<div class="oe-s">Le client choisit au moment d\'ajouter au panier. Les choix apparaissent dans la commande.</div>'
      + (vide ? '<div class="oe-vide">Aucun choix pour l\'instant : le produit s\'ajoute directement au panier.</div>' : '')
      + '<div class="oe-mod">' + modeles.map(function (m) {
          var pris = m.composition ? e.compoActive : (m.groupe && labelsPris.indexOf(m.groupe.label) >= 0);
          return '<button type="button" class="oe-chip' + (pris ? ' on' : '') + '" data-mod="' + m.cle + '">+ ' + esc(m.titre) + '</button>';
        }).join('')
      + '<button type="button" class="oe-chip" data-act="nouvelle">+ Autre question</button></div>';

    e.groupes.forEach(function (g, gi) {
      h += '<div class="oe-q">'
        + '<div class="oe-qh"><input class="oe-in" data-f="glabel" data-g="' + gi + '" value="' + esc(g.label) + '" placeholder="Ex : Préparation, Cuisson, Sauce…">'
        + '<button type="button" class="oe-del" data-act="delq" data-g="' + gi + '" title="Supprimer">✕</button></div>'
        + '<div class="oe-seg"><button type="button" data-act="mode" data-v="1" data-g="' + gi + '" class="' + (g.multiple ? '' : 'on') + '">1 au choix</button>'
        + '<button type="button" data-act="mode" data-v="n" data-g="' + gi + '" class="' + (g.multiple ? 'on' : '') + '">Plusieurs possibles</button></div>'
        + g.choix.map(function (c, ci) {
            return '<div class="oe-row"><input class="oe-in" data-f="clabel" data-g="' + gi + '" data-c="' + ci + '" value="' + esc(c.label) + '" placeholder="Nom du choix">'
              + '<div class="oe-px"><input class="oe-in" inputmode="decimal" data-f="cprix" data-g="' + gi + '" data-c="' + ci + '" value="' + esc(prixVersTexte(c.prix)) + '" placeholder="Gratuit"><span>€</span></div>'
              + '<button type="button" class="oe-del" data-act="delc" data-g="' + gi + '" data-c="' + ci + '" title="Retirer">✕</button></div>';
          }).join('')
        + '<button type="button" class="oe-add" data-act="addc" data-g="' + gi + '">+ Ajouter un choix</button>'
        + '</div>';
    });

    if (e.compoActive) {
      h += '<div class="oe-q"><div class="oe-qh"><div style="flex:1;font-size:13px;font-weight:700;color:#24405f;">Composition</div>'
        + '<button type="button" class="oe-del" data-act="delcompo" title="Supprimer">✕</button></div>'
        + '<textarea class="oe-in" rows="5" data-f="compo" placeholder="Une ligne par élément, ex :\n12 huîtres fines de claire n°3\n6 langoustines cuites">' + esc(e.composition) + '</textarea>'
        + '<label class="oe-lbl">Pour combien de personnes ? (facultatif)</label>'
        + '<input class="oe-in" type="number" min="1" step="1" data-f="pers" value="' + esc(e.personnes) + '" placeholder="Ex : 2" style="max-width:120px;">'
        + '</div>';
    }

    if (!vide) {
      h += '<label class="oe-lbl">Message pour le client (facultatif)</label>'
        + '<input class="oe-in" data-f="info" value="' + esc(e.info) + '" placeholder="Ex : à commander la veille, retrait le jour même">'
        + '<button type="button" class="oe-apercu" data-act="apercu">Voir comme le client</button>';
    }
    h += '</div>';
    el.innerHTML = h;
  }

  function brancher(id) {
    var el = document.getElementById(id);
    el.addEventListener('input', function (ev) {
      var t = ev.target, st = etats[id]; if (!st || !t.dataset.f) return;
      var e = st.etat, gi = +t.dataset.g, ci = +t.dataset.c;
      switch (t.dataset.f) {
        case 'glabel': e.groupes[gi].label = t.value; break;
        case 'clabel': e.groupes[gi].choix[ci].label = t.value; break;
        case 'cprix':  e.groupes[gi].choix[ci].prix = texteVersPrix(t.value); break;
        case 'compo':  e.composition = t.value; break;
        case 'pers':   e.personnes = t.value; break;
        case 'info':   e.info = t.value; break;
      }
    });
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b || !el.contains(b)) return;
      var st = etats[id]; if (!st) return;
      var e = st.etat, gi = +b.dataset.g, ci = +b.dataset.c;
      if (b.dataset.mod) {
        if (b.classList.contains('on')) return;
        var m = (MODELES[ALIAS[st.metier] || st.metier] || MODELES._defaut).filter(function (x) { return x.cle === b.dataset.mod; })[0];
        if (!m) return;
        if (m.composition) { e.compoActive = true; }
        else e.groupes.push(versEtat({ groupes: [clone(m.groupe)] }).groupes[0]);
        if (!e.type) e.type = m.composition ? 'plateau' : 'preparation';
        rendre(id); return;
      }
      switch (b.dataset.act) {
        case 'nouvelle': e.groupes.push({ label: '', multiple: false, choix: [{ label: '', prix: 0 }, { label: '', prix: 0 }] }); break;
        case 'delq': e.groupes.splice(gi, 1); break;
        case 'mode': e.groupes[gi].multiple = b.dataset.v === 'n'; break;
        case 'addc': e.groupes[gi].choix.push({ label: '', prix: 0 }); break;
        case 'delc': e.groupes[gi].choix.splice(ci, 1); break;
        case 'delcompo': e.compoActive = false; e.composition = ''; e.personnes = ''; break;
        case 'apercu': apercu(id); return;
        default: return;
      }
      rendre(id);
      if (b.dataset.act === 'nouvelle' || b.dataset.act === 'addc') {
        var ins = el.querySelectorAll(b.dataset.act === 'nouvelle' ? 'input[data-f="glabel"]' : 'input[data-f="clabel"][data-g="' + gi + '"]');
        if (ins.length) ins[ins.length - 1].focus();
      }
    });
  }

  function apercu(id) {
    var st = etats[id]; if (!st || !window.Formules) return;
    var f = lire(id);
    if (!f) return;
    var p = Object.assign({}, st.produit || {});
    var prixEl = st.champPrix && document.getElementById(st.champPrix);
    if (prixEl && prixEl.value) p.prix_marche_indicatif = parseFloat(String(prixEl.value).replace(',', '.')) || 0;
    var nomEl = st.champNom && document.getElementById(st.champNom);
    if (nomEl && nomEl.value) p.nom = nomEl.value;
    p.custom_fields = { formule: f };
    p.poids_indicatif = true; // l'aperçu s'ouvre même pour un produit au kilo
    Formules.ouvrir(p, function () {});
  }

  function lire(id) {
    var st = etats[id]; if (!st) return undefined;
    var e = st.etat;
    var groupes = e.groupes.map(function (g) {
      var choix = g.choix.filter(function (c) { return String(c.label).trim(); }).map(function (c) {
        var l = String(c.label).trim();
        return c.prix > 0 ? { label: l, prix: c.prix } : l;
      });
      if (!String(g.label).trim() || !choix.length) return null;
      var o = { label: String(g.label).trim(), choix: choix };
      if (g.multiple) o.multiple = true;
      return o;
    }).filter(Boolean);
    var composition = e.compoActive ? e.composition.split('\n').map(function (s) { return s.trim(); }).filter(Boolean) : [];
    if (!groupes.length && !composition.length) return null;
    var f = { groupes: groupes };
    if (e.type) f.type = e.type;
    if (composition.length) {
      f.composition = composition;
      if (e.composition_titre) f.composition_titre = e.composition_titre;
      var pers = parseInt(e.personnes, 10);
      if (pers > 0) f.personnes = pers;
    }
    if (String(e.info).trim()) f.info = String(e.info).trim();
    return f;
  }

  // Erreur lisible si une question est à moitié remplie (sinon null)
  function verifier(id) {
    var st = etats[id]; if (!st) return null;
    for (var i = 0; i < st.etat.groupes.length; i++) {
      var g = st.etat.groupes[i];
      var nbChoix = g.choix.filter(function (c) { return String(c.label).trim(); }).length;
      if (!String(g.label).trim() && nbChoix) return 'Donnez un titre à chaque question (ex : Préparation).';
      if (String(g.label).trim() && !nbChoix) return 'Ajoutez au moins un choix à « ' + g.label.trim() + ' ».';
    }
    return null;
  }

  function monter(id, formule, opts) {
    var el = document.getElementById(id); if (!el) return;
    injecterCss();
    opts = opts || {};
    var dejaBranche = !!etats[id];
    etats[id] = { etat: versEtat(formule), metier: opts.metier || '', produit: opts.produit || null,
                  champPrix: opts.champPrix || null, champNom: opts.champNom || null };
    if (!dejaBranche) brancher(id);
    rendre(id);
  }

  function actif(id) { return !!etats[id] && !!document.getElementById(id) && document.getElementById(id).innerHTML !== ''; }
  window.OptionsEditeur = { monter: monter, lire: lire, verifier: verifier, actif: actif };
})();
