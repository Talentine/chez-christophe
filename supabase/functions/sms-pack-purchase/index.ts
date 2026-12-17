// Edge Function — sms-pack-purchase v3 (17/12/2026, audit de sécurité)
// Coût Twilio ~0.07€/SMS → marges minimales :
//   100 SMS → 15€ (marge 8€)
//   500 SMS → 60€ (marge 25€)
//  1000 SMS → 110€ (marge 40€)
// v3 : la page de paiement ne préremplit l'e-mail et le client Stripe du commerçant que si l'appel
// vient d'un membre connecté de la boutique (ou de l'admin) ; l'adresse de retour est limitée à Marchéo.
// Un appel sans connexion (anciennes pages encore en cache) fonctionne toujours, mais sans ces informations.

import Stripe from 'https://esm.sh/stripe@14.21.0?target=denonext'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, stripe-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const PACKS = {
  pack_100:  { sms: 100,  prix_cents: 1500,  nom: '100 SMS' },   // 15€ · 0,15€/SMS
  pack_500:  { sms: 500,  prix_cents: 6000,  nom: '500 SMS' },   // 60€ · 0,12€/SMS
  pack_1000: { sms: 1000, prix_cents: 11000, nom: '1000 SMS' },  // 110€ · 0,11€/SMS
}

const RETOUR_DEFAUT = 'https://www.xn--marcho-fva.fr/app-commercant.html'
const HOTES = ['marcheo.fr', 'www.marcheo.fr', 'xn--marcho-fva.fr', 'www.xn--marcho-fva.fr']
function adresseRetour(v: unknown): string {
  try {
    const u = new URL(String(v || ''))
    const hoteOk = HOTES.includes(u.hostname) || /-paulpromerieult-6491s-projects\.vercel\.app$/.test(u.hostname)
    if (u.protocol === 'https:' && hoteOk) return u.origin + u.pathname
  } catch (_) { /* valeur par défaut */ }
  return RETOUR_DEFAUT
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2024-04-10' })
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  const url = new URL(req.url)

  // ── WEBHOOK Stripe → crédite le quota après paiement réussi
  if (url.pathname.endsWith('/webhook')) {
    const sig = req.headers.get('stripe-signature') || ''
    const body = await req.text()
    const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET_SMS') || ''
    let event: any
    try {
      event = await stripe.webhooks.constructEventAsync(body, sig, secret)
    } catch (err) {
      return json({ error: 'Webhook signature invalide' }, 400)
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object
      const meta = session.metadata || {}
      const commercantId = meta.commercant_id
      const packKey = meta.pack_key
      const pack = PACKS[packKey as keyof typeof PACKS]

      if (commercantId && pack && session.payment_status === 'paid') {
        const mois = new Date().toISOString().slice(0, 7)
        const offre = meta.offre || 'clickcollect'
        const defaultQuota = offre === 'livraison' ? 100 : (offre === 'clickcollect' ? 50 : 0)

        const { data: existing } = await supabase
          .from('quotas_notifications')
          .select('*')
          .eq('commercant_id', commercantId)
          .eq('mois', mois)
          .maybeSingle()

        if (existing) {
          await supabase.from('quotas_notifications')
            .update({ sms_quota: (existing.sms_quota || defaultQuota) + pack.sms, updated_at: new Date().toISOString() })
            .eq('id', existing.id)
        } else {
          await supabase.from('quotas_notifications').insert({
            commercant_id: commercantId, mois,
            sms_envoyes: 0, sms_quota: defaultQuota + pack.sms,
            sms_cost_total_cents: 0,
          })
        }

        console.log(`[sms-pack] +${pack.sms} SMS pour ${commercantId} (mois ${mois}) · ${pack.prix_cents/100}€`)
      }
    }
    return json({ received: true })
  }

  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const { commercant_id, pack_key, return_url } = await req.json()
    const pack = PACKS[pack_key as keyof typeof PACKS]
    if (!commercant_id || !pack) return json({ error: 'commercant_id ou pack_key invalide' }, 400)

    const { data: commercant } = await supabase
      .from('commercants').select('id, slug, nom_boutique, offre, stripe_customer_id, email')
      .eq('id', commercant_id).single()
    if (!commercant) return json({ error: 'Commerçant introuvable' }, 404)

    // Membre connecté de la boutique (patron, salarié) ou admin ?
    let membre = false
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
    if (jwt) {
      const { data: u } = await supabase.auth.getUser(jwt)
      if (u?.user) {
        const { data: r } = await supabase.from('roles_utilisateurs').select('user_id').eq('user_id', u.user.id)
          .or('role.eq.admin,and(commercant_id.eq.' + commercant.id + ',role.in.(commercant,salarie))').limit(1).maybeSingle()
        membre = !!r
      }
    }

    const retour = adresseRetour(return_url)
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      customer: membre ? (commercant.stripe_customer_id || undefined) : undefined,
      customer_email: membre && !commercant.stripe_customer_id ? commercant.email : undefined,
      line_items: [{
        price_data: {
          currency: 'eur',
          product_data: { name: `Pack ${pack.nom} · Marchéo`, description: `${pack.sms} SMS supplémentaires ajoutés ce mois · valable sur le mois en cours` },
          unit_amount: pack.prix_cents,
        },
        quantity: 1,
      }],
      success_url: retour + '?sms_purchase=success',
      cancel_url: retour + '?sms_purchase=cancel',
      metadata: {
        commercant_id,
        pack_key,
        offre: commercant.offre || 'clickcollect',
        type: 'sms_pack',
      },
    })

    return json({ url: session.url, id: session.id })
  } catch (err) {
    console.log('[sms-pack] error:', err)
    return json({ error: String(err) }, 500)
  }
})
