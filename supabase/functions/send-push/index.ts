// ============================================================
// Edge Function: send-push
// Envoie une notification push (Web Push VAPID).
//
// Deux usages :
//   - { commande_id } : « Nouvelle commande ! » au commerçant. Ouvert au
//     checkout anonyme : le texte est construit ici, jamais par l'appelant.
//   - { commercant_id | client_id, titre, corps, url } : texte libre. Réservé
//     aux appels serveur (clé service role : notify-client, stripe-reservation)
//     ou à un membre de la boutique / un admin (sécurité, 15/12/2026).
// ============================================================
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'https://esm.sh/web-push@3.6.7?target=denonext';

const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY')!;
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY')!;
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') || 'mailto:contact@marcheo.fr';

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

// Texte libre : appel serveur (service role), admin, ou membre de la boutique visée.
async function peutEnvoyerTexteLibre(req: Request, commercantId?: string, clientId?: string) {
  const h = req.headers.get('Authorization') || '';
  const jwt = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!jwt) return false;
  if (jwt === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return true;
  const { data, error } = await supabase.auth.getUser(jwt);
  const user = error ? null : data?.user;
  if (!user) return false;
  let cid = commercantId;
  if (!cid && clientId) {
    const { data: cl } = await supabase.from('clients').select('commercant_id').eq('id', clientId).maybeSingle();
    cid = (cl as any)?.commercant_id;
  }
  const { data: role } = await supabase.from('roles_utilisateurs').select('user_id').eq('user_id', user.id)
    .or('role.eq.admin' + (cid && /^[0-9a-f-]{36}$/i.test(cid) ? ',and(commercant_id.eq.' + cid + ',role.in.(commercant,salarie))' : ''))
    .limit(1).maybeSingle();
  if (role) return true;
  if (cid) {
    const { data: proprio } = await supabase.from('commercants').select('id').eq('id', cid).eq('auth_user_id', user.id).maybeSingle();
    if (proprio) return true;
  }
  return false;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const body = await req.json();
    let commercantId: string | undefined = body.commercant_id;
    let clientId: string | undefined = body.client_id;
    let titre = body.titre || body.title;
    let corps = body.corps || body.body;
    let url = body.url;

    // Mode 1 : commande → notif au commerçant
    if (body.commande_id) {
      const { data: cmd, error } = await supabase
        .from('commandes')
        .select('id, numero, total_ttc, type, commercant_id, clients(prenom, nom)')
        .eq('id', body.commande_id).single();
      if (error || !cmd) return json({ error: 'Commande introuvable' }, 404);
      commercantId = cmd.commercant_id;
      clientId = undefined;
      const client = cmd.clients ? `${cmd.clients.prenom || ''} ${cmd.clients.nom?.[0] || ''}.`.trim() : 'Client';
      titre = '🛒 Nouvelle commande !';
      corps = `${client} · ${(cmd.total_ttc || 0).toFixed(2).replace('.', ',')}€ · ${cmd.type === 'livraison' ? '🚚 livraison' : '📍 retrait'}`;
      url = '/app-commercant.html';
    } else {
      if (!commercantId && !clientId) return json({ error: 'commercant_id, client_id ou commande_id requis' }, 400);
      if (!(await peutEnvoyerTexteLibre(req, commercantId, clientId))) return json({ error: 'Accès refusé' }, 403);
    }

    if (!commercantId && !clientId) return json({ error: 'commercant_id, client_id ou commande_id requis' }, 400);

    // Cherche les souscriptions par owner (client OU commerçant)
    let q = supabase.from('push_subscriptions').select('endpoint, p256dh, auth');
    if (clientId) q = q.eq('client_id', clientId);
    else q = q.eq('commercant_id', commercantId!);
    const { data: subs } = await q;

    if (!subs || subs.length === 0) return json({ ok: true, sent: 0, reason: 'no subscriptions' });

    const payload = JSON.stringify({
      titre: titre || '🔔 Notification',
      corps: corps || '',
      url:   url   || '/',
    });

    let sent = 0;
    let failed = 0;
    for (const s of subs) {
      try {
        // urgency 'high' : réveille le téléphone tout de suite (sinon Android
        // retarde la notification de plusieurs minutes quand il est en veille).
        // TTL 1 h : si le téléphone est éteint, la notification arrive au rallumage.
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { urgency: 'high', TTL: 3600 },
        );
        sent++;
      } catch (e: any) {
        failed++;
        if (e?.statusCode === 410 || e?.statusCode === 404) {
          await supabase.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
        } else {
          console.error('push fail', s.endpoint?.slice(0, 60), e?.statusCode, e?.body || e?.message);
        }
      }
    }

    return json({ ok: true, sent, failed });
  } catch (e) {
    console.error('[send-push]', e);
    return json({ error: (e as any).message || String(e) }, 500);
  }
});
