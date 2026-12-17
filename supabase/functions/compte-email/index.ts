// ============================================================
// Edge Function: compte-email
// Création de compte commerçant / ambassadeur / salarié / client sans attendre
// la confirmation d'e-mail (la confirmation Supabase est exigée pour
// les inscriptions publiques depuis le 15/12/2026), puis validation
// de l'adresse par un lien envoyé à la fin de l'inscription.
//
// Un compte créé ici porte app_metadata.email_a_valider = true tant que
// l'adresse n'est pas validée : il ne donne alors accès à aucune donnée
// client rattachée à cet e-mail (politiques RLS « client par e-mail »).
//
// POST { action: 'creer', email, password, type, prenom?, nom? }
//   type 'client' : client d'une boutique (compte.html), connecté tout de suite
//   pour pouvoir commander ; ses données par e-mail restent fermées tant que
//   l'adresse n'est pas validée (email_a_valider).
//   → 200 { ok, user_id } | 409 { existe: true } | 400 { error }
// POST { action: 'envoyer_validation', redirectTo }   (Authorization: jeton de l'utilisateur)
//   → 200 { ok, envoye }
// POST { action: 'valider' }   (Authorization: jeton issu du lien de validation)
//   → 200 { ok, commercant: { id, slug, nom_boutique } | null }
// ============================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') || '';
const RESEND_FROM = Deno.env.get('RESEND_FROM') || 'Marchéo <onboarding@resend.dev>';
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://xn--marcho-fva.fr').replace(/\/$/, '');
const ORIGINES = [SITE_URL, 'https://xn--marcho-fva.fr', 'https://marchéo.fr', 'https://www.xn--marcho-fva.fr'];

