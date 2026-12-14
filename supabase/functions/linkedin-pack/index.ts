// ============================================================
// Edge Function: linkedin-pack
// Publie sur le profil LinkedIn de Paul les posts de la table linkedin_file,
// dans l'ordre (posts tirés des réels du pack « Hormozi », fiches 506-533 :
// accroche + corps du réel, passés de l'oral à l'écrit ; source : docs/linkedin/).
//
// Actions (POST body { action }, header x-agent-secret) :
//   - 'publier' → cron : 2 posts les jours ouvrés (8 h 30, 12 h 30), 1 le week-end (10 h), heure de Paris
//   - 'apercu'  → les 5 prochains posts, sans rien publier
// Secrets : LINKEDIN_ACCESS_TOKEN (60 jours), LINKEDIN_PERSON_URN.
// ============================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const supabase = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

function heureParis(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { ouvre: !['sam.', 'dim.'].includes(p.weekday), h: Number(p.hour) + Number(p.minute) / 60, jour: `${p.year}-${p.month}-${p.day}` };
}
function debutJourParis() {
  const off = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' })
    .formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value ?? 'GMT+1';
  return new Date(Date.parse(`${heureParis().jour}T00:00:00Z`) - Number(off.replace('GMT', '') || '0') * 3600_000).toISOString();
}
function versionLinkedin() {
  const d = new Date(); d.setUTCMonth(d.getUTCMonth() - 2);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
// « little text » de l'API Posts : caractères réservés échappés, hashtags au format {hashtag|\#|mot}.
const echapper = (s: string) => s.replace(/[\\|{}@\[\]()<>#*_~]/g, (ch) => `\\${ch}`)
  .replace(/\\#([\p{L}\p{N}]+)/gu, '{hashtag|\\#|$1}');

async function publier() {
  const token = env('LINKEDIN_ACCESS_TOKEN'), urn = env('LINKEDIN_PERSON_URN');
  if (!token || !urn) return { skip: 'secrets LinkedIn manquants' };
  const t = heureParis();
  const creneaux = t.ouvre ? [8.5, 12.5] : [10];
  const debut = debutJourParis();
  const { data: jour } = await supabase.from('linkedin_file').select('statut, fiche_id, publie_le').gte('publie_le', debut);
  const publies = (jour ?? []).filter((p) => p.statut === 'publie');
  const { count: erreurs } = await supabase.from('linkedin_posts').select('id', { count: 'exact', head: true })
    .eq('statut', 'erreur').like('theme', 'pack:%').gte('created_at', debut);
  if (publies.length >= creneaux.filter((h) => t.h >= h).length) return { skip: 'pas de créneau' };
  if ((erreurs ?? 0) >= 3) return { skip: "3 erreurs aujourd'hui, on réessaie demain" };
  // Prochain post, jamais deux fois la même fiche le même jour.
  const dejaFiches = publies.map((p) => p.fiche_id);
  const { data: file } = await supabase.from('linkedin_file').select('*').eq('statut', 'a_publier').order('ordre').limit(10);
  const post = (file ?? []).find((p) => !dejaFiches.includes(p.fiche_id));
  if (!post) return { skip: 'file vide' };
  const r = await fetch('https://api.linkedin.com/rest/posts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'LinkedIn-Version': env('LINKEDIN_VERSION', versionLinkedin()), 'X-Restli-Protocol-Version': '2.0.0' },
    body: JSON.stringify({
      author: urn, commentary: echapper(post.contenu), visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
    }),
  });
  if (!r.ok) {
    const erreur = `${r.status} ${await r.text()}`;
    // Le post reste dans la file ; l'erreur est tracée dans linkedin_posts (et compte pour la limite de 3/jour).
    await supabase.from('linkedin_posts').insert({ theme: post.theme, contenu: post.contenu, statut: 'erreur', erreur });
    await supabase.from('linkedin_file').update({ erreur }).eq('id', post.id);
    return { erreur };
  }
  const id = r.headers.get('x-restli-id');
  await supabase.from('linkedin_file').update({ statut: 'publie', linkedin_urn: id, publie_le: new Date().toISOString(), erreur: null }).eq('id', post.id);
  await supabase.from('linkedin_posts').insert({ theme: post.theme, contenu: post.contenu, statut: 'publie', linkedin_urn: id });
  return { publie: id, ordre: post.ordre, theme: post.theme };
}

Deno.serve(async (req) => {
  try {
    const { data: secret } = await supabase.rpc('agent_prospection_secret');
    if (!secret || req.headers.get('x-agent-secret') !== secret) return json({ error: 'interdit' }, 403);
    const body = await req.json().catch(() => ({}));
    if (body.action === 'publier') return json(await publier());
    if (body.action === 'apercu') {
      const { data } = await supabase.from('linkedin_file').select('ordre, theme, contenu').eq('statut', 'a_publier').order('ordre').limit(5);
      return json({ posts: data });
    }
    return json({ error: 'action inconnue' }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
