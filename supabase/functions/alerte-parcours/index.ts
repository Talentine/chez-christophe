// alerte-parcours — prévient Paul (SMS + e-mail, sans IA) dès que le parcours de commande casse.
//
// Appels :
//   - depuis la base (en-tête x-surveillance-secret = secret vault 'surveillance_secret') :
//       { type: 'erreur_client', erreur_id }  ← trigger zz_alerte_erreur_parcours (un client a vu une erreur)
//       { type: 'veille' }                    ← cron 'veille-parcours' chaque matin : le robot a-t-il tourné ?
//                                               les comptes Stripe encaissent-ils ? + mail récapitulatif
//                                               (robot absent : mail seul si les pages répondent, SMS si panne)
//       { type: 'test' }                      ← vérifie que le SMS et le mail arrivent
//   - depuis GitHub Actions (en-tête x-github-oidc = jeton OIDC du workflow controle-parcours.yml du dépôt) :
//       { type: 'resultat_controle', ok, boutiques: [...], run_url, ... }  ← robot client (scripts/controle-parcours)
//     → enregistré dans controles_parcours, comptes de test supprimés, SMS si une boutique ne passe plus,
//       SMS « rétabli » quand ça repasse.
import postgres from 'npm:postgres@3';
import Stripe from 'https://esm.sh/stripe@14.0.0?target=denonext';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });
const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2023-10-16', httpClient: Stripe.createFetchHttpClient() });
const GITHUB_JWKS = createRemoteJWKSet(new URL('https://token.actions.githubusercontent.com/.well-known/jwks'));
const DEPOT = 'talentine/chez-christophe';
const AUDIENCE = 'marcheo-controle-parcours';
const EMAIL_TEST = 'controle-auto+%@xn--marcho-fva.fr';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const heureParis = (d = new Date()) =>
  d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const ETAPES: Record<string, string> = {
  boutique: 'ouverture de la boutique', ajout_panier: 'ajout au panier', panier: 'page panier',
  creation_compte: 'création du compte', mode: 'choix retrait/livraison', creneau: 'choix du créneau',
  coordonnees: 'coordonnées', carte: 'champ carte bancaire', connexion: 'connexion au compte',
  inscription: 'création du compte', carte_chargement: 'chargement du champ carte',
  carte_incomplete: 'saisie de la carte', carte_verification: 'vérification de la carte',
  commande_creation: 'enregistrement de la commande', commande: 'validation de la commande',
  paiement: 'paiement (empreinte)', script: 'bug dans la page',
  paiement_sans_garantie: 'carte refusée, commande passée sans garantie',
};
const etapeLisible = (e: string) => ETAPES[e] || e;

async function envoyerSms(texte: string) {
  const [reg] = await sql`select valeur->>'numero' n from surveillance.reglages where cle = 'tel_alerte'`;
  const sid = Deno.env.get('TWILIO_ACCOUNT_SID'), tok = Deno.env.get('TWILIO_AUTH_TOKEN'), from = Deno.env.get('TWILIO_PHONE_NUMBER');
  if (!reg?.n || !sid || !tok || !from) return 'sms non configuré';
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(`${sid}:${tok}`), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: reg.n, From: from, Body: texte.slice(0, 480) }),
  });
  return r.ok ? 'sms envoyé' : `sms refusé (${r.status})`;
}

async function envoyerEmail(sujet: string, texte: string) {
  const cle = Deno.env.get('RESEND_API_KEY'), from = Deno.env.get('RESEND_FROM');
  const to = Deno.env.get('RELANCES_EQUIPE_EMAIL') || 'marcheo.contact@gmail.com';
  if (!cle || !from) return 'e-mail non configuré';
  const html = `<div style="font:15px/1.5 system-ui;white-space:pre-wrap">${texte.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!))}</div><p style="color:#888;font:12px system-ui">Contrôle du parcours de commande Marchéo (automatique, sans IA)</p>`;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject: sujet.slice(0, 120), html }),
  });
  return r.ok ? 'e-mail envoyé' : `e-mail refusé (${r.status})`;
}

