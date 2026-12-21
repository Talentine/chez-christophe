// ============================================================
// Edge Function: stripe-empreinte
// Gère le cycle de vie de l'empreinte bancaire
//
// Actions (POST body { action, ... }) :
//   - 'create'     → crée PaymentIntent capture_method=manual
//                    body: { commande_id, montant_cents, email, nom }
//                    return: { client_secret, payment_intent_id, customer_id }
//   - 'finalize'   → bascule le statut de la commande après confirmation carte
//                    body: { commande_id, client_error?, sans_garantie_si_refus? }
//                    return: { ok, statut, sans_garantie? }
//                    (carte refusée + sans_garantie_si_refus → commande gardée SANS empreinte)
//   - 'capture'    → débite l'empreinte (no-show, litige) et clot la commande
//                    body: { commande_id }
//                    return: { ok }
//   - 'release'    → libère l'empreinte (client venu)
//                    body: { commande_id }
//                    return: { ok }
//   - 'auto-release' → libère toutes les empreintes expirées (cron)
//                    return: { released_count }
//   - 'refund'     → rembourse une commande payée en ligne (commande annulée)
//                    body: { commande_id }
//                    return: { ok }
//
// Paiement en ligne à la commande (21/12, Paul, La Belle Bio) : si la boutique a
// business_config.paiement_en_ligne = true ET un compte Stripe Connect actif, 'create'
// débite tout de suite le total estimé (capture automatique, argent versé à la
// boutique) au lieu de poser une empreinte. Le commerçant s'arrange avec le client
// si le poids réel diffère. Sans Connect actif : empreinte classique (jamais d'argent
// encaissé sur le compte de la plateforme). empreinte_status passe à 'paid' / 'refunded'.
//
// Variables d'environnement requises :
//   STRIPE_SECRET_KEY          (sk_test_... ou sk_live_...)
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY  (côté serveur, full access)
// ============================================================

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import Stripe from 'https://esm.sh/stripe@14.0.0?target=denonext';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
  apiVersion: '2023-10-16',
  httpClient: Stripe.createFetchHttpClient(),
});

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Journal des échecs d'empreinte (lu par la surveillance des commandes).
// Ne bloque jamais le flux si l'insert échoue.
async function logEchec(step: string, data: Record<string, unknown>) {
  try { await supabase.from('webhook_debug_logs').insert({ source: 'stripe-empreinte', step, data }); } catch (_) {}
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// ── Auth : résout l'utilisateur réel depuis le JWT (null si clé anon / absent)
async function getAuthUser(req: Request) {
  const h = req.headers.get('Authorization') || '';
  const jwt = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!jwt) return null;
  const { data, error } = await supabase.auth.getUser(jwt);
  if (error || !data?.user) return null;
  return data.user;
}

// ── Ownership : l'utilisateur est-il propriétaire, membre de la boutique (commercant/salarie) ou admin ?
async function ownsCommande(userId: string, commande_id: string): Promise<boolean> {
  if (!commande_id) return false;
  const { data: cmd } = await supabase.from('commandes').select('commercant_id').eq('id', commande_id).single();
  if (!cmd?.commercant_id) return false;
  const { data: owner } = await supabase.from('commercants')
    .select('id').eq('id', cmd.commercant_id).eq('auth_user_id', userId).maybeSingle();
  if (owner) return true;
  const { data: admin } = await supabase.from('roles_utilisateurs')
    .select('user_id').eq('user_id', userId)
    // Admin, ou membre de la boutique (patron, co-gérant, salarié) : le salarié qui
    // remet une commande doit pouvoir libérer l'empreinte du client.
    .or('role.eq.admin,and(commercant_id.eq.' + cmd.commercant_id + ',role.in.(commercant,salarie))')
    .limit(1).maybeSingle();
  return !!admin;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const { action, ...payload } = await req.json();

    // Actions sensibles (débit / libération d'empreinte) : réservées au commerçant
    // propriétaire de la commande. Le cron (auto-release) et le checkout (create) restent ouverts.
    if (action === 'capture' || action === 'release' || action === 'refund') {
      const user = await getAuthUser(req);
      if (!user) return json({ error: 'Authentification requise' }, 401);
      if (!(await ownsCommande(user.id, payload.commande_id))) return json({ error: 'Accès refusé' }, 403);
    }

    if (action === 'create')        return await actionCreate(payload);
    if (action === 'finalize')      return await actionFinalize(payload);
    if (action === 'capture')       return await actionCapture(payload);
    if (action === 'release')       return await actionRelease(payload);
    if (action === 'auto-release')  return await actionAutoRelease();
    if (action === 'refund')        return await actionRefund(payload);

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error('[stripe-empreinte]', e);
    return json({ error: e.message || String(e) }, 500);
  }
});

