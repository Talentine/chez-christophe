// stripe-admin — gestes d'administration Stripe faits par Claude pour Paul, sans passer par le tableau de bord.
//
// Accès : en-tête x-surveillance-secret = secret vault 'surveillance_secret' (appel depuis la base via pg_net,
// comme surveillance-auto). Jamais appelée par le site.
//
// Actions (POST { action, ... }) :
//   - 'liberer_empreinte' { commande_id }        → annule le PaymentIntent non capturé (l'argent bloqué est rendu)
//                                                  et passe empreinte_status à 'released'. Ne touche pas au statut.
//   - 'offrir_mois' { commercant_id, mois, essai } → repousse le prochain prélèvement de l'abonnement de `mois` mois
//                                                  (trial_end Stripe, sans prorata) et ajoute `mois` à mois_offerts.
//                                                  essai: true = calcule et renvoie avant/après sans rien changer.
//   - 'comptes_payants'                          → état Stripe Connect des boutiques payantes (charges_enabled,
//                                                  paiements par carte actifs). Lecture seule, pour les contrôles.
import Stripe from 'https://esm.sh/stripe@14.0.0?target=denonext';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import postgres from 'npm:postgres@3';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
  apiVersion: '2023-10-16',
  httpClient: Stripe.createFetchHttpClient(),
});
const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const jour = (ts: number | null | undefined) => (ts ? new Date(ts * 1000).toISOString().slice(0, 10) : null);

function ajouterMois(ts: number, mois: number) {
  const d = new Date(ts * 1000);
  d.setUTCMonth(d.getUTCMonth() + mois);
  return Math.floor(d.getTime() / 1000);
}

async function prochaineFacture(subId: string) {
  try {
    const inv = await stripe.invoices.retrieveUpcoming({ subscription: subId });
    return { date: jour(inv.next_payment_attempt ?? inv.period_end), montant_eur: (inv.amount_due || 0) / 100 };
  } catch (e) {
    return { erreur: (e as Error).message };
  }
}

async function libererEmpreinte({ commande_id }: any) {
  if (!commande_id) return json({ ok: false, raison: 'commande_id manquant' }, 400);
  const { data: cmd } = await supabase
    .from('commandes').select('numero, stripe_payment_intent_id, empreinte_status').eq('id', commande_id).single();
  if (!cmd?.stripe_payment_intent_id) return json({ ok: false, raison: 'commande ou empreinte introuvable' }, 404);
  if (cmd.empreinte_status !== 'pending') return json({ ok: true, deja: cmd.empreinte_status, numero: cmd.numero });
  const pi = await stripe.paymentIntents.retrieve(cmd.stripe_payment_intent_id);
  if (pi.status === 'requires_capture') await stripe.paymentIntents.cancel(pi.id);
  await supabase.from('commandes').update({ empreinte_status: 'released' }).eq('id', commande_id);
  return json({ ok: true, numero: cmd.numero, statut_stripe_avant: pi.status, montant_libere_eur: (pi.amount || 0) / 100 });
}

async function offrirMois({ commercant_id, mois, essai }: any) {
  const n = parseInt(mois, 10);
  if (!commercant_id || !(n >= 1 && n <= 12)) return json({ ok: false, raison: 'commercant_id ou mois (1 à 12) manquant' }, 400);
  const { data: c } = await supabase
    .from('commercants').select('nom_boutique, stripe_subscription_id, mois_offerts').eq('id', commercant_id).single();
  if (!c?.stripe_subscription_id) return json({ ok: false, raison: 'pas d\'abonnement Stripe' }, 404);

  const sub = await stripe.subscriptions.retrieve(c.stripe_subscription_id);
  if (!['trialing', 'active', 'past_due'].includes(sub.status)) {
    return json({ ok: false, raison: `abonnement ${sub.status}` }, 409);
  }
  const base = sub.status === 'trialing' && sub.trial_end ? sub.trial_end : sub.current_period_end;
  const nouvelleFin = ajouterMois(base, n);
  const avant = { statut: sub.status, fin_essai: jour(sub.trial_end), fin_periode: jour(sub.current_period_end), prochaine_facture: await prochaineFacture(sub.id) };

  if (essai === true) return json({ ok: true, essai: true, boutique: c.nom_boutique, avant, prochain_prelevement_apres: jour(nouvelleFin) });

  const maj = await stripe.subscriptions.update(sub.id, {
    trial_end: nouvelleFin,
    proration_behavior: 'none',
    metadata: { ...(sub.metadata || {}), geste_commercial: `${n} mois offert(s) le ${new Date().toISOString().slice(0, 10)}` },
  });
  await supabase.from('commercants').update({ mois_offerts: (c.mois_offerts || 0) + n }).eq('id', commercant_id);
  const apres = { statut: maj.status, fin_essai: jour(maj.trial_end), prochaine_facture: await prochaineFacture(maj.id) };
  return json({ ok: true, boutique: c.nom_boutique, avant, apres, mois_offerts: (c.mois_offerts || 0) + n });
}

async function comptesPayants() {
  const { data: rows } = await supabase
    .from('commercants').select('slug, nom_boutique, stripe_connect_id, empreinte_obligatoire')
    .eq('abonnement_actif', true).is('supprime_at', null).not('stripe_connect_id', 'is', null);
  const res = [];
  for (const r of rows || []) {
    try {
      const a = await stripe.accounts.retrieve(r.stripe_connect_id);
      res.push({
        slug: r.slug, boutique: r.nom_boutique,
        paiements_ok: a.charges_enabled === true && a.capabilities?.card_payments === 'active',
        charges_enabled: a.charges_enabled, carte: a.capabilities?.card_payments ?? null,
        virements_ok: a.payouts_enabled, a_fournir: a.requirements?.currently_due?.length || 0,
        bloque: a.requirements?.disabled_reason || null,
      });
    } catch (e) {
      res.push({ slug: r.slug, boutique: r.nom_boutique, paiements_ok: false, erreur: (e as Error).message });
    }
  }
  return json({ ok: true, comptes: res });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, raison: 'POST uniquement' }, 405);
  const [s] = await sql`select decrypted_secret v from vault.decrypted_secrets where name = 'surveillance_secret'`;
  if (!s?.v || req.headers.get('x-surveillance-secret') !== s.v) return json({ ok: false, raison: 'non autorisé' }, 401);
  try {
    const corps = await req.json().catch(() => ({}));
    if (corps.action === 'liberer_empreinte') return await libererEmpreinte(corps);
    if (corps.action === 'offrir_mois') return await offrirMois(corps);
    if (corps.action === 'comptes_payants') return await comptesPayants();
    return json({ ok: false, raison: 'action inconnue' }, 400);
  } catch (e) {
    console.error('[stripe-admin]', e);
    return json({ ok: false, raison: (e as Error).message }, 500);
  }
});