// ── Un client a vu une erreur dans une boutique payante ─────────────────────
async function erreurClient(erreurId: string) {
  const [e] = await sql`
    select e.*, c.nom_boutique, c.slug as slug_boutique, c.telephone
      from public.erreurs_parcours e left join public.commercants c on c.id = e.commercant_id
     where e.id = ${erreurId}`;
  if (!e) return json({ ok: false, raison: 'erreur introuvable' }, 404);
  const [{ n }] = await sql`
    select count(*)::int n from public.erreurs_parcours
     where commercant_id = ${e.commercant_id} and not controle and created_at > now() - interval '30 minutes'`;
  const quoi = e.gravite === 'client'
    ? `plusieurs clients bloqués à l'étape « ${etapeLisible(e.etape)} » (${n} fois en 30 min, sans doute un bug)`
    : `un client a eu une erreur à l'étape « ${etapeLisible(e.etape)} »`;
  const sms = e.etape === 'paiement_sans_garantie'
    // Choix de Paul (17/12) : la commande passe sans empreinte quand la carte est refusée.
    ? `Marchéo IMPORTANT ${heureParis()} : chez ${e.nom_boutique || e.slug_boutique}, ${String(e.message || '').slice(0, 220)} La boutique doit appeler le client pour confirmer.`
    : `Marchéo URGENT ${heureParis()} : chez ${e.nom_boutique || e.slug_boutique}, ${quoi}. Message vu : « ${String(e.message || '').slice(0, 140)} ». Commande peut-être perdue : regarde vite.`;
  const mail = [
    `Boutique : ${e.nom_boutique || '?'} (${e.slug_boutique || '?'}) · tél. boutique ${e.telephone || '?'}`,
    `Étape : ${etapeLisible(e.etape)} (${e.etape}) · gravité : ${e.gravite}`,
    `Message vu par le client : ${e.message || '(vide)'}`,
    `Page : ${e.page || '?'}`,
    `Appareil : ${e.appareil || '?'}`,
    `Erreurs sur cette boutique ces 30 dernières minutes : ${n}`,
    `Heure : ${heureParis(new Date(e.created_at))}`,
    '',
    e.etape === 'paiement_sans_garantie'
      ? 'Rien n\'a été prélevé ni bloqué sur la carte. La commande est dans l\'appli du commerçant avec la mention « SANS empreinte : appelez le client ». Chaque commande de ce type est signalée (5 SMS max par heure et par boutique).'
      : 'Les erreurs suivantes de cette boutique pendant 30 min sont enregistrées sans nouveau SMS (table erreurs_parcours).',
  ].join('\n');
  const r1 = await envoyerSms(sms);
  const r2 = await envoyerEmail(e.etape === 'paiement_sans_garantie'
    ? `Commande sans garantie chez ${e.nom_boutique || e.slug_boutique} : la boutique doit appeler le client`
    : `URGENT : erreur de commande chez ${e.nom_boutique || e.slug_boutique}`, mail);
  await sql`update public.erreurs_parcours set alerte = ${`${r1} · ${r2}`} where id = ${erreurId}`;
  return json({ ok: true, sms: r1, email: r2 });
}