// ── CREATE ──────────────────────────────────────────────
async function actionCreate({ commande_id, montant_cents, email, nom }: any) {
  montant_cents = Math.round(Number(montant_cents) || 0);
  if (!commande_id || !montant_cents) return json({ error: 'Missing params' }, 400);
  if (montant_cents < 50) return json({ error: 'Montant trop faible (min 0.50€)' }, 400);

  // Récupérer le stripe_connect_id du commerçant + total pour borner l'empreinte
  const { data: cmd } = await supabase
    .from('commandes')
    .select('commercant_id, total_ttc, commercants(stripe_connect_id, stripe_connect_actif, abonnement_actif, business_config, no_show_pct)')
    .eq('id', commande_id)
    .single();

  if (!cmd?.commercant_id) return json({ error: 'Commande introuvable' }, 404);

  // Boutique démo (abonnement non actif) : commandes de test, jamais d'empreinte
  if ((cmd?.commercants as any)?.abonnement_actif !== true) {
    return json({ error: 'Boutique de démonstration : aucune empreinte bancaire' }, 409);
  }

  // Garde-fou : on ne pré-autorise jamais plus que le total du panier
  const maxCents = Math.round(Number(cmd.total_ttc || 0) * 100);
  if (maxCents > 0 && montant_cents > maxCents) return json({ error: 'Montant empreinte invalide' }, 400);

  const connectId = (cmd?.commercants as any)?.stripe_connect_id;
  const connectActif = (cmd?.commercants as any)?.stripe_connect_actif;

  // Paiement en ligne : seulement si l'argent peut aller directement à la boutique.
  const paiementEnLigne = (cmd?.commercants as any)?.business_config?.paiement_en_ligne === true
    && !!connectId && connectActif === true;
  if (paiementEnLigne) {
    // Toujours le total RECALCULÉ par le serveur, jamais le montant envoyé par le navigateur.
    montant_cents = maxCents;
  } else if ((cmd?.commercants as any)?.business_config?.paiement_en_ligne === true) {
    // Boutique réglée en paiement en ligne mais sans compte Connect actif : le panier a
    // envoyé le total complet, on repasse au pourcentage d'empreinte habituel.
    const pct = Number((cmd?.commercants as any)?.no_show_pct) || 75;
    montant_cents = Math.round(maxCents * pct / 100);
  }
  if (montant_cents < 50) return json({ error: 'Montant trop faible (min 0.50€)' }, 400);

  // Find or create Stripe customer — TOUJOURS sur le compte plateforme.
  // Le PaymentIntent est une "destination charge" créée sur la plateforme
  // (on_behalf_of + transfer_data) : le customer doit donc exister sur la
  // plateforme. Avant, avec Connect actif, le customer était créé sur le compte
  // connecté → Stripe répondait "No such customer" et toutes les commandes
  // étaient annulées.
  const existing = email ? await stripe.customers.list({ email, limit: 1 }) : { data: [] as any[] };
  const customer = existing.data[0] ?? await stripe.customers.create({ email, name: nom });

  // PaymentIntent with manual capture
  // Si le commerçant a un compte Connect actif → on_behalf_of pour router les fonds
  const intentParams: any = {
    amount: montant_cents,
    currency: 'eur',
    customer: customer.id,
    capture_method: paiementEnLigne ? 'automatic' : 'manual',
    automatic_payment_methods: { enabled: true },
    // 17/12 (Paul, Pantalacci) : toujours demander la validation 3D Secure à la banque du client
    // (code ou appli bancaire). Un paiement authentifié par sa banque est bien moins souvent bloqué
    // par l'anti-fraude de Stripe (Radar gratuit : blocage automatique au-dessus du score 75), et
    // la responsabilité en cas de fraude passe à la banque. Paul : « le code 3D Secure, mais ne
    // refuse pas si la cliente veut payer ». Stripe.js (confirmCardPayment) affiche la fenêtre 3DS.
    payment_method_options: { card: { request_three_d_secure: 'any' } },
    metadata: { commande_id: String(commande_id) },
    description: paiementEnLigne ? `Paiement commande ${commande_id}` : `Empreinte commande ${commande_id}`,
  };

  if (connectId && connectActif) {
    intentParams.on_behalf_of = connectId;
    intentParams.transfer_data = { destination: connectId };
    // 0% commission — application_fee_amount non défini
  }

  const intent = await stripe.paymentIntents.create(intentParams);

  // Save on commande
  await supabase.from('commandes').update({
    stripe_payment_intent_id: intent.id,
    stripe_customer_id: customer.id,
    empreinte_montant_cents: montant_cents,
    empreinte_status: 'pending',
  }).eq('id', commande_id);

  return json({
    client_secret: intent.client_secret,
    payment_intent_id: intent.id,
    customer_id: customer.id,
    mode: paiementEnLigne ? 'paiement' : 'empreinte',
    montant_cents,
  });
}

