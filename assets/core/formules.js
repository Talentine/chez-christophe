/* ============================================================
 * Options produit (formules, préparations, plateaux composés)
 *
 * Un produit ouvre une fenêtre d'options quand sa ligne catalogue porte
 *   custom_fields.formule = {
 *     composition: ["12 huîtres fines de claire n°3", …],   // facultatif : « Le plateau contient »
 *     personnes:   2,                                       // facultatif : badge « Pour 2 personnes »
 *     info:        "À commander la veille…",                // facultatif : encadré d'info
 *     groupes: [
 *       { label: "Préparation", choix: ["Écaillé et vidé", "En filets", …] },        // 1 au choix (obligatoire)
 *       { label: "Suppléments", multiple: true,                                     // 0, 1 ou plusieurs
 *         choix: [ { label: "Mayonnaise maison", prix: 3.5 }, "Citron" ] }
 *     ]
 *   }
 * Un choix est un texte, ou { label, prix } quand il coûte un supplément.
 * Chaque combinaison est une ligne de panier distincte (champ `choix`), le prix
 * de la ligne inclut les suppléments, et `options` part au serveur qui revérifie
 * tout dans checkout_create_order (prix et libellés pris en base, jamais du client).
 * Sans ce réglage, rien ne change pour les autres produits.
 * ============================================================ */
