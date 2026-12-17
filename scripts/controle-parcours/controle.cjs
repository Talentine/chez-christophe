// Contrôle automatique du parcours client des boutiques payantes.
//
// Lancé par GitHub Actions (.github/workflows/controle-parcours.yml) chaque matin et après chaque
// mise en ligne du site. Fait exactement ce que fait un client sur iPhone :
//   boutique → ajout au panier → panier → création de compte → retour au panier
//   → mode de réception → créneau → coordonnées → champ carte (si la boutique prend une empreinte).
// Il ne clique JAMAIS sur « Confirmer la commande » : aucune commande, aucun paiement.
// Le compte de test (controle-auto+…@xn--marcho-fva.fr) est supprimé par la fonction alerte-parcours
// quand elle reçoit le résultat. Les visites ne comptent pas dans les statistiques (marcheo_ne_pas_suivre)
// et les erreurs vues pendant le contrôle ne déclenchent pas l'alerte « client » (marcheo_controle).
//
// Sortie : resultat.json (envoyé ensuite à la fonction alerte-parcours, qui prévient Paul si ça casse).
const { chromium, devices } = require('playwright');
const { writeFileSync, mkdirSync } = require('node:fs');

const BASE = (process.env.BASE_URL || 'https://xn--marcho-fva.fr').replace(/\/$/, '');
const BOUTIQUES = (process.env.BOUTIQUES || 'boucherie-pantalacci,arnaud-givry-primeur').split(',').map((s) => s.trim()).filter(Boolean);
const RUN = process.env.GITHUB_RUN_ID || String(Date.now());
const SORTIE = process.env.SORTIE || 'resultat.json';
const CAPTURES = process.env.CAPTURES || 'captures';

const DELAI = 20000;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

class Echec extends Error {
  constructor(niveau, message) { super(message); this.niveau = niveau; }
}

async function etape(res, nom, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    res.etapes.push({ nom, ok: true, ms: Date.now() - t0, ...(detail ? { detail } : {}) });
  } catch (e) {
    const niveau = e instanceof Echec ? e.niveau : 'echec';
    const msg = String((e && e.message) || e).split('\n')[0].slice(0, 300);
    res.etapes.push({ nom, ok: false, ms: Date.now() - t0, niveau, detail: msg });
    throw Object.assign(new Error(msg), { etape: nom, niveau });
  }
}

