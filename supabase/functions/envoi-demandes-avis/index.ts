// ============================================================
// Edge Function: envoi-demandes-avis
// Envoie une demande d'avis au client après qu'une commande a
// été remise (commandes.remise_le IS NOT NULL — c'est le même
// critère que `eligible` dans la RPC get_commande_review).
//
// Lien envoyé : fiche Google de la boutique, fenêtre « Laisser un avis »
// (commercants.google_place_id) ; à défaut {SITE_URL}/avis/{review_token}.
// Envoi 24 h après le retrait (remise_le <= maintenant - AVIS_DELAI_HEURES).
// Après envoi, on tamponne commandes.avis_demande_envoyee_at
// pour ne jamais renvoyer deux fois.
//
// ⚠️ review_token a été BACKFILLÉ sur toutes les commandes
// passées : sans garde-fou, le premier run enverrait un email à
// tout l'historique. On limite donc aux commandes remises dans
// les LOOKBACK_DAYS derniers jours (défaut 14).
//
// SMS (26/12) : si la boutique a commercants.avis_sms_depuis, la demande part par SMS
// au lieu de l'email, décomptée du quota SMS du commerçant (quotas_notifications).
// L'email part comme avant dès que le SMS n'est pas possible : quota épuisé, boutique sans
// abonnement, commande antérieure à l'activation, numéro absent ou fixe, client désinscrit,
// SMS d'avis déjà reçu dans les 90 jours, nuit, ou refus de Twilio. Jamais les deux.
//
// Actions (POST body { action }) :
//   - 'cron'  → traite les commandes éligibles (Schedule `0 9-19 * * *`, UTC)
//   - 'send'  → { commande_id } : (re)envoie pour une commande précise (test)
//
//   - 'essai' → { commande_id }, en-tête x-surveillance-secret : SMS d'essai sans les conditions
//               d'abonnement, de date, d'heure et de délai de 90 jours (le quota est décompté)
//
// Variables d'env requises :
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER (SMS)
//   RESEND_API_KEY
//   RESEND_FROM         (optionnel, défaut: 'Marchéo <onboarding@resend.dev>')
//   SITE_URL            (optionnel, défaut: 'https://xn--marcho-fva.fr')
//   AVIS_LOOKBACK_DAYS  (optionnel, défaut: 14)
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
// ============================================================

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { heureOk, mobile, nouveauCode, smsRestants, texteSms } from './texte-sms.js';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')!;
const RESEND_FROM = Deno.env.get('RESEND_FROM') || 'Marchéo <onboarding@resend.dev>';
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://xn--marcho-fva.fr').replace(/\/$/, '');
const LOOKBACK_DAYS = Number(Deno.env.get('AVIS_LOOKBACK_DAYS') || '14');
const DELAI_HEURES = Number(Deno.env.get('AVIS_DELAI_HEURES') || '24');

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

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const { action, ...payload } = await req.json().catch(() => ({ action: 'cron' }));
    if (action === 'send') return await actionSend(payload);
    if (action === 'essai') return await actionEssai(payload, req.headers.get('x-surveillance-secret') || '');
    return await actionCron();
  } catch (e) {
    console.error('[envoi-demandes-avis]', e);
    return json({ error: (e as Error).message || String(e) }, 500);
  }
});

// ── HELPERS ─────────────────────────────────────────────────

const SELECT = '*, clients(id, prenom, email, telephone, opt_out_sms, avis_sms_refus_at), commercants(id, nom_boutique, slug, google_place_id, offre, pays, abonnement_actif, avis_sms_depuis)';

// Expéditeur au nom de la boutique : « Boucherie X via Marchéo <adresse> ».
function expediteur(boutique?: string) {
  if (!boutique) return RESEND_FROM;
  const m = RESEND_FROM.match(/<([^>]+)>/);
  const adresse = m ? m[1] : RESEND_FROM;
  const nom = boutique.replace(/["<>]/g, '');
  return `${nom} via Marchéo <${adresse}>`;
}

async function sendMail(to: string, subject: string, html: string, from = RESEND_FROM) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, html }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error('Resend error: ' + (data.message || JSON.stringify(data)));
  return data;
}

