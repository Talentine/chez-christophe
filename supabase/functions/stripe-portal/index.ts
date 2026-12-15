// ============================================================
// Edge Function: stripe-portal
//
// Crée une session Stripe Customer Portal pour qu'un commerçant puisse :
//   - Mettre à jour son moyen de paiement
//   - Voir ses factures
//   - Résilier son abonnement
//
// Le portail est entièrement géré par Stripe (page hostée).
// La résiliation déclenche customer.subscription.deleted, géré par
// l'edge function stripe-setup-fee/webhook.
//
// Configuration prérequise dans Stripe :
//   1. Activer le Customer Portal sur :
//      https://dashboard.stripe.com/test/settings/billing/portal
//   2. Activer "Cancel subscriptions" dans les options
//
// POST body : { commercant_id, return_url? }
// Return    : { url } → rediriger le commerçant vers cette URL
//
// Variables d'env :
//   STRIPE_SECRET_KEY
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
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
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// ── Contrôle d'accès : seul le propriétaire de la boutique, un rôle autorisé
//    sur cette boutique, un admin ou un appel serveur (service role) passe. ──
async function verifierAcces(req: Request, commercant_id: string, roles: string[]) {
  if (!/^[0-9a-f-]{36}$/i.test(String(commercant_id))) return { ok: false, status: 400, error: 'commercant_id invalide' };
  const h = req.headers.get('Authorization') || '';
  const jwt = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!jwt) return { ok: false, status: 401, error: 'Authentification requise' };
  if (jwt === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return { ok: true };
  const { data, error } = await supabase.auth.getUser(jwt);
  const user = error ? null : data?.user;
  if (!user) return { ok: false, status: 401, error: 'Session invalide ou expirée' };
  const { data: proprio } = await supabase.from('commercants').select('id')
    .eq('id', commercant_id).eq('auth_user_id', user.id).maybeSingle();
  if (proprio) return { ok: true };
  const { data: role } = await supabase.from('roles_utilisateurs').select('user_id').eq('user_id', user.id)
    .or('role.eq.admin,and(commercant_id.eq.' + commercant_id + ',role.in.(' + roles.join(',') + '))')
    .limit(1).maybeSingle();
  return role ? { ok: true } : { ok: false, status: 403, error: 'Accès refusé' };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

  try {
    const body = await req.json();
    const { commercant_id, return_url } = body || {};
    if (!commercant_id) return json({ error: 'commercant_id requis' }, 400);
    const acces = await verifierAcces(req, commercant_id, ['commercant']);
    if (!acces.ok) return json({ error: acces.error }, acces.status);

    const { data: commercant, error: errC } = await supabase
      .from('commercants')
      .select('id, slug, nom_boutique, email, stripe_customer_id, abonnement_actif')
      .eq('id', commercant_id).single();
    if (errC || !commercant) return json({ error: 'Commerçant introuvable' }, 404);
    if (!commercant.stripe_customer_id) {
      return json({ error: 'Aucun customer Stripe lié à ce compte. Souscris d\'abord à une offre.' }, 400);
    }

    const session = await stripe.billingPortal.sessions.create({
      customer: commercant.stripe_customer_id,
      return_url: return_url || 'https://www.xn--marcho-fva.fr/app-commercant.html',
    });

    return json({ url: session.url });
  } catch (e: any) {
    console.error('[stripe-portal] error:', e);
    return json({ error: e.message || 'Erreur serveur' }, 500);
  }
});
