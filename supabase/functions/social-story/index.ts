// Edge Function — social-story v1 (demande de Paul, 26/12) : remet en story Instagram des réels du Studio déjà publiés.
// Fonction à part : social-meta (publication des réels) n'est pas touchée.
//
// Actions (POST { action, ... }), appel réservé à la clé x-cle-cron (social_meta_connexion.cle_cron) :
//   preparer : { ids: number[] } crée un conteneur STORIES par réel (vidéo d'origine du Studio, 3 à 60 s).
//   publier  : { ids: number[] } publie, dans l'ordre donné, les conteneurs prêts. S'arrête au premier pas prêt (ordre gardé).
//   lister   : stories en ligne en ce moment sur le compte.
// Suivi : social_outil_etat, clé « story_<id>_<jour UTC> » (jamais deux fois le même réel en story le même jour).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'

const GRAPH = 'https://graph.facebook.com/v23.0'
const json = (s: number, c: unknown) => new Response(JSON.stringify(c), { status: s, headers: { 'Content-Type': 'application/json' } })

async function graph(methode: 'GET' | 'POST', chemin: string, jeton: string, params: Record<string, string> = {}) {
  const p = new URLSearchParams({ ...params, access_token: jeton })
  const r = methode === 'GET'
    ? await fetch(GRAPH + chemin + '?' + p, { signal: AbortSignal.timeout(20000) })
    : await fetch(GRAPH + chemin, { method: 'POST', body: p, signal: AbortSignal.timeout(60000) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) throw new Error((j.error && (j.error.error_user_msg || j.error.message)) || ('HTTP ' + r.status))
  return j
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST seulement' })
  const url = Deno.env.get('SUPABASE_URL')!
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: cx } = await service.from('social_meta_connexion').select('jeton,ig_user_id,cle_cron').eq('id', 1).single()
  const cle = req.headers.get('x-cle-cron')
  if (!cx || !cle || cle !== cx.cle_cron) return json(401, { error: 'non autorisé' })
  if (!cx.jeton || !cx.ig_user_id) return json(400, { error: 'Compte Instagram non relié' })
  const jeton = String(cx.jeton), ig = String(cx.ig_user_id)

  const corps = await req.json().catch(() => ({}))
  const ids: number[] = (Array.isArray(corps.ids) ? corps.ids : []).map(Number).filter((x: number) => Number.isInteger(x) && x > 0).slice(0, 10)
  const cleStory = (id: number) => 'story_' + id + '_' + new Date().toISOString().slice(0, 10)
  const lire = async (id: number) => (await service.from('social_outil_etat').select('valeur').eq('cle', cleStory(id)).maybeSingle()).data?.valeur
  const ecrire = async (id: number, valeur: Record<string, unknown>) => {
    const { error } = await service.from('social_outil_etat').upsert({ cle: cleStory(id), valeur, maj: new Date().toISOString() }, { onConflict: 'cle' })
    if (error) throw new Error('suivi non enregistré : ' + error.message)
  }
  const res: Record<string, unknown>[] = []

  try {
    if (corps.action === 'lister') {
      const j = await graph('GET', '/' + ig + '/stories', jeton, { fields: 'id,media_type,permalink,timestamp' })
      return json(200, { ok: true, stories: j.data || [] })
    }
    if (!ids.length) return json(400, { error: 'ids manquants' })

    if (corps.action === 'preparer') {
      for (const id of ids) {
        try {
          const ex = await lire(id)
          if (ex && ex.etat !== 'erreur') { res.push({ id, deja: ex.etat }); continue }
          const { data: c } = await service.from('social_contenus').select('fichier,statut').eq('id', id).maybeSingle()
          if (!c || c.statut !== 'publie' || !String(c.fichier || '').startsWith(url + '/storage/v1/object/public/social-videos/')) { res.push({ id, erreur: 'réel publié avec vidéo du Studio introuvable' }); continue }
          const params = { media_type: 'STORIES', video_url: String(c.fichier) }
          let k, ia = true
          // Étiquette « Infos IA » comme sur les réels ; si Meta la refuse pour une story, on publie sans.
          try { k = await graph('POST', '/' + ig + '/media', jeton, { ...params, is_ai_generated: 'true' }) }
          catch (e) {
            if (!/is_ai_generated|param/i.test(String((e as Error).message))) throw e
            ia = false; k = await graph('POST', '/' + ig + '/media', jeton, params)
          }
          await ecrire(id, { etat: 'conteneur', conteneur: String(k.id), ia })
          res.push({ id, conteneur: String(k.id), ia })
        } catch (e) { res.push({ id, erreur: String((e as Error).message).slice(0, 240) }) }
      }
      return json(200, { ok: true, resultats: res })
    }

    if (corps.action === 'publier') {
      for (const id of ids) {
        const s = await lire(id)
        if (!s || s.etat !== 'conteneur') { res.push({ id, etat: s ? s.etat : 'non préparé' }); continue }
        const st = await graph('GET', '/' + s.conteneur, jeton, { fields: 'status_code,status' })
        if (st.status_code === 'IN_PROGRESS') { res.push({ id, attente: true }); break }
        if (st.status_code !== 'FINISHED') { await ecrire(id, { ...s, etat: 'erreur', erreur: String(st.status || st.status_code) }); res.push({ id, erreur: st.status }); continue }
        // verrou : un seul appel peut publier ce conteneur
        const { data: pris } = await service.from('social_outil_etat').update({ valeur: { ...s, etat: 'publication' } }).eq('cle', cleStory(id)).eq('valeur->>etat', 'conteneur').select('cle')
        if (!pris || !pris.length) { res.push({ id, deja: true }); continue }
        try {
          const m = await graph('POST', '/' + ig + '/media_publish', jeton, { creation_id: String(s.conteneur) })
          await ecrire(id, { ...s, etat: 'publie', media: String(m.id), le: new Date().toISOString() })
          res.push({ id, publie: String(m.id) })
        } catch (e) {
          // état « publication » gardé : la réponse a pu se perdre, à vérifier avec « lister » avant tout nouvel essai
          res.push({ id, erreur: String((e as Error).message).slice(0, 240) })
        }
      }
      return json(200, { ok: true, resultats: res })
    }
    return json(400, { error: 'action inconnue' })
  } catch (e) {
    return json(502, { error: 'Meta : ' + String((e as Error).message).slice(0, 300), resultats: res })
  }
})
