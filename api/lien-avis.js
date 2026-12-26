// Liens courts du SMS de demande d'avis (envoi-demandes-avis) :
//   /a/<code> → fenêtre « Laisser un avis » Google de la boutique, à défaut /avis/<jeton>
//   /s/<code> → page STOP : ne plus recevoir de demande d'avis par SMS
// Le STOP demande un clic : certaines messageries ouvrent les liens toutes seules.
const SUPABASE_URL = 'https://epvdzhzwfmtnioedyfgm.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVwdmR6aHp3Zm10bmlvZWR5ZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY0NDYwMTgsImV4cCI6MjA5MjAyMjAxOH0.NnMHas3OCJxfqQW3lUG9LDrklsuO_c9-Xpm41K5q1uc';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function rpc(nom, code) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + nom, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_code: code }),
  });
  if (!r.ok) throw new Error(nom + ' HTTP ' + r.status);
  return r.json();
}

function page(res, statut, titre, corps) {
  res.statusCode = statut;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${titre}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FAF7F0;color:#0F2C52;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
main{max-width:420px;margin:20px;padding:28px 24px;background:#fff;border-radius:16px;text-align:center;line-height:1.5}
h1{font-size:21px;margin:0 0 12px}p{margin:0 0 18px;color:#475569}
button{width:100%;padding:15px;border:0;border-radius:12px;background:#0F2C52;color:#fff;font:600 16px inherit;font-family:inherit;cursor:pointer}
a{color:#0F2C52;font-size:14px}
</style></head><body><main><h1>${titre}</h1>${corps}</main></body></html>`);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const { type, code } = req.query || {};
  if (!/^[A-Za-z0-9]{8}$/.test(String(code || ''))) return page(res, 404, 'Lien introuvable', '<p>Ce lien est incomplet ou n\'existe plus.</p>');
  try {
    const [l] = await rpc('lien_avis_sms', code);
    if (!l) return page(res, 404, 'Lien introuvable', '<p>Ce lien est incomplet ou n\'existe plus.</p>');

    if (type !== 'stop') {
      const pid = String(l.google_place_id || '').trim();
      res.statusCode = 302;
      res.setHeader('Location', /^[A-Za-z0-9_-]{10,300}$/.test(pid)
        ? 'https://search.google.com/local/writereview?placeid=' + pid
        : '/avis/' + encodeURIComponent(l.review_token));
      return res.end();
    }

    const autres = `<p style="margin:18px 0 0"><a href="/unsubscribe.html?t=${encodeURIComponent(l.unsubscribe_token || '')}">Gérer tous mes messages</a></p>`;
    if (req.method === 'POST') await rpc('refuser_avis_sms', code);
    if (req.method === 'POST' || l.refuse) {
      return page(res, 200, 'C\'est noté', `<p style="margin:0">${esc(l.nom_boutique)} ne vous enverra plus de demande d'avis par SMS. Les SMS sur vos commandes continuent.</p>${autres}`);
    }
    return page(res, 200, 'Ne plus recevoir ces SMS', `<p>Vous ne recevrez plus de demande d'avis par SMS de ${esc(l.nom_boutique)}.</p>
<form method="post"><button type="submit">Arrêter ces SMS</button></form>${autres}`);
  } catch (e) {
    console.error('[lien-avis]', e);
    return page(res, 503, 'Un instant', '<p>Le service ne répond pas. Réessayez dans quelques minutes.</p>');
  }
}