interface Cmd {
  id: string;
  numero: string;
  created_at: string;
  avis_code: string | null;
  review_token: string | null;
  remise_le: string | null;
  avis_demande_envoyee_at: string | null;
  clients?: { id?: string; prenom?: string; email?: string; telephone?: string | null; opt_out_sms?: boolean; avis_sms_refus_at?: string | null } | null;
  commercants?: {
    id?: string; nom_boutique?: string; slug?: string; google_place_id?: string | null;
    offre?: string; pays?: string; abonnement_actif?: boolean; avis_sms_depuis?: string | null;
  } | null;
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function lienAvis(c: Cmd) {
  const pid = (c.commercants?.google_place_id || '').trim();
  if (/^[A-Za-z0-9_-]{10,300}$/.test(pid)) {
    return { url: `https://search.google.com/local/writereview?placeid=${pid}`, google: true };
  }
  return { url: `${SITE_URL}/avis/${c.review_token}`, google: false };
}

function buildAvisHtml(c: Cmd) {
  const boutique = esc(c.commercants?.nom_boutique || 'votre commerçant');
  const { url: lien, google } = lienAvis(c);
  const prenom = esc(c.clients?.prenom || '');
  const etoiles = `<div style="font-size:30px;letter-spacing:6px;margin:6px 0 18px;">⭐️⭐️⭐️⭐️⭐️</div>`;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Votre avis compte</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#FAF7F0;color:#1f3028;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F0;padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.04);">
        <tr><td style="background:#2A4535;color:#fff;padding:24px 28px;">
          <div style="font-size:13px;letter-spacing:1px;text-transform:uppercase;opacity:0.7;">${boutique}</div>
          <div style="font-size:22px;font-weight:600;margin-top:4px;">Comment s'est passée votre commande ?</div>
        </td></tr>
        <tr><td style="padding:28px;line-height:1.6;font-size:15px;text-align:center;">
          <p style="margin:0 0 6px;">Bonjour${prenom ? ' ' + prenom : ''},</p>
          <p style="margin:0 0 4px;">Merci d'avoir commandé chez <b>${boutique}</b> !</p>
          <p style="margin:0;color:#7a8a82;">${google
            ? 'Pouvez-vous prendre une minute pour laisser un avis sur Google ? Pour un commerce de quartier, chaque avis aide de nouveaux clients à pousser la porte.'
            : 'Votre retour aide les autres clients et encourage l\'artisan.'}</p>
          ${etoiles}
          <a href="${lien}" style="background:#B8832A;color:#fff;padding:14px 30px;border-radius:50px;text-decoration:none;font-weight:600;display:inline-block;">${google ? 'Laisser mon avis sur Google' : 'Laisser un avis'}</a>
          <p style="color:#7a8a82;font-size:12px;margin-top:22px;">Cela prend moins d'une minute. Merci 🙏</p>
        </td></tr>
        <tr><td style="padding:18px 28px;background:#FAF7F0;color:#7a8a82;font-size:12px;text-align:center;">
          Email envoyé par Marchéo · click & collect artisan
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

// ── SMS ─────────────────────────────────────────────────────
const SMS_COUT_CENTS = 7;           // même valeur que notify-client
const SMS_DELAI_CLIENT_JOURS = 90;  // un client régulier n'use pas le quota à chaque commande

async function envoyerTwilio(to: string, message: string) {
  const sid = Deno.env.get('TWILIO_ACCOUNT_SID');
  const jeton = Deno.env.get('TWILIO_AUTH_TOKEN');
  const de = Deno.env.get('TWILIO_PHONE_NUMBER');
  if (!sid || !jeton || !de) return { ok: false, erreur: 'Secrets Twilio manquants' };
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { 'Authorization': 'Basic ' + btoa(`${sid}:${jeton}`), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: de, Body: message }).toString(),
    });
    const d = await r.json();
    if (!r.ok || d.code) return { ok: false, erreur: String(d.message || 'Erreur Twilio') };
    return { ok: true, id: d.sid as string };
  } catch (e) {
    return { ok: false, erreur: String(e) };
  }
}

// Rend { sent, canal } si le SMS est parti, sinon { raison } et l'email prend le relais.
async function essayerSms(c: Cmd, essai = false): Promise<{ sent?: true; canal?: 'sms'; raison?: string }> {
  const b = c.commercants, cl = c.clients;
  if (!b?.id || !cl?.id) return { raison: 'client ou boutique absent' };
  if (!essai) {
    if (!b.avis_sms_depuis) return { raison: 'sms non activé' };
    if (!b.abonnement_actif) return { raison: 'boutique sans abonnement' };
    if (new Date(c.created_at) < new Date(b.avis_sms_depuis)) return { raison: 'commande avant activation' };
    if (c.avis_demande_envoyee_at) return { raison: 'déjà demandé' };
    if (!heureOk()) return { raison: 'nuit' };
  }
  if (cl.opt_out_sms || cl.avis_sms_refus_at) return { raison: 'client désinscrit' };
  const to = mobile(cl.telephone, b.pays || 'FR');
  if (!to) return { raison: 'pas de mobile' };

  if (!essai) {
    const depuis = new Date(Date.now() - SMS_DELAI_CLIENT_JOURS * 86400_000).toISOString();
    const { data: recents, error } = await supabase.from('notifications_envoyees').select('id')
      .eq('client_id', cl.id).eq('template_nom', 'avis_commande').eq('statut', 'envoyee').gte('sent_at', depuis).limit(1);
    if (error) return { raison: 'historique illisible' };
    if (recents?.length) return { raison: 'sms récent' };
  }

  const { data: ligne, error: errQuota } = await supabase.from('quotas_notifications').select('sms_envoyes, sms_quota')
    .eq('commercant_id', b.id).eq('mois', new Date().toISOString().slice(0, 7)).maybeSingle();
  if (errQuota) return { raison: 'quota illisible' };
  if (smsRestants(b.offre, ligne) <= 0) return { raison: 'quota épuisé' };

  // La commande est réservée avant l'envoi : deux passages simultanés n'envoient pas deux SMS.
  const code = c.avis_code || nouveauCode();
  let reserver = supabase.from('commandes')
    .update({ avis_code: code, avis_demande_envoyee_at: new Date().toISOString() }).eq('id', c.id);
  if (!essai) reserver = reserver.is('avis_demande_envoyee_at', null);
  const { data: reservee, error: errReserve } = await reserver.select('id');
  if (errReserve) return { raison: 'réservation impossible' };
  if (!reservee?.length) return { sent: true, canal: 'sms' }; // un autre passage s'en occupe

  const texte = texteSms(b.nom_boutique, lienAvis(c).google, `${SITE_URL}/a/${code}`, `${SITE_URL}/s/${code}`);
  const res = await envoyerTwilio(to, texte);
  if (res.ok) {
    const { error } = await supabase.rpc('incrementer_quota_notif', { p_commercant_id: b.id, p_canal: 'sms', p_cost_cents: SMS_COUT_CENTS });
    if (error) console.error('quota avis sms', c.id, error.message);
  }
  const { error: errTrace } = await supabase.from('notifications_envoyees').insert({
    commercant_id: b.id, client_id: cl.id, canal: 'sms', template_nom: 'avis_commande', message: texte,
    statut: res.ok ? 'envoyee' : 'echec', erreur: res.erreur || null,
    cost_cents: res.ok ? SMS_COUT_CENTS : 0, provider_id: res.id || null,
  });
  if (errTrace) console.error('trace avis sms', c.id, errTrace.message);
  if (res.ok) return { sent: true, canal: 'sms' };

  // SMS refusé : on rend la commande, l'email part à la place.
  await supabase.from('commandes').update({ avis_demande_envoyee_at: c.avis_demande_envoyee_at }).eq('id', c.id);
  return { raison: 'twilio : ' + res.erreur };
}