(function () {
  function normChoix(c) {
    if (c && typeof c === 'object') {
      var l = String(c.label || '').trim();
      return l ? { label: l, prix: Math.max(0, Number(c.prix) || 0) } : null;
    }
    var s = String(c == null ? '' : c).trim();
    return s ? { label: s, prix: 0 } : null;
  }
  function formule(p) {
    var f = p && p.custom_fields && p.custom_fields.formule;
    return f && typeof f === 'object' ? f : null;
  }
  function groupes(p) {
    var f = formule(p);
    var g = f && Array.isArray(f.groupes) ? f.groupes : [];
    return g.map(function (x) {
      if (!x || !x.label || !Array.isArray(x.choix)) return null;
      var ch = x.choix.map(normChoix).filter(Boolean);
      if (!ch.length) return null;
      var multiple = !!x.multiple;
      return { label: String(x.label), choix: ch, multiple: multiple,
               obligatoire: multiple ? false : x.obligatoire !== false };
    }).filter(Boolean);
  }
  function composition(p) {
    var f = formule(p);
    return f && Array.isArray(f.composition) ? f.composition.map(function (s) { return String(s || '').trim(); }).filter(Boolean) : [];
  }
  // Produit vendu au poids (le client choisit 250 g, 500 g…) : la fenêtre de
  // choix du poids reste prioritaire, les options ne s'appliquent pas.
  function auPoids(p) {
    if (!p || p.poids_indicatif) return false;
    if (p.au_poids === true) return true;
    var u = [p.unite, p.unite_vente, p.unite_label].filter(Boolean).join(' ').toLowerCase();
    return /\b(kg|kilo|kilos|kilogramme|gramme|grammes|livre|au\s*kilo)\b|\/\s*kg/.test(u);
  }
  function est(p) { return !auPoids(p) && (groupes(p).length > 0 || composition(p).length > 0); }
  // Produit au poids qui propose quand même des choix (coupe…) : la fenêtre
  // s'ouvre après le choix du poids (voir les fiches produit).
  function aOptions(p) { return auPoids(p) && groupes(p).length > 0; }
  // Ligne panier d'un produit au poids avec ses choix (prix au kg inchangé)
  function lignePoids(p, kg, choix, detail) {
    var base = p.nom_formule || p.nom;
    return Object.assign({}, p, {
      qte: kg, poids_kg: kg, au_poids: true, choix: choix || '', formule_ok: true, nom_formule: base,
      nom: choix ? base + ' (' + choix + ')' : base,
      options: detail && detail.options && detail.options.length ? detail.options : null,
    });
  }
  // Formule « menu » (petit-déj, midi…) : mise en tête du rayon. Une simple
  // préparation (poisson écaillé, huîtres ouvertes…) garde l'ordre habituel.
  function estMenu(p) { var f = formule(p); return est(p) && !(f && f.type === 'preparation'); }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function prixTxt(n) { return (Number(n) || 0).toFixed(2).replace('.', ',') + ' €'; }

  var CSS = ''
    + '.fm-ov{position:fixed;inset:0;background:rgba(20,15,10,.55);z-index:2000;display:flex;align-items:flex-end;justify-content:center;}'
    + '.fm-box{background:#fff;width:100%;max-width:520px;max-height:92vh;overflow:auto;border-radius:22px 22px 0 0;font-family:inherit;color:#222;animation:fmUp .25s ease;}'
    + '@media(min-width:700px){.fm-ov{align-items:center}.fm-box{border-radius:22px}}'
    + '@keyframes fmUp{from{transform:translateY(40px);opacity:.4}to{transform:none;opacity:1}}'
    + '.fm-img{position:relative;height:190px;background:#f3eee4;}'
    + '.fm-img.vide{height:56px;background:none;}'
    + '.fm-img img{width:100%;height:100%;object-fit:cover;display:block;}'
    + '.fm-x{position:absolute;top:12px;right:12px;width:36px;height:36px;border-radius:50%;border:none;background:rgba(255,255,255,.92);font-size:16px;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.08);}'
    + '.fm-body{padding:18px 18px 8px;}'
    + '.fm-nom{font-size:20px;font-weight:800;margin:0 0 4px;}'
    + '.fm-pers{display:inline-block;font-size:12px;font-weight:700;color:var(--vert-fonce,#2d4a3e);background:rgba(0,0,0,.05);border-radius:50px;padding:4px 10px;margin:0 0 8px;}'
    + '.fm-desc{font-size:13.5px;color:#666;margin:0 0 14px;line-height:1.45;white-space:pre-line;}'
    + '.fm-comp{background:#f7f5f0;border-radius:14px;padding:12px 14px;margin:0 0 16px;}'
    + '.fm-comp-t{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#8a8070;margin:0 0 6px;}'
    + '.fm-comp ul{margin:0;padding:0;list-style:none;}'
    + '.fm-comp li{font-size:14px;line-height:1.45;padding:3px 0 3px 16px;position:relative;}'
    + '.fm-comp li:before{content:"";position:absolute;left:2px;top:11px;width:5px;height:5px;border-radius:50%;background:var(--vert-fonce,#2d4a3e);}'
    + '.fm-info{font-size:12.5px;line-height:1.45;color:#6b5a2e;background:#fbf5e6;border-radius:12px;padding:10px 12px;margin:0 0 16px;}'
    + '.fm-g{margin:0 0 16px;}'
    + '.fm-gl{font-size:14px;font-weight:700;margin:0 0 8px;display:flex;justify-content:space-between;align-items:center;}'
    + '.fm-gl span{font-size:11px;font-weight:600;color:#9a7b3c;background:#f6efe1;border-radius:50px;padding:3px 8px;}'
    + '.fm-ch{display:flex;flex-wrap:wrap;gap:8px;}'
    + '.fm-c{border:1.5px solid #e3dccd;background:#fff;border-radius:50px;padding:9px 14px;font-size:13.5px;font-weight:600;font-family:inherit;cursor:pointer;color:#333;}'
    + '.fm-c small{font-weight:600;opacity:.7;margin-left:4px;}'
    + '.fm-c.on{border-color:var(--vert-fonce,#2d4a3e);background:var(--vert-fonce,#2d4a3e);color:#fff;}'
    + '.fm-foot{position:sticky;bottom:0;background:#fff;padding:12px 18px 18px;border-top:1px solid #eee;}'
    + '.fm-add{width:100%;border:none;border-radius:50px;padding:15px;font-size:15px;font-weight:700;font-family:inherit;cursor:pointer;background:var(--vert-fonce,#2d4a3e);color:#fff;}'
    + '.fm-add[disabled]{opacity:.45;cursor:default;}';

  function injecterCss() {
    if (document.getElementById('fmCss')) return;
    var s = document.createElement('style'); s.id = 'fmCss'; s.textContent = CSS;
    document.head.appendChild(s);
  }

  // Ouvre la fenêtre d'options ; onAjout(choixTexte, detail) une fois validé.
  // detail = { options: [{ g, c }], supplement: n }
  function ouvrir(p, onAjout) {
    if (!est(p)) return;
    injecterCss();
    var f = formule(p) || {};
    var gs = groupes(p);
    var comp = composition(p);
    var base = Number(p.prix_marche_indicatif) || 0;
    // sel[gi] = tableau d'index choisis
    var sel = gs.map(function (g) { return (!g.multiple && g.choix.length === 1) ? [0] : []; });
    var pers = Number(f.personnes) || 0;

    var ov = document.createElement('div');
    ov.className = 'fm-ov';
    ov.innerHTML = '<div class="fm-box" role="dialog" aria-label="' + esc(p.nom) + '">'
      + '<div class="fm-img' + (p.photo_url ? '' : ' vide') + '">' + (p.photo_url ? '<img src="' + esc(p.photo_url) + '" alt="">' : '')
      + '<button class="fm-x" aria-label="Fermer">✕</button></div>'
      + '<div class="fm-body"><div class="fm-nom">' + esc(p.nom) + '</div>'
      + (pers > 0 ? '<div class="fm-pers">Pour ' + pers + ' personne' + (pers > 1 ? 's' : '') + '</div>' : '')
      + (p.description ? '<p class="fm-desc">' + esc(p.description) + '</p>' : '')
      + (comp.length ? '<div class="fm-comp"><div class="fm-comp-t">' + esc(f.composition_titre || 'Composition') + '</div><ul>'
          + comp.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>' : '')
      + (f.info ? '<div class="fm-info">' + esc(f.info) + '</div>' : '')
      + gs.map(function (g, gi) {
          var tag = g.multiple ? 'Facultatif' : (g.obligatoire ? '1 au choix' : 'Facultatif');
          return '<div class="fm-g"><div class="fm-gl">' + esc(g.label) + '<span>' + tag + '</span></div><div class="fm-ch">'
            + g.choix.map(function (c, ci) {
                return '<button type="button" class="fm-c' + (sel[gi].indexOf(ci) >= 0 ? ' on' : '') + '" data-g="' + gi + '" data-c="' + ci + '">'
                  + esc(c.label) + (c.prix > 0 ? '<small>+' + prixTxt(c.prix) + '</small>' : '') + '</button>';
              }).join('')
            + '</div></div>';
        }).join('')
      + '</div><div class="fm-foot"><button class="fm-add" type="button"></button></div></div>';
    document.body.appendChild(ov);
    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    var btn = ov.querySelector('.fm-add');

    function supplement() {
      var s = 0;
      gs.forEach(function (g, gi) { sel[gi].forEach(function (ci) { s += g.choix[ci].prix; }); });
      return Math.round(s * 100) / 100;
    }
    function maj() {
      var manque = gs.filter(function (g, gi) { return g.obligatoire && !sel[gi].length; }).length;
      btn.disabled = manque > 0;
      btn.textContent = manque > 0
        ? 'Choisissez ' + (manque > 1 ? 'vos ' + manque + ' options' : 'votre option')
        : 'Ajouter au panier · ' + prixTxt(base + supplement());
    }
    function fermer() { ov.remove(); document.body.style.overflow = prevOverflow; }
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.classList.contains('fm-x')) { fermer(); return; }
      var b = e.target.closest('.fm-c');
      if (!b) return;
      var gi = +b.dataset.g, ci = +b.dataset.c, g = gs[gi];
      var pos = sel[gi].indexOf(ci);
      if (g.multiple) {
        if (pos >= 0) sel[gi].splice(pos, 1); else sel[gi].push(ci);
        sel[gi].sort(function (a, b2) { return a - b2; });
      } else {
        // Choix unique : un second clic désélectionne seulement si facultatif
        sel[gi] = (pos >= 0 && !g.obligatoire) ? [] : [ci];
      }
      ov.querySelectorAll('.fm-c[data-g="' + gi + '"]').forEach(function (x) {
        x.classList.toggle('on', sel[gi].indexOf(+x.dataset.c) >= 0);
      });
      maj();
    });
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      var options = [];
      gs.forEach(function (g, gi) { sel[gi].forEach(function (ci) { options.push({ g: g.label, c: g.choix[ci].label }); }); });
      var texte = options.map(function (o) { return o.c; }).join(', ');
      var detail = { options: options, supplement: supplement() };
      fermer();
      if (typeof onAjout === 'function') onAjout(texte, detail);
    });
    maj();
  }

  // Ajoute (ou incrémente) la ligne produit + choix dans le tableau panier
  function ajouterLigne(panier, p, choix, detail) {
    choix = choix || '';
    var base = p.nom_formule || p.nom;
    var idx = panier.findIndex(function (x) { return x.id === p.id && (x.choix || '') === choix && (x.formule_ok || x.choix); });
    if (idx >= 0) { panier[idx].qte = (panier[idx].qte || 0) + 1; return panier; }
    var supp = detail && detail.supplement > 0 ? detail.supplement : 0;
    var prixBase = p.prix_base_formule != null ? p.prix_base_formule : (Number(p.prix_marche_indicatif) || 0);
    var ligne = Object.assign({}, p, {
      qte: 1, choix: choix, nom_formule: base, formule_ok: true,
      nom: choix ? base + ' (' + choix + ')' : base,
      options: detail && detail.options && detail.options.length ? detail.options : null,
      supplement: supp,
      prix_base_formule: prixBase,
      prix_marche_indicatif: Math.round((prixBase + supp) * 100) / 100,
    });
    // Poids indicatif : le total estimé suit le prix unitaire (pièce + suppléments)
    if (supp > 0) { ligne.prix_lot = null; ligne.prix_lot_qte = null; }
    panier.push(ligne);
    return panier;
  }

  // Récapitulatif des choix pour la note de commande
  function recap(panier) {
    var lignes = (panier || []).filter(function (x) { return x && x.choix; }).map(function (x) {
      return '• ' + (x.nom_formule || x.nom) + ' ×' + x.qte + ' : ' + x.choix;
    });
    return lignes.length ? 'Options choisies :\n' + lignes.join('\n') : '';
  }

  function nbEnPanier(panier, id) {
    return (panier || []).reduce(function (n, x) { return n + (x.id === id ? (x.qte || 0) : 0); }, 0);
  }

  window.Formules = { est: est, estMenu: estMenu, aOptions: aOptions, lignePoids: lignePoids, groupes: groupes, composition: composition, ouvrir: ouvrir,
                      ajouterLigne: ajouterLigne, recap: recap, nbEnPanier: nbEnPanier };
})();