// ── Résultat du robot GitHub ────────────────────────────────────────────────
async function resultatControle(corps: any, declencheurJeton: string) {
  const boutiques: any[] = Array.isArray(corps.boutiques) ? corps.boutiques.slice(0, 10) : [];
  const echecs = boutiques.filter((b) => !b.ok && b.niveau !== 'avertissement');
  const avertissements = boutiques.filter((b) => !b.ok && b.niveau === 'avertissement');
  const plante = !boutiques.length; // le robot n'a rien pu contrôler
  const ok = !plante && echecs.length === 0;

  // Comptes clients de test : supprimés tout de suite (jamais de commande passée avec).
  const supprimes = await sql.begin(async (tx) => {
    const c = await tx`delete from public.clients where email like ${EMAIL_TEST}`;
    const u = await tx`delete from auth.users where email like ${EMAIL_TEST}`;
    return { clients: c.count, comptes: u.count };
  });

  const [precedent] = await sql`select ok from public.controles_parcours order by created_at desc limit 1`;
  const [ligne] = await sql`
    insert into public.controles_parcours (ok, declencheur, run_url, run_id, details)
    values (${ok}, ${String(corps.declencheur || declencheurJeton).slice(0, 40)}, ${corps.run_url || null},
            ${String(corps.run_id || '').slice(0, 40)}, ${sql.json({ boutiques, erreur: corps.erreur || null, supprimes })})
    returning id`;

  let alerte = null;
  if (!ok) {
    const lignes = plante
      ? [`le robot n'a pas pu faire le parcours (${String(corps.erreur || 'raison inconnue').slice(0, 120)})`]
      : echecs.map((b) => `${b.slug} bloqué à « ${etapeLisible(b.etape_ko)} » : ${String(b.detail || '').slice(0, 120)}`);
    const sms = `Marchéo URGENT ${heureParis()} : le contrôle automatique du parcours client échoue. ${lignes.join(' / ')}. Un client ne peut sans doute pas commander.`;
    const mail = [
      'Le robot a fait le parcours d\'un client (boutique → panier → compte → créneau → carte) et a été bloqué :',
      '', ...lignes.map((l) => '• ' + l), '',
      `Déclencheur : ${corps.declencheur || declencheurJeton} · ${corps.run_url || ''}`,
      '', JSON.stringify(boutiques, null, 2).slice(0, 6000),
    ].join('\n');
    alerte = `${await envoyerSms(sms)} · ${await envoyerEmail('URGENT : le parcours de commande ne passe plus', mail)}`;
  } else if (precedent && precedent.ok === false) {
    alerte = await envoyerSms(`Marchéo ${heureParis()} : c'est rétabli, le parcours client repasse sur ${boutiques.map((b) => b.slug).join(' et ')}.`);
  }
  if (avertissements.length) {
    const r = await envoyerEmail('À vérifier : contrôle du parcours client',
      avertissements.map((b) => `• ${b.slug} : ${b.detail}`).join('\n') + `\n\n${corps.run_url || ''}`);
    alerte = [alerte, r].filter(Boolean).join(' · ');
  }
  if (alerte) await sql`update public.controles_parcours set alerte = ${alerte} where id = ${ligne.id}`;
  return json({ ok: true, controle_ok: ok, alerte, supprimes });
}

// ── Veille du matin ─────────────────────────────────────────────────────────
async function veille(essai: boolean) {
  const problemes: string[] = []; // → SMS + mail « URGENT »
  const infos: string[] = [];      // → mail seulement
  const [robot] = await sql`
    select ok, created_at, details, run_url from public.controles_parcours
     where created_at > now() - interval '3 hours' order by created_at desc limit 1`;
  const payantes = await sql`
    select slug, nom_boutique, stripe_connect_id from public.commercants
     where abonnement_actif and supprime_at is null and stripe_connect_id is not null order by slug`;

  if (!robot) {
    // 18/12 : GitHub n'a pas lancé le passage programmé. Sans robot, on vérifie au moins que les pages
    // boutique et panier répondent, pour dire à Paul si le site lui-même a un souci.
    const pages: string[] = [];
    for (const b of payantes) {
      for (const chemin of [`/${b.slug}`, `/${b.slug}/panier`]) {
        try {
          const r = await fetch(`https://xn--marcho-fva.fr${chemin}`, {
            headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
            signal: AbortSignal.timeout(10000),
          });
          if (!r.ok) pages.push(`${chemin} en erreur (${r.status})`);
        } catch (_) {
          pages.push(`${chemin} ne répond pas`);
        }
      }
    }
    // Choix de Paul 18/12 (« Garder GitHub, SMS si panne ») : robot absent mais pages OK → mail seulement ;
    // SMS uniquement si une page boutique ou panier est en panne.
    if (pages.length) problemes.push(`pages en panne : ${pages.join(', ')} (le robot du matin n'a pas tourné, GitHub ne l'a pas lancé)`);
    else infos.push('le robot du matin n\'a pas tourné (GitHub ne l\'a pas lancé) ; les pages boutique et panier répondent bien');
  } else if (!robot.ok) problemes.push('le dernier contrôle du parcours client a échoué (SMS déjà envoyé)');
  const comptes: string[] = [];
  for (const b of payantes) {
    try {
      const a = await stripe.accounts.retrieve(b.stripe_connect_id);
      const okCompte = a.charges_enabled === true && a.capabilities?.card_payments === 'active';
      comptes.push(`${b.nom_boutique} : ${okCompte ? 'encaissement OK' : 'NE PEUT PLUS ENCAISSER'}${a.payouts_enabled ? '' : ', virements bloqués'}`);
      if (!okCompte) problemes.push(`le compte Stripe de ${b.nom_boutique} ne peut plus encaisser (${a.requirements?.disabled_reason || 'raison inconnue'})`);
    } catch (e) {
      comptes.push(`${b.nom_boutique} : Stripe injoignable`);
    }
  }

  const [cmd] = await sql`
    select count(*) filter (where c.statut <> 'annulee')::int ok,
           count(*) filter (where c.statut = 'annulee' and c.empreinte_status = 'failed')::int ratees,
           count(*) filter (where c.empreinte_status = 'sans_garantie')::int sans_garantie
      from public.commandes c join public.commercants m on m.id = c.commercant_id
     where m.abonnement_actif and c.created_at > now() - interval '24 hours'`;
  const [err] = await sql`
    select count(*)::int n from public.erreurs_parcours e join public.commercants m on m.id = e.commercant_id
     where m.abonnement_actif and not e.controle and e.created_at > now() - interval '24 hours'`;

  const resume = [
    problemes.length ? `⚠️ À regarder :\n${problemes.map((p) => '• ' + p).join('\n')}\n` : (infos.length ? '✅ Pas de panne ce matin.\n' : '✅ Tout est bon ce matin.\n'),
    ...(infos.length ? [`ℹ️ À savoir :\n${infos.map((p) => '• ' + p).join('\n')}\n`] : []),
    `Robot client : ${robot ? `${robot.ok ? 'parcours OK' : 'ÉCHEC'} (${heureParis(new Date(robot.created_at))})` : 'pas de résultat'}`,
    ...(robot?.details?.boutiques || []).map((b: any) => `  • ${b.slug} : ${b.ok ? 'OK jusqu\'au champ carte' : `bloqué à « ${etapeLisible(b.etape_ko)} »`}`),
    `Stripe :\n${comptes.map((c) => '  • ' + c).join('\n') || '  • aucune boutique payante'}`,
    `Dernières 24 h (boutiques payantes) : ${cmd.ok} commande(s) passée(s) dont ${cmd.sans_garantie} sans garantie (carte refusée), ${cmd.ratees} ratée(s) au paiement, ${err.n} erreur(s) vue(s) par des clients.`,
  ].join('\n');

  if (essai) return json({ ok: true, essai: true, problemes, infos, resume });
  let sms = null;
  if (problemes.length) sms = await envoyerSms(`Marchéo URGENT ${heureParis()} : ${problemes.join(' ; ')}.`);
  const sujet = problemes.length ? 'URGENT : contrôle du matin des commandes'
    : infos.length ? 'Contrôle du matin : pas de panne (robot non lancé par GitHub)'
    : 'Contrôle du matin : commandes et paiement OK';
  const mail = await envoyerEmail(sujet, resume);
  return json({ ok: true, problemes, infos, sms, mail });
}