const admin = createClient(SB_URL, SB_SERVICE, { auth: { autoRefreshToken: false, persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), {
  status: s, headers: { ...cors, 'Content-Type': 'application/json' },
});

function lireJeton(req: Request): Record<string, any> | null {
  const h = req.headers.get('Authorization') || '';
  const t = h.replace(/^Bearer\s+/i, '');
  if (!t || t.split('.').length !== 3) return null;
  return { token: t };
}

async function utilisateurDuJeton(req: Request) {
  const j = lireJeton(req);
  if (!j) return null;
  const { data, error } = await admin.auth.getUser(j.token);
  if (error || !data?.user) return null;
  let amr: string[] = [];
  try {
    const p = JSON.parse(atob(j.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    amr = (p.amr || []).map((a: any) => a.method);
  } catch (_) { /* ignore */ }
  return { user: data.user, amr };
}

function emailValidation(link: string): string {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Validez votre e-mail</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#FAF7F0;color:#1f3028;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F0;padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.04);">
        <tr><td style="background:#0F2C52;color:#fff;padding:24px 28px;">
          <div style="font-size:13px;letter-spacing:1px;text-transform:uppercase;opacity:0.7;">Marchéo</div>
          <div style="font-size:22px;font-weight:600;margin-top:4px;">Validez votre e-mail</div>
        </td></tr>
        <tr><td style="padding:28px;line-height:1.6;font-size:15px;">
          <p style="margin:0 0 14px;">Bonjour,</p>
          <p style="margin:0 0 18px;">Votre boutique est prête. Il reste une dernière étape : cliquez sur le bouton ci-dessous pour valider votre adresse e-mail. Vous arriverez directement sur votre boutique.</p>
          <p style="text-align:center;margin:24px 0;">
            <a href="${link}" style="display:inline-block;background:#0F2C52;color:#fff;padding:14px 28px;border-radius:50px;text-decoration:none;font-weight:600;font-size:15px;">Valider mon e-mail</a>
          </p>
          <p style="font-size:13px;color:#7a8a82;margin:14px 0 0;">Ce lien expire dans 60 minutes. Si vous n'êtes pas à l'origine de cette inscription, ignorez ce message.</p>
          <p style="font-size:12px;color:#7a8a82;margin:18px 0 0;word-break:break-all;">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br><span style="color:#0F2C52;">${link}</span></p>
        </td></tr>
        <tr><td style="padding:18px 28px;background:#FAF7F0;color:#7a8a82;font-size:12px;text-align:center;">
          E-mail envoyé par Marchéo
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

async function envoyerResend(to: string, subject: string, html: string) {
  if (!RESEND_API_KEY) throw new Error('RESEND_API_KEY manquante');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: RESEND_FROM, to, subject, html }),
  });
  if (!r.ok) throw new Error('Resend ' + r.status + ' ' + (await r.text()).slice(0, 200));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  let p: any = {};
  try { p = await req.json(); } catch { return json({ error: 'Corps invalide' }, 400); }
  const action = String(p.action || '');

  try {
    if (action === 'creer') {
      const email = String(p.email || '').trim().toLowerCase();
      const password = String(p.password || '');
      const type = ['commercant', 'ambassadeur', 'salarie', 'client'].includes(p.type) ? p.type : 'commercant';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return json({ error: 'Email invalide' }, 400);
      if (password.length < 6 || password.length > 200) return json({ error: 'Mot de passe trop court' }, 400);
      // Client d'une boutique : prénom/nom gardés comme à l'inscription classique.
      const user_metadata = type === 'client'
        ? { prenom: String(p.prenom || '').slice(0, 100), nom: String(p.nom || '').slice(0, 100) }
        : undefined;
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true,
        app_metadata: { email_a_valider: true, origine: type },
        ...(user_metadata ? { user_metadata } : {}),
      });
      if (error) {
        if (/already|registered|exists/i.test(error.message)) return json({ existe: true }, 409);
        const faible = /weak|pwned|breach/i.test(error.message);
        return json({ error: error.message, code: faible ? 'weak_password' : 'creation' }, 400);
      }
      return json({ ok: true, user_id: data.user?.id });
    }

    if (action === 'envoyer_validation') {
      const u = await utilisateurDuJeton(req);
      if (!u) return json({ error: 'Session requise' }, 401);
      if (u.user.app_metadata?.email_a_valider !== true) return json({ ok: true, envoye: false });
      let redirectTo = String(p.redirectTo || SITE_URL + '/inscription?finalize=1');
      if (!ORIGINES.some((o) => redirectTo.startsWith(o + '/'))) redirectTo = SITE_URL + '/inscription?finalize=1';
      const { data, error } = await admin.auth.admin.generateLink({
        type: 'magiclink', email: u.user.email!, options: { redirectTo },
      });
      if (error) throw error;
      const link = (data as any)?.properties?.action_link;
      if (!link) throw new Error('Lien non généré');
      await envoyerResend(u.user.email!, 'Validez votre e-mail — Marchéo', emailValidation(link));
      return json({ ok: true, envoye: true });
    }

    if (action === 'valider') {
      const u = await utilisateurDuJeton(req);
      if (!u) return json({ error: 'Session requise' }, 401);
      // Seule une session ouverte par le lien reçu par e-mail prouve l'adresse.
      if (!u.amr.some((m) => m === 'otp' || m === 'magiclink' || m === 'email/signup')) {
        return json({ error: 'Lien de validation requis' }, 403);
      }
      if (u.user.app_metadata?.email_a_valider === true) {
        const { error } = await admin.auth.admin.updateUserById(u.user.id, {
          app_metadata: { ...u.user.app_metadata, email_a_valider: false, email_valide_le: new Date().toISOString() },
        });
        if (error) throw error;
      }
      const { data: c } = await admin.from('commercants')
        .select('id, slug, nom_boutique')
        .eq('auth_user_id', u.user.id).is('supprime_at', null)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      return json({ ok: true, commercant: c || null });
    }

    return json({ error: 'Action inconnue' }, 400);
  } catch (e) {
    console.error('[compte-email]', action, (e as Error).message);
    return json({ error: 'Erreur serveur' }, 500);
  }
});