// ── FINALIZE ───────────────────────────────────────────
// Appelé par le panier après la confirmation de la carte côté navigateur.
// Bascule le statut de la commande d'après le VRAI statut du PaymentIntent
// (le PATCH commandes en anon est bloqué par RLS owner-only).
// Refus de carte « corrigeable » par le client (faute de frappe) : on le laisse réessayer.
const ERREURS_SAISIE = ['incorrect_cvc', 'invalid_cvc', 'incorrect_number', 'invalid_number', 'invalid_expiry_month', 'invalid_expiry_year', 'incomplete_number', 'incomplete_cvc', 'incomplete_expiry'];

async function actionFinalize({ commande_id, client_error, sans_garantie_si_refus }: any) {
  if (!commande_id) return json({ error: 'Missing commande_id' }, 400);
  // Message d'erreur affiché au client par Stripe.js (texte libre, borné)
  const msgClient = typeof client_error === 'string' ? client_error.slice(0, 500) : null;
  const { data: cmd, error } = await supabase
    .from('commandes').select('numero, stripe_payment_intent_id, statut, empreinte_status').eq('id', commande_id).single();
  if (error || !cmd) return json({ error: 'Commande introuvable' }, 404);

  // Idempotent : n'agir que sur une commande encore en attente d'empreinte
  if (cmd.statut !== 'empreinte_pending') {
    return json({ ok: cmd.statut !== 'annulee', statut: cmd.statut, skipped: true });
  }

  // Aucune empreinte enregistrée = actionCreate a échoué (montant sous le
  // minimum Stripe, carte refusée avant PaymentIntent, appel interrompu...).
  // Sans ce cas, la commande restait en 'empreinte_pending' et s'affichait
  // dans le dashboard du commerçant comme une commande à préparer.
  if (!cmd.stripe_payment_intent_id) {
    await supabase.from('commandes').update({
      statut: 'annulee',
      empreinte_status: 'failed',
      annulee_le: new Date().toISOString(),
    }).eq('id', commande_id);
    await logEchec('empreinte_echec', {
      commande_id, numero: cmd.numero, raison: 'empreinte jamais créée', message_client: msgClient,
    });
    return json({ ok: false, statut: 'annulee', raison: 'empreinte jamais créée' });
  }

  const pi = await stripe.paymentIntents.retrieve(cmd.stripe_payment_intent_id);

  if (pi.status === 'requires_capture') {
    await supabase.from('commandes').update({
      statut: 'nouvelle',
      empreinte_status: 'pending',
    }).eq('id', commande_id);
    return json({ ok: true, statut: 'nouvelle' });
  }

  // Paiement en ligne : le total est déjà débité (capture automatique).
  if (pi.status === 'succeeded') {
    await supabase.from('commandes').update({
      statut: 'nouvelle',
      empreinte_status: 'paid',
      empreinte_capturee_at: new Date().toISOString(),
    }).eq('id', commande_id);
    return json({ ok: true, statut: 'nouvelle', paye: true });
  }

  // 17/12 (choix de Paul : « La laisser passer, sans garantie ») : quand la banque ou Stripe refuse
  // la carte malgré le 3D Secure, la commande passe quand même, SANS empreinte. Le commerçant la voit
  // marquée « sans empreinte, appelez le client pour confirmer », le client est prévenu à l'écran et
  // par SMS, Paul reçoit une alerte (erreurs_parcours → alerte-parcours). Les fautes de frappe
  // (CVC, numéro) restent des erreurs : le client corrige et réessaie.
  const lpe0: any = pi.last_payment_error || null;
  const refusCarte = !!lpe0 && (lpe0.type === 'card_error' || lpe0.code === 'payment_intent_authentication_failure')
    && !ERREURS_SAISIE.includes(String(lpe0.code || ''));
  if (sans_garantie_si_refus === true && refusCarte && ['requires_payment_method', 'canceled'].includes(pi.status)) {
    if (pi.status !== 'canceled') { try { await stripe.paymentIntents.cancel(pi.id); } catch (_) { /* déjà annulé */ } }
    const { data: info } = await supabase.from('commandes')
      .select('commercant_id, total_ttc, date_retrait, note_interne').eq('id', commande_id).single();
    let bloqueStripe = lpe0.decline_code === 'fraudulent';
    try {
      const chargeId = typeof pi.latest_charge === 'string' ? pi.latest_charge : (pi.latest_charge as any)?.id;
      if (chargeId) bloqueStripe = bloqueStripe || (await stripe.charges.retrieve(chargeId)).outcome?.type === 'blocked';
    } catch (_) { /* détail seulement */ }
    const raison = bloqueStripe ? 'bloquée par l\'anti-fraude Stripe'
      : (lpe0.code === 'payment_intent_authentication_failure' ? 'code 3D Secure non validé' : 'refusée par la banque');
    const note = `⚠️ Carte ${raison} : commande SANS empreinte. Appelez le client pour confirmer.`;
    await supabase.from('commandes').update({
      statut: 'nouvelle',
      empreinte_status: 'sans_garantie',
      note_interne: info?.note_interne ? `${note} · ${info.note_interne}` : note,
    }).eq('id', commande_id);
    await logEchec('empreinte_sans_garantie', {
      commande_id, numero: cmd.numero, payment_intent: pi.id, pi_status: pi.status, message_client: msgClient,
      stripe_code: lpe0.code ?? null, stripe_decline_code: lpe0.decline_code ?? null, stripe_message: lpe0.message ?? null,
    });
    // Alerte à Paul (SMS + mail) par la même voie que les erreurs vues par les clients.
    try {
      const retrait = info?.date_retrait
        ? new Date(info.date_retrait).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '?';
      await supabase.from('erreurs_parcours').insert({
        commercant_id: info?.commercant_id ?? null,
        etape: 'paiement_sans_garantie',
        gravite: 'systeme',
        message: `Commande ${cmd.numero} (${Number(info?.total_ttc || 0).toFixed(2).replace('.', ',')} €, retrait ${retrait}) passée sans garantie : carte ${raison} (${lpe0.decline_code || lpe0.code}).`.slice(0, 300),
        page: 'stripe-empreinte/finalize',
      });
    } catch (_) { /* l'alerte ne doit jamais bloquer la commande */ }
    return json({ ok: true, statut: 'nouvelle', sans_garantie: true });
  }

  // Tout autre statut = empreinte non autorisée → on annule la commande
  await supabase.from('commandes').update({
    statut: 'annulee',
    empreinte_status: 'failed',
    annulee_le: new Date().toISOString(),
  }).eq('id', commande_id);
  const lpe: any = pi.last_payment_error || null;
  await logEchec('empreinte_echec', {
    commande_id, numero: cmd.numero, payment_intent: pi.id, pi_status: pi.status,
    message_client: msgClient,
    stripe_code: lpe?.code ?? null,
    stripe_decline_code: lpe?.decline_code ?? null,
    stripe_message: lpe?.message ?? null,
  });
  return json({ ok: false, statut: 'annulee', pi_status: pi.status });
}