async function sendForCommande(c: Cmd) {
  if (c.review_token && c.commercants?.avis_sms_depuis) {
    const sms = await essayerSms(c);
    if (sms.sent) return sms;
  }
  const email = c.clients?.email;
  if (!email) return { skipped: 'no email' };
  if (!c.review_token) return { skipped: 'no token' };
  const boutique = c.commercants?.nom_boutique || 'Marchéo';
  await sendMail(email, `Votre commande chez ${boutique}, vous en avez pensé quoi ?`, buildAvisHtml(c), expediteur(c.commercants?.nom_boutique));
  await supabase.from('commandes')
    .update({ avis_demande_envoyee_at: new Date().toISOString() })
    .eq('id', c.id);
  return { sent: true };
}

// ── ACTION : send (test ciblé) ──────────────────────────────
async function actionSend({ commande_id }: { commande_id?: string }) {
  if (!commande_id) return json({ error: 'commande_id requis' }, 400);
  const { data, error } = await supabase.from('commandes').select(SELECT).eq('id', commande_id).single();
  if (error) return json({ error: error.message }, 404);
  return json(await sendForCommande(data as Cmd));
}

// ── ACTION : essai (SMS vers une commande de test) ──────────
async function actionEssai({ commande_id }: { commande_id?: string }, secret: string) {
  const { default: postgres } = await import('npm:postgres@3.4.4');
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 1, prepare: false });
  try {
    const [s] = await sql`select decrypted_secret v from vault.decrypted_secrets where name = 'surveillance_secret'`;
    if (!s?.v || secret !== s.v) return json({ error: 'non autorisé' }, 401);
  } finally {
    await sql.end({ timeout: 2 });
  }
  if (!commande_id) return json({ error: 'commande_id requis' }, 400);
  const { data, error } = await supabase.from('commandes').select(SELECT).eq('id', commande_id).single();
  if (error) return json({ error: error.message }, 404);
  return json(await essayerSms(data as Cmd, true));
}

// ── ACTION : cron quotidien ─────────────────────────────────
async function actionCron() {
  const depuis = new Date(Date.now() - LOOKBACK_DAYS * 86400_000).toISOString();
  const avant = new Date(Date.now() - DELAI_HEURES * 3600_000).toISOString();
  const { data: rows, error } = await supabase
    .from('commandes')
    .select(SELECT)
    .not('remise_le', 'is', null)            // commande remise (= eligible)
    .gte('remise_le', depuis)                // garde-fou anti-backfill
    .lte('remise_le', avant)                 // 24 h après le retrait
    .is('avis_demande_envoyee_at', null)     // pas déjà sollicité
    .not('review_token', 'is', null);
  if (error) throw new Error('commandes: ' + error.message);

  let sent = 0, skipped = 0;
  for (const c of (rows || []) as Cmd[]) {
    try {
      const res = await sendForCommande(c);
      if ((res as { sent?: boolean }).sent) sent++; else skipped++;
    } catch (e) {
      console.error('avis fail', c.id, (e as Error).message);
    }
  }
  return json({ sent_count: sent, skipped_count: skipped, lookback_days: LOOKBACK_DAYS, delai_heures: DELAI_HEURES });
}
