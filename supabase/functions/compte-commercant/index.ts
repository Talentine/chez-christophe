// Edge Function — compte-commercant
// Rattache un e-mail à une boutique sans jamais manipuler de mot de passe :
// crée le compte s'il n'existe pas (e-mail confirmé, sans mot de passe), le rattache à la boutique
// (commercants.auth_user_id + roles_utilisateurs « commercant »), met l'e-mail de contact de la boutique,
// puis envoie au commerçant un lien Marchéo pour choisir lui-même son mot de passe.
// POST { commercant_id, email, envoyer?: boolean (défaut true) }
// Appel autorisé : JWT d'un admin (roles_utilisateurs.role = 'admin') ou en-tête x-cle-cron.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cle-cron',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (s: number, c: unknown) => new Response(JSON.stringify(c), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } })
const esc = (t: string) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))

function mail(lien: string, boutique: string, email: string) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Votre accès Marchéo</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#FAF7F0;color:#1f3028;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F0;padding:32px 16px;"><tr><td align="center">
<table width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;">
<tr><td style="background:#2A4535;color:#fff;padding:24px 28px;"><div style="font-size:13px;letter-spacing:1px;text-transform:uppercase;opacity:0.7;">Marchéo</div>
<div style="font-size:22px;font-weight:600;margin-top:4px;">Votre accès à ${esc(boutique)}</div></td></tr>
<tr><td style="padding:28px;line-height:1.6;font-size:15px;">
<p style="margin:0 0 14px;">Bonjour,</p>
<p style="margin:0 0 18px;">Votre compte Marchéo <b>${esc(email)}</b> est relié à la boutique <b>${esc(boutique)}</b>. Choisissez votre mot de passe pour accéder à votre tableau de bord (commandes, produits, horaires) :</p>
<p style="text-align:center;margin:24px 0;"><a href="${lien}" style="display:inline-block;background:#2A4535;color:#fff;padding:14px 28px;border-radius:50px;text-decoration:none;font-weight:600;font-size:15px;">Choisir mon mot de passe</a></p>
<p style="font-size:13px;color:#7a8a82;margin:14px 0 0;">Ce lien est valable peu de temps. S'il a expiré, utilisez « Mot de passe oublié » sur marcheo.fr/app avec cette adresse.</p>
<p style="font-size:12px;color:#7a8a82;margin:18px 0 0;word-break:break-all;">Si le bouton ne fonctionne pas : <span style="color:#2A4535;">${lien}</span></p>
</td></tr>
<tr><td style="padding:18px 28px;background:#FAF7F0;color:#7a8a82;font-size:12px;text-align:center;">Marchéo · <a href="https://marcheo.fr" style="color:#7a8a82;">marcheo.fr</a></td></tr>
</table></td></tr></table></body></html>`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'POST seulement' })
  const url = Deno.env.get('SUPABASE_URL')!
  const sb = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })

  const { data: cx } = await sb.from('social_meta_connexion').select('cle_cron').eq('id', 1).maybeSingle()
  const cle = req.headers.get('x-cle-cron')
  if (!(cle && cx && cle === cx.cle_cron)) {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
    const { data: u } = await sb.auth.getUser(jwt)
    if (!u || !u.user) return json(401, { error: 'connexion admin requise' })
    const { data: r } = await sb.from('roles_utilisateurs').select('role').eq('user_id', u.user.id).eq('role', 'admin').maybeSingle()
    if (!r) return json(403, { error: 'réservé à l’admin' })
  }

  let b: Record<string, unknown> = {}
  try { b = await req.json() } catch (_e) { b = {} }
  const email = String(b.email || '').trim().toLowerCase()
  const cid = String(b.commercant_id || '')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'e-mail invalide' })
  const { data: c } = await sb.from('commercants').select('id,nom_boutique,auth_user_id,supprime_at').eq('id', cid).maybeSingle()
  if (!c || c.supprime_at) return json(404, { error: 'boutique introuvable' })

  // compte existant ?
  let userId: string | null = null
  for (let page = 1; page <= 20 && !userId; page++) {
    const { data: l, error } = await sb.auth.admin.listUsers({ page, perPage: 200 })
    if (error) return json(500, { error: 'liste des comptes : ' + error.message })
    const t = (l.users || []).find((x) => (x.email || '').toLowerCase() === email)
    if (t) userId = t.id
    if (!l.users || l.users.length < 200) break
  }
  let cree = false
  if (!userId) {
    const { data: n, error } = await sb.auth.admin.createUser({ email, email_confirm: true, user_metadata: { commercant_id: cid } })
    if (error || !n.user) return json(500, { error: 'création du compte : ' + (error && error.message) })
    userId = n.user.id; cree = true
  }
  if (c.auth_user_id && c.auth_user_id !== userId) return json(409, { error: 'boutique déjà rattachée à un autre compte', auth_user_id: c.auth_user_id })

  const { error: e1 } = await sb.from('commercants').update({ auth_user_id: userId, email }).eq('id', cid)
  if (e1) return json(500, { error: 'rattachement : ' + e1.message })
  const { data: deja } = await sb.from('roles_utilisateurs').select('user_id').eq('user_id', userId).eq('commercant_id', cid).eq('role', 'commercant').maybeSingle()
  if (!deja) {
    const { error: e2 } = await sb.from('roles_utilisateurs').insert({ user_id: userId, commercant_id: cid, role: 'commercant' })
    if (e2) return json(500, { error: 'rôle : ' + e2.message })
  }

  let envoye = false, erreurEnvoi: string | null = null
  if (b.envoyer !== false) {
    try {
      const { data: g, error } = await sb.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: 'https://marcheo.fr/reset-password.html' } })
      const lien = (g as { properties?: { action_link?: string } } | null)?.properties?.action_link
      if (error || !lien) throw new Error(error ? error.message : 'lien non généré')
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + (Deno.env.get('RESEND_API_KEY') || ''), 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: Deno.env.get('RESEND_FROM') || 'Marchéo <onboarding@resend.dev>', to: email, subject: 'Votre accès à ' + c.nom_boutique + ' sur Marchéo', html: mail(lien, c.nom_boutique, email) }),
      })
      if (!r.ok) throw new Error('Resend ' + r.status + ' ' + (await r.text()).slice(0, 200))
      envoye = true
    } catch (e) { erreurEnvoi = String((e as Error).message).slice(0, 240) }
  }
  return json(200, { ok: true, compte_cree: cree, user_id: userId, boutique: c.nom_boutique, mail_envoye: envoye, erreur_mail: erreurEnvoi })
})