// ── CAPTURE (no-show, litige) ──────────────────────────────
// Le débit clot la commande : le client ne s'est pas présenté, il n'y a plus
// rien à préparer. Sans le passage en 'terminee', elle restait affichée comme
// commande à traiter dans le dashboard du commerçant.
async function actionCapture({ commande_id }: any) {
  const { data: cmd, error } = await supabase
    .from('commandes').select('stripe_payment_intent_id, empreinte_status').eq('id', commande_id).single();
  if (error || !cmd?.stripe_payment_intent_id) return json({ error: 'Commande introuvable' }, 404);
  if (cmd.empreinte_status !== 'pending') return json({ error: `Empreinte état: ${cmd.empreinte_status}` }, 400);

  await stripe.paymentIntents.capture(cmd.stripe_payment_intent_id);

  await supabase.from('commandes').update({
    statut: 'terminee',
    empreinte_status: 'captured',
    empreinte_capturee_at: new Date().toISOString(),
  }).eq('id', commande_id);

  return json({ ok: true });
}

// ── RELEASE (client venu, ou manuel) ─────────────────────────
async function actionRelease({ commande_id }: any) {
  const { data: cmd, error } = await supabase
    .from('commandes').select('stripe_payment_intent_id, empreinte_status').eq('id', commande_id).single();
  if (error || !cmd?.stripe_payment_intent_id) return json({ error: 'Commande introuvable' }, 404);
  if (cmd.empreinte_status !== 'pending') return json({ ok: true, skipped: true });

  await stripe.paymentIntents.cancel(cmd.stripe_payment_intent_id);

  await supabase.from('commandes').update({
    empreinte_status: 'released',
  }).eq('id', commande_id);

  return json({ ok: true });
}