async function controlerBoutique(navigateur, slug, index) {
  const res = { slug, ok: false, etapes: [] };
  const email = `controle-auto+${RUN}-${index}@xn--marcho-fva.fr`;
  const ctx = await navigateur.newContext({ ...devices['iPhone 13'], locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('marcheo_ne_pas_suivre', '1'); localStorage.setItem('marcheo_controle', '1'); } catch (e) {}
  });
  const page = await ctx.newPage();
  // Aperçu Vercel protégé : lien de partage ouvert d'abord (pose le cookie d'accès).
  if (process.env.PREAMBULE_URL) await page.goto(process.env.PREAMBULE_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
  const erreursJs = [];
  page.on('pageerror', (e) => erreursJs.push(String(e.message).slice(0, 200)));
  page.on('dialog', (d) => d.accept().catch(() => {}));
  if (process.env.DEBUG) page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log('  →', f.url().slice(0, 140)); });
  const etapeCourante = () => page.evaluate(() => (typeof etape !== 'undefined' ? etape : null)).catch(() => null);
  // La page est prête quand la boutique est chargée (init.js a posé __CONFIG__).
  const attendreBoutiqueChargee = () => page.waitForFunction(() => !!(window.__CONFIG__ && window.__CONFIG__.business), null, { timeout: DELAI })
    .catch(() => { throw new Error('la boutique ne se charge pas sur la page (init.js)'); });
  const attendreEtape = async (n) => {
    await page.waitForFunction((x) => typeof etape !== 'undefined' && etape === x, n, { timeout: DELAI })
      .catch(async () => { throw new Error(`étape ${n} du panier jamais atteinte (étape ${await etapeCourante()})`); });
  };

  try {
    await etape(res, 'boutique', async () => {
      const r = await page.goto(`${BASE}/${slug}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      if (!r || r.status() >= 400) throw new Error(`page boutique en erreur (HTTP ${r ? r.status() : '?'})`);
      await page.locator('button:has-text("Ajouter au panier"), button:text-is("+")').first()
        .waitFor({ state: 'visible', timeout: DELAI })
        .catch(() => { throw new Error('aucun produit à ajouter (catalogue vide ou pas chargé)'); });
    });

    await etape(res, 'ajout_panier', async () => {
      const taille = () => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('panier') || '[]').length; } catch (e) { return 0; } });
      const boutons = page.locator('button:has-text("Ajouter au panier"):visible');
      const n = Math.min(await boutons.count(), 6);
      for (let i = 0; i < n && (await taille()) === 0; i++) {
        await boutons.nth(i).click({ timeout: 5000 }).catch(() => {});
        await attendre(800);
      }
      if ((await taille()) === 0) {
        // Produits à options/quantité : le « + » ouvre la fiche, puis « Ajouter au panier »
        await page.locator('button:text-is("+"):visible').first().click({ timeout: 5000 }).catch(() => {});
        await attendre(1000);
        const b = page.locator('button:has-text("Ajouter au panier"):visible').first();
        if (await b.count()) { await b.click({ timeout: 5000 }).catch(() => {}); await attendre(800); }
      }
      const t = await taille();
      if (t === 0) throw new Error('impossible d\'ajouter un produit au panier');
      return `${t} produit(s)`;
    });

    await etape(res, 'panier', async () => {
      const r = await page.goto(`${BASE}/${slug}/panier`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      if (!r || r.status() >= 400) throw new Error(`page panier en erreur (HTTP ${r ? r.status() : '?'})`);
      await attendreBoutiqueChargee();
      await attendreEtape(1);
      await page.locator('#btnAction').waitFor({ state: 'visible', timeout: DELAI });
    });

    await etape(res, 'creation_compte', async () => {
      await page.locator('#btnAction').click();
      await page.waitForURL(/\/compte/, { timeout: DELAI })
        .catch(() => { throw new Error('le bouton du panier n\'envoie pas vers la création de compte'); });
      await page.locator('.toggle-link:has-text("Créer un compte"):visible').first().click({ timeout: DELAI });
      await page.locator('#inscPrenom').waitFor({ state: 'visible', timeout: DELAI });
      await page.fill('#inscPrenom', 'Contrôle');
      await page.fill('#inscNom', 'Automatique');
      await page.fill('#inscEmail', email);
      await page.fill('#inscTel', '0600000000');
      await page.fill('#inscMdp', `Ctrl-${RUN}-${Math.random().toString(36).slice(2, 10)}!`);
      await page.locator('#btnInscrire').click();
      await page.waitForURL(/\/panier/, { timeout: DELAI }).catch(async () => {
        const msg = await page.locator('#inscErreur').textContent().catch(() => '');
        throw new Error('après la création du compte, le client ne revient pas au panier' + (msg ? ` (« ${msg.trim().slice(0, 120)} »)` : ''));
      });
      const connecte = await page.evaluate(() => { try { return !!JSON.parse(localStorage.getItem('session_client') || 'null')?.access_token; } catch (e) { return false; } });
      if (!connecte) throw new Error('compte créé mais client pas connecté');
      await attendreBoutiqueChargee();
      await attendreEtape(1);
    });

    await etape(res, 'mode', async () => {
      await page.locator('#btnAction').click();
      await attendreEtape(2);
      const retrait = page.locator('#modeRetrait:visible');
      if (await retrait.count()) await retrait.click().catch(() => {});
    });

    await etape(res, 'creneau', async () => {
      await page.locator('#btnAction').click();
      await attendreEtape(3);
      const carte = page.locator('.creneau-card').first();
      await carte.waitFor({ state: 'visible', timeout: DELAI })
        .catch(() => { throw new Echec('avertissement', 'aucun créneau proposé (boutique fermée ces jours-ci ?)'); });
      await carte.click();
      await page.locator('#btnAction:not([disabled])').click({ timeout: DELAI });
      await attendreEtape(4);
    });

    const avecCarte = await page.evaluate(() => (typeof __BIZ__ !== 'undefined' && !!__BIZ__ && !!__BIZ__.empreinte_obligatoire && __BIZ__.abonnement_actif === true));
    await etape(res, 'coordonnees', async () => {
      const prenom = await page.inputValue('#prenom').catch(() => '');
      if (!prenom) await page.fill('#prenom', 'Contrôle');
      if (!(await page.inputValue('#nom').catch(() => ''))) await page.fill('#nom', 'Automatique');
      if (!(await page.inputValue('#email').catch(() => ''))) await page.fill('#email', email);
      await page.fill('#telephone', '0600000000');
      const txt = (await page.locator('#btnTxt').textContent().catch(() => '')) || '';
      if (!/Confirmer la commande/.test(txt)) throw new Error(`bouton final inattendu (« ${txt.trim()} »)`);
      if (!(await page.locator('#cgvCheckbox').count())) throw new Error('case des CGV absente');
    });

    if (avecCarte) {
      await etape(res, 'carte', async () => {
        await page.locator('#stripeForm').waitFor({ state: 'visible', timeout: DELAI }).catch(async () => {
          const t = await page.locator('#stripeLoading').textContent().catch(() => '');
          throw new Error('le champ carte ne s\'affiche pas' + (t ? ` (« ${t.trim()} »)` : ''));
        });
        const cadre = page.locator('#stripe-card-element iframe').first().contentFrame();
        await cadre.locator('input[name="cardnumber"]').click({ timeout: DELAI })
          .catch(() => { throw new Error('impossible de cliquer dans le champ carte (Stripe pas chargé)'); });
        // Carte de test Stripe : jamais envoyée, on vérifie seulement que le champ accepte la saisie.
        await page.keyboard.type('4242424242424242', { delay: 30 });
        await page.keyboard.type('1234', { delay: 30 });
        await page.keyboard.type('123', { delay: 30 });
        await page.waitForFunction(() => typeof stripeCardComplete !== 'undefined' && stripeCardComplete === true, null, { timeout: 10000 })
          .catch(() => { throw new Error('le champ carte n\'accepte pas un numéro complet'); });
      });
    }

    res.ok = true;
    if (erreursJs.length) res.avertissement = 'erreurs JavaScript : ' + erreursJs.slice(0, 3).join(' | ');
  } catch (e) {
    res.ok = false;
    res.etape_ko = e.etape || 'inconnue';
    res.niveau = e.niveau || 'echec';
    res.detail = e.message;
    if (erreursJs.length) res.erreurs_js = erreursJs.slice(0, 5);
    try {
      mkdirSync(CAPTURES, { recursive: true });
      await page.screenshot({ path: `${CAPTURES}/${slug}.png`, fullPage: false });
    } catch (_) {}
  } finally {
    await ctx.close().catch(() => {});
  }
  return res;
}

(async () => {
  const debut = new Date().toISOString();
  const navigateur = await chromium.launch();
  const boutiques = [];
  for (let i = 0; i < BOUTIQUES.length; i++) {
    let r = await controlerBoutique(navigateur, BOUTIQUES[i], i);
    // Une seconde chance en cas de lenteur passagère, pour ne pas réveiller Paul pour rien.
    if (!r.ok && r.niveau !== 'avertissement') {
      await attendre(20000);
      const r2 = await controlerBoutique(navigateur, BOUTIQUES[i], `${i}b`);
      r = { ...r2, premier_essai: { etape_ko: r.etape_ko, detail: r.detail } };
    }
    boutiques.push(r);
    console.log(`${r.ok ? 'OK ' : (r.niveau === 'avertissement' ? 'AVERT.' : 'ÉCHEC')} ${BOUTIQUES[i]}` +
      (r.ok ? '' : ` — étape ${r.etape_ko} : ${r.detail}`));
  }
  await navigateur.close();
  const serveur = process.env.GITHUB_SERVER_URL, depot = process.env.GITHUB_REPOSITORY, run = process.env.GITHUB_RUN_ID;
  const resultat = {
    type: 'resultat_controle',
    ok: boutiques.every((b) => b.ok),
    declencheur: process.env.DECLENCHEUR || process.env.GITHUB_EVENT_NAME || 'manuel',
    debut, fin: new Date().toISOString(),
    run_url: serveur && depot && run ? `${serveur}/${depot}/actions/runs/${run}` : null,
    run_id: RUN,
    base: BASE,
    boutiques,
  };
  writeFileSync(SORTIE, JSON.stringify(resultat, null, 2));
  process.exit(0);
})().catch((e) => {
  writeFileSync(SORTIE, JSON.stringify({ type: 'resultat_controle', ok: false, run_id: RUN, boutiques: [], erreur: String(e && e.message || e).slice(0, 300) }));
  console.error(e);
  process.exit(0);
});