// ── Accès ───────────────────────────────────────────────────────────────────
async function jetonGithubValide(req: Request): Promise<string | null> {
  const jeton = req.headers.get('x-github-oidc');
  if (!jeton) return null;
  try {
    const { payload } = await jwtVerify(jeton, GITHUB_JWKS, { issuer: 'https://token.actions.githubusercontent.com', audience: AUDIENCE });
    const depot = String(payload.repository || '').toLowerCase();
    const wf = String(payload.workflow_ref || '').toLowerCase();
    if (depot !== DEPOT || !wf.startsWith(`${DEPOT}/.github/workflows/controle-parcours.yml@`)) return null;
    return String(payload.event_name || 'github');
  } catch (_) {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, raison: 'POST uniquement' }, 405);
  const corps = await req.json().catch(() => ({}));
  try {
    const evenementGithub = await jetonGithubValide(req);
    if (evenementGithub) {
      if (corps.type !== 'resultat_controle') return json({ ok: false, raison: 'type attendu : resultat_controle' }, 400);
      return await resultatControle(corps, evenementGithub);
    }
    const [s] = await sql`select decrypted_secret v from vault.decrypted_secrets where name = 'surveillance_secret'`;
    if (!s?.v || req.headers.get('x-surveillance-secret') !== s.v) return json({ ok: false, raison: 'non autorisé' }, 401);
    if (corps.type === 'erreur_client') return await erreurClient(String(corps.erreur_id || ''));
    if (corps.type === 'veille') return await veille(corps.essai === true);
    if (corps.type === 'test') {
      const t = 'Test Marchéo : les alertes « commande bloquée » arriveront sur ce numéro. Rien à faire.';
      return json({ sms: await envoyerSms(t), email: await envoyerEmail('Test : alertes commande bloquée', t) });
    }
    return json({ ok: false, raison: 'type inconnu' }, 400);
  } catch (e) {
    console.error('[alerte-parcours]', e);
    return json({ ok: false, raison: (e as Error).message }, 500);
  }
});