// ── REFUND (commande payée en ligne puis annulée) ──────────
// Rembourse tout le montant payé. Avec Connect, le virement à la boutique est
// repris (reverse_transfer) : la plateforme n'avance jamais l'argent.
async function actionRefund({ commande_id }: any) {
  const { data: cmd, error } = await supabase
    .from('commandes').select('stripe_payment_intent_id, empreinte_status').eq('id', commande_id).single();
  if (error || !cmd?.stripe_payment_intent_id) return json({ error: 'Commande introuvable' }, 404);
  if (cmd.empreinte_status === 'refunded') return json({ ok: true, skipped: true });
  if (cmd.empreinte_status !== 'paid') return json({ error: `Paiement état: ${cmd.empreinte_status}` }, 400);

  const pi = await stripe.paymentIntents.retrieve(cmd.stripe_payment_intent_id);
  await stripe.refunds.create({
    payment_intent: pi.id,
    ...(pi.transfer_data?.destination ? { reverse_transfer: true } : {}),
  });

  await supabase.from('commandes').update({
    empreinte_status: 'refunded',
  }).eq('id', commande_id);

  return json({ ok: true });
}

// ── AUTO-RELEASE (cron — toutes les commandes expirées) ────
async function actionAutoRelease() {
  const { data: rows } = await supabase
    .from('commandes_empreintes_a_liberer')
    .select('id, stripe_payment_intent_id');

  let released = 0;
  for (const r of rows || []) {
    try {
      await stripe.paymentIntents.cancel(r.stripe_payment_intent_id);
      await supabase.from('commandes').update({ empreinte_status: 'released' }).eq('id', r.id);
      released++;
    } catch (e) {
      console.error('auto-release fail', r.id, e.message);
    }
  }

  return json({ released_count: released });
}
