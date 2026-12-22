// Edge Function — social-meta v14 (v13 + carrousel déjà partagé par Meta sur la Page : plus de doublon, 22/12)
// v13 (v12 + paragraphe de mots-clés Marchéo ajouté à toute légende qui ne l'a pas, 22/12)
// v12 (v11 + réels programmés dans Meta, sans fichier au Studio, et carrousels sur la Page Facebook, 22/12)
// v11 (v10 + chaque réel publié sur Instagram, normal ou essai, part aussi en réel sur la Page Facebook, 22/12)
// v10 : adresses de fichiers autorisées : site marchéo.fr/assets/social et dossier Higgsfield de Paul, 19/12
// Connexion du CRM réseaux sociaux (admin) à l'API officielle de Meta (Graph API) pour le compte Instagram
// professionnel marcheo.fr et la Page Facebook Marchéo.fr.
//
// Actions (POST { action, ... }) :
//   verifier  : lit le compte relié au jeton (Page, compte Instagram, abonnés, date d'expiration du jeton).
//   synchro   : récupère nos publications Instagram et leurs statistiques (vues, portée, J'aime, commentaires,
//               partages, enregistrements) et les range dans social_contenus + social_contenus_stats.
//   veille    : lit les comptes surveillés (social_veille) avec « business discovery » (abonnés, dernières
//               publications avec J'aime et commentaires).
//   hashtags  : { tags: string[] } meilleures publications du moment pour chaque mot-dièse (tendances).
//   publier   : publie sur Instagram les réels « programmé » du Studio dont l'heure est passée (toutes les 5 min).
//               Carrousels (format 'carrousel') : images JPEG de script.carrousel.images (2 à 10), conteneurs enfants + CAROUSEL.
//               Fichiers acceptés (v10) : stockage social-videos du Studio, https://xn--marcho-fva.fr/assets/social/
//               (fichiers du dépôt) et le dossier Higgsfield du compte Marchéo (vidéos montées par Claude).
//               v11 : à chaque passage, les réels publiés sur Instagram (normaux ET essais) partent aussi en réel sur la
//               Page Facebook Marchéo (même vidéo, même légende), carrousels compris (v12), 2 par passage ; lien dans social_contenus.lien_fb.
//   facebook  : { ids: number[] } publie tout de suite sur la Page des réels déjà sortis sur Instagram (rattrapage).
//   media     : { ig_media_id } adresse de lecture fraîche d'une de nos vidéos (aperçu et remix dans l'admin).
//   depot     : dépôt d'une vidéo depuis le PC (adresse d'envoi à usage unique + fiche du Studio) ;
//               { couverture: true } renvoie aussi une adresse pour la couverture (JPEG), envoyée à Instagram en cover_url.
//   original  : { video_id } envoi d'une vidéo d'origine du PC (inventaire social_videos_pc) vers social-rushes.
//
// Le jeton est rangé dans social_meta_connexion (jamais renvoyé au navigateur) ; il n'est lu qu'ici, avec la clé
// de service. Appel autorisé : JWT d'un utilisateur admin (roles_utilisateurs.role = 'admin'), ou tâche planifiée
// qui présente l'en-tête x-cle-cron égal à social_meta_connexion.cle_cron.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'

const GRAPH = 'https://graph.facebook.com/v21.0'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cle-cron',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (s: number, c: unknown) => new Response(JSON.stringify(c), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } })

// Adresses de fichiers acceptées à la publication, en plus du stockage social-videos du Studio (v10, accord de Paul 19/12).
const AUTRES_ORIGINES = [
  'https://xn--marcho-fva.fr/assets/social/',
  'https://d2ol7oe51mr4n9.cloudfront.net/user_3Ik83YqD75C5vRWe24tODfUjMks/',
]

type Cx = { jeton: string | null; ig_user_id: string | null; page_id: string | null; cle_cron: string; detail: Record<string, unknown> }

async function graph(chemin: string, jeton: string, params: Record<string, string> = {}) {
  const u = new URL(chemin.startsWith('http') ? chemin : GRAPH + chemin)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  if (!u.searchParams.has('access_token')) u.searchParams.set('access_token', jeton)
  const r = await fetch(u.toString(), { signal: AbortSignal.timeout(15000) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) {
    const e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)) as Error & { code?: number }
    e.code = j.error && j.error.code
    throw e
  }
  return j
}

// Écriture (publication) : version récente de l'API, paramètres en formulaire.
async function graphPost(chemin: string, jeton: string, params: Record<string, string>) {
  const corps = new URLSearchParams({ ...params, access_token: jeton })
  const r = await fetch('https://graph.facebook.com/v23.0' + chemin, { method: 'POST', body: corps, signal: AbortSignal.timeout(60000) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) {
    const e = new Error((j.error && (j.error.error_user_msg || j.error.message)) || ('HTTP ' + r.status)) as Error & { code?: number }
    e.code = j.error && j.error.code
    throw e
  }
  return j
}

const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : null)

// Étiquette « Infos IA » d'Instagram (demande de Paul, 12/12) : is_ai_generated=true sur le conteneur publié
// (réel, essai, conteneur CAROUSEL ; jamais sur les enfants d'un carrousel, Meta refuse). Si Meta rejette le
// paramètre, on recrée le conteneur sans lui pour ne pas bloquer la publication (noté dans publication.ia).
async function conteneurIA(ig: string, jeton: string, params: Record<string, string>): Promise<{ id: string; ia: boolean }> {
  try {
    const k = await graphPost('/' + ig + '/media', jeton, { ...params, is_ai_generated: 'true' })
    return { id: String(k.id), ia: true }
  } catch (e) {
    if (!/is_ai_generated|param/i.test(String((e as Error).message))) throw e
    const k = await graphPost('/' + ig + '/media', jeton, params)
    return { id: String(k.id), ia: false }
  }
}

async function insights(id: string, produit: string, jeton: string) {
  const reel = produit === 'REELS'
  const essais = reel
    ? ['views,reach,likes,comments,shares,saved,total_interactions,ig_reels_avg_watch_time', 'views,reach,likes,comments,shares,saved', 'reach,saved,shares']
    : ['views,reach,likes,comments,shares,saved', 'reach,saved', 'reach']
  for (const metric of essais) {
    try {
      const j = await graph('/' + id + '/insights', jeton, { metric })
      const o: Record<string, number> = {}
      for (const m of j.data || []) {
        const v = m.values && m.values[0] ? m.values[0].value : m.total_value && m.total_value.value
        if (typeof v === 'number') o[m.name] = v
      }
      return o
    } catch (_e) { /* métrique refusée pour ce type : essai suivant */ }
  }
  return {}
}

// ── Mots-clés dans la légende (v13, demande de Paul 22/12) : Instagram et Google lisent le texte de la légende pour la
// recherche. Toute légende qui n'a pas déjà le paragraphe Marchéo le reçoit juste avant l'appel (« Écris DÉMO… »),
// adapté au métier du réel ; il remplace l'ancien « Moi c'est Paul… Je crée le site internet… » s'il y en a un.
// Même texte que celui posé à la main sur les légendes programmées (/mnt/project-files/mots-cles-instagram/regle.md).
const MARQUE_MOTS_CLES = 'Avec Marchéo, je crée le site internet'
const METIERS: [string, string[]][] = [
  ['primeurs', ['primeur', 'fruitsetlegumes', 'fruits et légumes']], ['bouchers', ['bouch']], ['fromagers', ['fromag']],
  ['boulangers', ['boulang']], ['poissonniers', ['poisson']], ['traiteurs', ['traiteur']],
]
const FIN_MOTS_CLES = '. Ta boutique en ligne à ton nom : tes clients commandent en ligne, même quand tu es fermé, et passent récupérer chez toi (click and collect). Sans commission.'
function avecMotsCles(legende: string, hashtags: string): string {
  if (legende.includes(MARQUE_MOTS_CLES)) return legende
  const l = legende.toLowerCase(), h = hashtags.toLowerCase()
  const trouves = METIERS.map(([pluriel, racines]) => {
    const pl = Math.min(...racines.map((r) => { const i = l.indexOf(r); return i < 0 ? Infinity : i }))
    const ph = Math.min(...racines.map((r) => { const i = h.indexOf(r); return i < 0 ? Infinity : i }))
    return { pluriel, rang: pl < Infinity ? pl : (ph < Infinity ? 100000 + ph : Infinity) }
  }).filter((x) => x.rang < Infinity).sort((a, b) => a.rang - b.rang)
  const tous = METIERS.map(([p]) => p)
  const para = 'Moi c\'est Paul, primeur et fils de primeur. ' + (trouves.length >= 1 && trouves.length <= 2
    ? MARQUE_MOTS_CLES + ' des ' + trouves[0].pluriel + ' et de tous les commerçants de proximité : ' + tous.filter((p) => p !== trouves[0].pluriel).join(', ')
    : MARQUE_MOTS_CLES + ' des commerçants de proximité : ' + tous.join(', ')) + FIN_MOTS_CLES
  const a = legende.trim() ? legende.split('\n\n') : []
  const iMoi = a.findIndex((x) => /^Moi c'est Paul/.test(x) || /je crée le site internet/i.test(x))
  if (iMoi >= 0) { a[iMoi] = para; return a.join('\n\n') }
  let i = a.findIndex((x) => /^(👉|👇|Écris|Ecris|Commente|Abonne|Tu n'es pas|Tu as un commerce|Envoie|Partage)/.test(x))
  if (i < 0) i = a.findIndex((x) => /^#/.test(x))
  if (i < 0) i = a.length
  a.splice(i, 0, para)
  return a.join('\n\n')
}
const legendeComplete = (c: { legende?: string | null; hashtags?: string | null }) =>
  [avecMotsCles(String(c.legende || ''), String(c.hashtags || '')), c.hashtags || ''].filter(Boolean).join('\n\n').slice(0, 2200)

async function parLots<T, R>(items: T[], taille: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += taille) out.push(...await Promise.all(items.slice(i, i + taille).map(f)))
  return out
}

// ── Page Facebook (v11, demande de Paul 22/12) : tout ce qui sort sur Instagram en réel (normal ou essai) est aussi
// publié en réel sur la Page Marchéo, avec la même vidéo et la même légende. Toujours avec le jeton de la Page,
// jamais depuis un profil personnel. Il faut la permission pages_manage_posts dans le jeton Meta.
const FB_DEPUIS = '2026-12-22T11:00:00Z' // passage automatique : réels Instagram publiés après cette date (avant : action facebook)
const FB_PAR_PASSAGE = 2
const debutLegende = (s: unknown) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80)
const droitManquant = (e: unknown) => {
  const c = (e as { code?: number }).code
  return c === 10 || c === 190 || c === 200 || /permission|pages_manage_posts/i.test(String((e as Error).message))
}

async function jetonPage(page: string, jeton: string): Promise<string> {
  const p = await graph('/' + page, jeton, { fields: 'access_token' })
  if (!p.access_token) throw Object.assign(new Error('Jeton de la Page introuvable (pages_show_list ?)'), { code: 200 })
  return String(p.access_token)
}

// Réels déjà présents sur la Page (pour ne jamais mettre deux fois la même vidéo, ex. partage automatique de Meta).
async function reelsPage(page: string, jp: string): Promise<{ id: string; d: string; t: number }[]> {
  const j = await graph('/' + page + '/video_reels', jp, { fields: 'id,description,created_time', limit: '80' })
  return (j.data || []).map((v: { id: string; description?: string; created_time?: string }) => ({ id: String(v.id), d: debutLegende(v.description), t: Date.parse(String(v.created_time || '')) || 0 }))
}

// Publications de la Page (v14) : un carrousel programmé dans Meta part souvent tout seul sur la Page, il n'est pas dans les réels.
async function publicationsPage(page: string, jp: string): Promise<{ id: string; d: string; t: number }[]> {
  const j = await graph('/' + page + '/posts', jp, { fields: 'id,message,created_time', limit: '50' })
  return (j.data || []).map((v: { id: string; message?: string; created_time?: string }) => ({ id: String(v.id), d: debutLegende(v.message), t: Date.parse(String(v.created_time || '')) || 0 }))
}

// Publication d'un réel sur la Page en 3 temps (API Reels de Facebook) : start, envoi par adresse (file_url), finish.
// La vidéo est soit une adresse publique, soit son contenu (l'adresse des vidéos d'Instagram est refusée par Facebook).
async function publierReelPage(page: string, jp: string, video: string | ArrayBuffer, description: string): Promise<string> {
  const s = await graphPost('/' + page + '/video_reels', jp, { upload_phase: 'start' })
  const vid = String(s.video_id || '')
  if (!vid) throw new Error('Facebook n’a pas donné d’identifiant vidéo')
  const r = await fetch('https://rupload.facebook.com/video-upload/v23.0/' + vid, { method: 'POST', signal: AbortSignal.timeout(60000),
    ...(typeof video === 'string' ? { headers: { Authorization: 'OAuth ' + jp, file_url: video } }
      : { headers: { Authorization: 'OAuth ' + jp, offset: '0', file_size: String(video.byteLength), 'Content-Type': 'application/octet-stream' }, body: video }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.success) throw new Error('Envoi de la vidéo à Facebook refusé : ' + String((j.debug_info && j.debug_info.message) || (j.error && j.error.message) || ('HTTP ' + r.status)).slice(0, 200))
  await graphPost('/' + page + '/video_reels', jp, { upload_phase: 'finish', video_id: vid, video_state: 'PUBLISHED', description })
  return vid
}

async function telecharger(u: string): Promise<ArrayBuffer> {
  const r = await fetch(u, { signal: AbortSignal.timeout(45000) })
  if (!r.ok) throw new Error('Fichier Instagram illisible : HTTP ' + r.status)
  return await r.arrayBuffer()
}

// Carrousel (v12) : les photos Instagram sont envoyées sans être publiées, puis réunies dans une seule publication de la Page.
async function publierCarrouselPage(page: string, jp: string, images: string[], message: string): Promise<string> {
  const params: Record<string, string> = { message }
  for (let i = 0; i < images.length; i++) {
    const f = new FormData()
    f.set('access_token', jp); f.set('published', 'false'); f.set('source', new Blob([await telecharger(images[i])], { type: 'image/jpeg' }), 'image.jpg')
    const r = await fetch('https://graph.facebook.com/v23.0/' + page + '/photos', { method: 'POST', body: f, signal: AbortSignal.timeout(60000) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.id) throw Object.assign(new Error('Photo refusée par Facebook : ' + String((j.error && j.error.message) || ('HTTP ' + r.status)).slice(0, 200)), { code: j.error && j.error.code })
    params['attached_media[' + i + ']'] = JSON.stringify({ media_fbid: String(j.id) })
  }
  return String((await graphPost('/' + page + '/feed', jp, params)).id)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'POST seulement' })
  const url = Deno.env.get('SUPABASE_URL')!
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const { data: cxData, error: cxErr } = await service.from('social_meta_connexion').select('jeton,ig_user_id,page_id,cle_cron,detail').eq('id', 1).single()
  if (cxErr || !cxData) return json(500, { error: 'connexion introuvable (migration ?)' })
  const cx = cxData as Cx

  // ── autorisation
  const cleCron = req.headers.get('x-cle-cron')
  if (!(cleCron && cleCron === cx.cle_cron)) {
    const auth = req.headers.get('Authorization') || ''
    const jwt = auth.replace(/^Bearer\s+/i, '')
    const { data: u } = await service.auth.getUser(jwt)
    if (!u || !u.user) return json(401, { error: 'connexion admin requise' })
    const { data: role } = await service.from('roles_utilisateurs').select('role').eq('user_id', u.user.id).eq('role', 'admin').maybeSingle()
    if (!role) return json(403, { error: 'réservé à l’admin' })
  }

  let corps: Record<string, unknown> = {}
  try { corps = await req.json() } catch (_e) { corps = {} }
  const action = String(corps.action || '')
  if (!cx.jeton) return json(400, { error: 'Aucun jeton Meta enregistré : ajoutez-le dans « Connexions ».' })
  const jeton = cx.jeton

  const noter = async (champs: Record<string, unknown>) => {
    await service.from('social_meta_connexion').update({ ...champs, maj: new Date().toISOString() }).eq('id', 1)
  }

  try {
    if (action === 'verifier') {
      const moi = await graph('/me', jeton, { fields: 'id,name' })
      let page_id = cx.page_id, ig_user_id = cx.ig_user_id, page_nom = null, ig: Record<string, unknown> | null = null
      try {
        const comptes = await graph('/me/accounts', jeton, { fields: 'id,name,instagram_business_account{id,username,followers_count,media_count}', limit: '50' })
        const p = (comptes.data || []).find((x: { instagram_business_account?: unknown }) => x.instagram_business_account) || (comptes.data || [])[0]
        if (p) { page_id = p.id; page_nom = p.name; if (p.instagram_business_account) { ig = p.instagram_business_account; ig_user_id = String((ig as { id: string }).id) } }
      } catch (_e) {
        // jeton de Page : /me est la Page elle-même
        const p = await graph('/' + moi.id, jeton, { fields: 'id,name,instagram_business_account{id,username,followers_count,media_count}' })
        page_id = p.id; page_nom = p.name
        if (p.instagram_business_account) { ig = p.instagram_business_account; ig_user_id = String(p.instagram_business_account.id) }
      }
      let expire: string | null = null
      try {
        const dbg = await graph('/debug_token', jeton, { input_token: jeton })
        const e = dbg.data && dbg.data.expires_at
        expire = e ? new Date(e * 1000).toISOString() : null
      } catch (_e) { /* facultatif */ }
      const detail = { compte: moi.name, page: page_nom, instagram: ig, verifie_le: new Date().toISOString() }
      await noter({ statut: ig_user_id ? 'connecte' : 'sans_instagram', page_id, ig_user_id, detail, expire_le: expire })
      return json(200, { ok: true, statut: ig_user_id ? 'connecte' : 'sans_instagram', detail, expire_le: expire })
    }

    if (!cx.ig_user_id) return json(400, { error: 'Compte Instagram inconnu : lancez d’abord « Vérifier la connexion ».' })
    const ig = cx.ig_user_id

    if (action === 'synchro') {
      const max = Math.min(Number(corps.max) || 150, 500)
      const medias: Record<string, unknown>[] = []
      let suivant: string | null = '/' + ig + '/media'
      let params: Record<string, string> = { fields: 'id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,thumbnail_url,media_url', limit: '50' }
      while (suivant && medias.length < max) {
        const page = await graph(suivant, jeton, params)
        medias.push(...(page.data || []))
        suivant = page.paging && page.paging.next ? page.paging.next : null
        params = {}
      }
      const lignes = await parLots(medias.slice(0, max), 6, async (m: Record<string, unknown>) => {
        const produit = String(m.media_product_type || '')
        const ins = await insights(String(m.id), produit, jeton)
        const stats = {
          vues: n(ins.views), portee: n(ins.reach), likes: n(ins.likes) ?? n(m.like_count), commentaires: n(ins.comments) ?? n(m.comments_count),
          partages: n(ins.shares), enregistrements: n(ins.saved), interactions: n(ins.total_interactions),
          duree_moy_s: ins.ig_reels_avg_watch_time ? Math.round(ins.ig_reels_avg_watch_time / 100) / 10 : null,
        }
        const leg = String(m.caption || '')
        return {
          ig_media_id: String(m.id),
          titre: (leg.split('\n')[0] || 'Publication Instagram').slice(0, 120),
          format: produit === 'REELS' ? 'reel' : (m.media_type === 'CAROUSEL_ALBUM' ? 'carrousel' : (produit === 'STORY' ? 'story' : 'post')),
          statut: 'publie',
          legende: leg.slice(0, 5000),
          publie_le: m.timestamp,
          lien: m.permalink,
          couverture: m.thumbnail_url || m.media_url || null,
          stats, stats_maj: new Date().toISOString(), source: 'meta',
        }
      })
      // upsert sans écraser le travail fait dans le studio (titre, accroche, script…) : on ne met à jour que les champs Meta
      let crees = 0, maj = 0
      for (const l of lignes) {
        const { data: ex } = await service.from('social_contenus').select('id,statut,stats').eq('ig_media_id', l.ig_media_id).maybeSingle()
        let id: number
        if (ex) {
          // les valeurs absentes chez Meta (null) ne doivent pas effacer celles déjà connues (import CSV, saisie)
          const fusion: Record<string, unknown> = { ...(ex.stats || {}) }
          for (const [k, v] of Object.entries(l.stats)) if (v != null) fusion[k] = v
          await service.from('social_contenus').update({ stats: fusion, stats_maj: l.stats_maj, lien: l.lien, publie_le: l.publie_le, couverture: l.couverture,
            statut: ex.statut === 'analyse' || ex.statut === 'archive' ? ex.statut : 'publie' }).eq('id', ex.id)
          id = ex.id; maj++
        } else {
          const { data: c, error } = await service.from('social_contenus').insert(l).select('id').single()
          if (error || !c) continue
          id = c.id; crees++
        }
        await service.from('social_contenus_stats').insert({ contenu_id: id, vues: l.stats.vues, portee: l.stats.portee, likes: l.stats.likes,
          commentaires: l.stats.commentaires, partages: l.stats.partages, enregistrements: l.stats.enregistrements, source: 'meta' })
      }
      let compte = null
      try { compte = await graph('/' + ig, jeton, { fields: 'username,followers_count,follows_count,media_count' }) } catch (_e) { /* facultatif */ }
      const avecVues = lignes.filter((l) => l.stats.vues != null || l.stats.portee != null).length
      const statsRefusees = lignes.length > 0 && avecVues === 0
      await noter({ derniere_synchro: new Date().toISOString(), statut: 'connecte', detail: { ...cx.detail, instagram: compte || (cx.detail as Record<string, unknown>).instagram, stats_refusees: statsRefusees } })
      return json(200, { ok: true, lus: lignes.length, crees, maj, avec_stats: avecVues, stats_refusees: statsRefusees, compte })
    }

    if (action === 'veille') {
      const { data: comptes } = await service.from('social_veille').select('id,cle').eq('plateforme', 'instagram').eq('actif', true).limit(60)
      const res = await parLots(comptes || [], 4, async (c: { id: number; cle: string }) => {
        const u = String(c.cle).replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/.*$/, '').toLowerCase()
        if (!/^[a-z0-9._]{2,30}$/.test(u)) return { id: c.id, ok: false, erreur: 'pseudo invalide' }
        try {
          const champs = (extra: string) => `business_discovery.username(${u}){username,name,biography,followers_count,media_count,media.limit(25){id,caption,like_count,comments_count,timestamp,permalink,media_product_type,media_type${extra}}}`
          let j
          try { j = await graph('/' + ig, jeton, { fields: champs(',media_url,thumbnail_url') }) }
          catch (e) { if ((e as { code?: number }).code === 190) throw e; j = await graph('/' + ig, jeton, { fields: champs('') }) }
          const b = j.business_discovery || {}
          const pubs = ((b.media && b.media.data) || []).map((m: Record<string, unknown>) => ({
            id: m.id, t: m.timestamp, lien: m.permalink, type: m.media_product_type || m.media_type,
            likes: m.like_count ?? null, coms: m.comments_count ?? null, leg: String(m.caption || '').slice(0, 600),
            img: m.thumbnail_url || (m.media_type === 'VIDEO' ? null : m.media_url) || null,
          }))
          await service.from('social_veille').update({ nom: b.name || null, profil: { pseudo: b.username, bio: b.biography, abonnes: b.followers_count, publications: b.media_count },
            publications: pubs, maj: new Date().toISOString() }).eq('id', c.id)
          return { id: c.id, ok: true, publications: pubs.length }
        } catch (e) { return { id: c.id, ok: false, erreur: String((e as Error).message).slice(0, 160) } }
      })
      return json(200, { ok: true, comptes: res })
    }

    if (action === 'hashtags') {
      const tags = (Array.isArray(corps.tags) ? corps.tags : []).map((t: unknown) => String(t).replace(/^#/, '').toLowerCase()).filter((t: string) => /^[a-z0-9_àâçéèêëîïôûùüÿœ]{2,40}$/.test(t)).slice(0, 8)
      const res = await parLots(tags, 3, async (t: string) => {
        try {
          const s = await graph('/ig_hashtag_search', jeton, { user_id: ig, q: t })
          const hid = s.data && s.data[0] && s.data[0].id
          if (!hid) return { tag: t, ok: false, erreur: 'introuvable' }
          const top = await graph('/' + hid + '/top_media', jeton, { user_id: ig, fields: 'id,caption,like_count,comments_count,permalink,media_type,timestamp', limit: '25' })
          return { tag: t, ok: true, medias: (top.data || []).map((m: Record<string, unknown>) => ({ lien: m.permalink, likes: m.like_count ?? null, coms: m.comments_count ?? null, t: m.timestamp, type: m.media_type, leg: String(m.caption || '').slice(0, 220) })) }
        } catch (e) { return { tag: t, ok: false, erreur: String((e as Error).message).slice(0, 160) } }
      })
      return json(200, { ok: true, resultats: res })
    }

    if (action === 'media') {
      // Adresse de lecture fraîche d'une de nos vidéos (l'adresse de Meta expire au bout de quelques heures).
      const id = String(corps.ig_media_id || '')
      if (!/^\d{5,25}$/.test(id)) return json(400, { error: 'ig_media_id invalide' })
      const m = await graph('/' + id, jeton, { fields: 'media_url,thumbnail_url,permalink,caption,media_type,owner{id}' })
      if (m.owner && String(m.owner.id) !== ig) return json(403, { error: 'pas une de nos publications' })
      return json(200, { ok: true, media_url: m.media_url || null, thumbnail_url: m.thumbnail_url || null, permalink: m.permalink || null })
    }

    if (action === 'depot') {
      // Dépôt d'une vidéo depuis le PC : renvoie une adresse d'envoi à usage unique (valable 2 h) pour le fichier,
      // crée ou complète la fiche du Studio. Le réel passe en « programmé » seulement quand le fichier est arrivé
      // (social_prive.reel_programmer, appelée après l'envoi).
      const nomFichier = String(corps.nom || 'video.mp4').toLowerCase().endsWith('.mov') ? '.mov' : '.mp4'
      let id = Number(corps.contenu_id) || 0
      const champs: Record<string, unknown> = {}
      for (const k of ['titre', 'accroche', 'legende', 'hashtags', 'notes']) if (typeof corps[k] === 'string') champs[k] = String(corps[k]).slice(0, 5000)
      if (corps.format === 'reel' || corps.format === 'reel_essai') { champs.format = corps.format; champs.essai = corps.format === 'reel_essai' }
      if (typeof corps.date_prevue === 'string' && !isNaN(Date.parse(String(corps.date_prevue)))) champs.date_prevue = new Date(String(corps.date_prevue)).toISOString()
      if (typeof corps.parent_id === 'number') champs.parent_id = corps.parent_id
      if (!id) {
        const { data: c, error } = await service.from('social_contenus').insert({ titre: champs.titre || 'Réel du PC', format: 'reel', statut: 'pret', source: 'pc', ...champs }).select('id').single()
        if (error || !c) return json(500, { error: 'fiche non créée : ' + (error && error.message) })
        id = c.id
      } else {
        const { data: ex } = await service.from('social_contenus').select('id,ig_media_id,statut').eq('id', id).maybeSingle()
        if (!ex) return json(404, { error: 'fiche introuvable' })
        if (ex.ig_media_id) return json(409, { error: 'déjà publié' })
      }
      const chemin = 'pc/reel-' + id + '-' + Date.now() + nomFichier
      const { data: s, error: se } = await service.storage.from('social-videos').createSignedUploadUrl(chemin)
      if (se || !s) return json(500, { error: 'adresse d’envoi : ' + (se && se.message) })
      // Couverture facultative (image JPEG à part, jamais incrustée dans la vidéo) : 2e adresse d'envoi.
      let couv: { chemin: string; upload_url: string } | null = null
      if (corps.couverture === true) {
        const cheminCouv = 'pc/couv-' + id + '-' + Date.now() + '.jpg'
        const { data: sc, error: sce } = await service.storage.from('social-videos').createSignedUploadUrl(cheminCouv)
        if (sce || !sc) return json(500, { error: 'adresse d’envoi de la couverture : ' + (sce && sce.message) })
        couv = { chemin: cheminCouv, upload_url: sc.signedUrl }
        champs.couverture = url + '/storage/v1/object/public/social-videos/' + cheminCouv
      }
      await service.from('social_contenus').update({ ...champs, statut: 'pret', fichier: url + '/storage/v1/object/public/social-videos/' + chemin, publication: { etat: 'attente_fichier', chemin, le: new Date().toISOString() } }).eq('id', id)
      return json(200, { ok: true, contenu_id: id, chemin, upload_url: s.signedUrl, couverture: couv })
    }

    if (action === 'original') {
      // Envoi d'une vidéo d'origine depuis le PC (sans toucher au Studio) : adresse d'envoi valable 2 h dans social-rushes,
      // rattachée à une ligne de social_videos_pc.
      const vid = Number(corps.video_id) || 0
      const { data: v } = await service.from('social_videos_pc').select('id,nom').eq('id', vid).maybeSingle()
      if (!v) return json(404, { error: 'video_id introuvable dans social_videos_pc' })
      const ext = (String(v.nom || '').toLowerCase().match(/\.(mp4|mov|m4a|mp3|wav|webm)$/) || ['.mp4'])[0]
      const chemin = 'pc/video-' + vid + '-' + Date.now() + ext
      const { data: s, error: se } = await service.storage.from('social-rushes').createSignedUploadUrl(chemin)
      if (se || !s) return json(500, { error: 'adresse d’envoi : ' + (se && se.message) })
      await service.from('social_videos_pc').update({ url: url + '/storage/v1/object/public/social-rushes/' + chemin }).eq('id', vid)
      return json(200, { ok: true, video_id: vid, chemin, upload_url: s.signedUrl })
    }

    // ── Page Facebook (v11) : réels Instagram publiés (normaux et essais) → réel sur la Page.
    const versFacebook = async (ids: number[] | null): Promise<Record<string, unknown>[]> => {
      const out: Record<string, unknown>[] = []
      if (!cx.page_id) return [{ erreur: 'Page Facebook inconnue : lancez « Vérifier la connexion ».' }]
      let q = service.from('social_contenus').select('id,legende,hashtags,fichier,format,publication,publie_le,ig_media_id')
        .eq('statut', 'publie').not('ig_media_id', 'is', null).is('lien_fb', null).in('format', ['reel', 'reel_essai', 'carrousel'])
      q = ids ? q.in('id', ids) : q.gte('publie_le', FB_DEPUIS)
      const { data } = await q.order('publie_le').limit(60)
      const liste = (data || []).filter((c: { publication: unknown }) => {
        const fb = ((c.publication || {}) as Record<string, any>).fb
        return !fb || !fb.etat || (ids !== null && fb.etat === 'erreur')
      }).slice(0, ids ? 12 : FB_PAR_PASSAGE)
      if (!liste.length) return out
      const erreurConnexion = async (e: unknown) => {
        await noter({ detail: { ...cx.detail, fb_erreur: String((e as Error).message).slice(0, 240), fb_erreur_le: new Date().toISOString() } })
        return { erreur: 'Facebook : ' + String((e as Error).message).slice(0, 160) }
      }
      let jp: string, deja: { id: string; d: string; t: number }[]
      try { jp = await jetonPage(cx.page_id, jeton); deja = await reelsPage(cx.page_id, jp) }
      catch (e) { return [await erreurConnexion(e)] }
      let reussi = false
      for (const c of liste) {
        const pub = (c.publication || {}) as Record<string, unknown>
        const noterFb = (fb: Record<string, unknown>, lien?: string) => service.from('social_contenus')
          .update({ publication: { ...pub, fb: { ...fb, le: new Date().toISOString() } }, ...(lien ? { lien_fb: lien } : {}) }).eq('id', c.id)
        const description = legendeComplete(c)
        // déjà sur la Page (même début de légende, posté à moins de 40 min de la sortie Instagram) : on note le lien, rien n'est republié
        const t = Date.parse(String(c.publie_le || '')) || 0
        // (comparé à la légende complète et à la légende d'origine : le paragraphe de mots-clés n'est pas dans ce que Meta partage)
        const debuts = [debutLegende(description), debutLegende(c.legende)]
        const memePublication = (v: { d: string; t: number }) => !!v.d && debuts.includes(v.d) && Math.abs(v.t - t) < 40 * 60000
        const ex = deja.find(memePublication)
        if (ex) { await noterFb({ etat: 'publie', video: ex.id, deja: true }, 'https://www.facebook.com/reel/' + ex.id); out.push({ id: c.id, deja_sur_facebook: ex.id }); continue }
        try {
          if (c.format === 'carrousel') {
            const exPost = (await publicationsPage(cx.page_id, jp)).find(memePublication)
            if (exPost) { await noterFb({ etat: 'publie', post: exPost.id, deja: true }, 'https://www.facebook.com/' + exPost.id); out.push({ id: c.id, deja_sur_facebook: exPost.id }); continue }
            const m = await graph('/' + c.ig_media_id, jeton, { fields: 'children{media_url,media_type}' })
            const images = ((m.children && m.children.data) || []).filter((x: { media_type?: string; media_url?: string }) => x.media_type === 'IMAGE' && x.media_url).map((x: { media_url: string }) => x.media_url)
            if (!images.length) throw new Error('Carrousel sans photo lisible sur Instagram')
            const post = await publierCarrouselPage(cx.page_id, jp, images, description)
            await noterFb({ etat: 'publie', post }, 'https://www.facebook.com/' + post)
            out.push({ id: c.id, facebook: post }); reussi = true; continue
          }
          // réel programmé dans Meta : pas de fichier au Studio, on reprend la vidéo d'Instagram
          let video: string | ArrayBuffer = String(c.fichier || '')
          if (!video) {
            const m = await graph('/' + c.ig_media_id, jeton, { fields: 'media_url' })
            if (!m.media_url) throw new Error('Vidéo indisponible sur Instagram')
            video = await telecharger(String(m.media_url))
          }
          const vid = await publierReelPage(cx.page_id, jp, video, description)
          await noterFb({ etat: 'publie', video: vid }, 'https://www.facebook.com/reel/' + vid)
          out.push({ id: c.id, facebook: vid }); reussi = true
        } catch (e) {
          // droit manquant (jeton sans pages_manage_posts…) : rien n'est marqué sur la fiche, on réessaiera après la reconnexion
          if (droitManquant(e)) { out.push(await erreurConnexion(e)); break }
          await noterFb({ etat: 'erreur', erreur: String((e as Error).message).slice(0, 240) })
          out.push({ id: c.id, erreur: String((e as Error).message).slice(0, 120) })
        }
      }
      if (reussi && (cx.detail || {} as Record<string, unknown>).fb_erreur) await noter({ detail: { ...cx.detail, fb_erreur: null, fb_erreur_le: null } })
      return out
    }

    if (action === 'facebook') {
      const ids = (Array.isArray(corps.ids) ? corps.ids : []).map(Number).filter((x: number) => Number.isInteger(x) && x > 0).slice(0, 50)
      if (!ids.length) return json(400, { error: 'ids manquants' })
      return json(200, { ok: true, facebook: await versFacebook(ids) })
    }

    if (action === 'publier') {
      // Réels « programmé » du Studio dont l'heure est passée. Deux temps (Meta traite la vidéo avant de la publier) :
      // 1) création du conteneur, 2) au passage suivant, publication quand le conteneur est prêt.
      // Une seule tentative de publication : en cas d'échec, l'état passe à « erreur » et rien n'est renvoyé.
      // Exception (règle de Paul, 12/12) : un réel d'essai qui bloque repart une fois en réel normal (publication.repli).
      const prefixe = url + '/storage/v1/object/public/social-videos/'
      const permis = (u: string) => u.startsWith(prefixe) || AUTRES_ORIGINES.some((p) => u.startsWith(p))
      const { data: aFaire } = await service.from('social_contenus').select('id,titre,legende,hashtags,fichier,couverture,format,essai,publication,date_prevue,script')
        .eq('statut', 'programme').lte('date_prevue', new Date().toISOString()).is('ig_media_id', null).order('date_prevue').limit(6)
      const res: Record<string, unknown>[] = []
      for (const c of aFaire || []) {
        const pub = (c.publication || {}) as Record<string, unknown>
        const maj = (p: Record<string, unknown>) => service.from('social_contenus').update({ publication: { ...pub, ...p, le: new Date().toISOString() } }).eq('id', c.id)
        const essai = c.format === 'reel_essai' && !pub.repli
        // Essai bloqué : on repart au passage suivant sans trial_params (réel normal). Sinon : erreur.
        const echec = (erreur: string) => essai
          ? maj({ etat: 'repli', repli: true, conteneur: null, erreur_essai: erreur, erreur: null })
          : maj({ etat: 'erreur', erreur })
        if (['publie', 'erreur', 'publication'].includes(String(pub.etat || ''))) continue
        try {
          if (!pub.conteneur && c.format === 'carrousel') {
            // Carrousel : une image par conteneur enfant, puis le conteneur CAROUSEL qui porte la légende.
            const imgs = (((c.script || {}) as Record<string, any>).carrousel || {}).images
            const liste = (Array.isArray(imgs) ? imgs : []).map(String).filter((u: string) => permis(u) && /\.jpe?g$/i.test(u))
            if (liste.length < 2 || liste.length > 10) { await maj({ etat: 'erreur', erreur: 'Carrousel : il faut de 2 à 10 images JPEG déposées.' }); res.push({ id: c.id, erreur: 'images' }); continue }
            const enfants: string[] = []
            for (const u of liste) enfants.push(String((await graphPost('/' + ig + '/media', jeton, { image_url: u, is_carousel_item: 'true' })).id))
            const legende = legendeComplete(c)
            const k = await conteneurIA(ig, jeton, { media_type: 'CAROUSEL', children: enfants.join(','), caption: legende })
            await maj({ etat: 'conteneur', conteneur: k.id, enfants, essai: false, ia: k.ia, cree_le: new Date().toISOString() })
            res.push({ id: c.id, conteneur: k.id, carrousel: enfants.length }); continue
          }
          if (!pub.conteneur) {
            if (!c.fichier || !permis(String(c.fichier))) { await maj({ etat: 'erreur', erreur: 'Aucune vidéo déposée dans la fiche.' }); res.push({ id: c.id, erreur: 'vidéo' }); continue }
            const legende = legendeComplete(c)
            const params: Record<string, string> = { media_type: 'REELS', video_url: String(c.fichier), caption: legende, share_to_feed: 'true' }
            // Couverture déposée dans le Studio (image à part) : Instagram l'affiche sans toucher à la vidéo.
            if (c.couverture && permis(String(c.couverture)) && /\.jpe?g$/i.test(String(c.couverture))) params.cover_url = String(c.couverture)
            if (essai) params.trial_params = JSON.stringify({ graduation_strategy: 'MANUAL' })
            const k = await conteneurIA(ig, jeton, params)
            await maj({ etat: 'conteneur', conteneur: k.id, essai, ia: k.ia, cree_le: new Date().toISOString() })
            res.push({ id: c.id, conteneur: k.id }); continue
          }
          const st = await graph('/' + pub.conteneur, jeton, { fields: 'status_code,status' })
          if (st.status_code === 'IN_PROGRESS') {
            const age = Date.now() - new Date(String(pub.cree_le || pub.le || Date.now())).getTime()
            if (age > 90 * 60000) await echec('Meta n’a pas fini de traiter la vidéo en 90 minutes.')
            res.push({ id: c.id, attente: true }); continue
          }
          if (st.status_code !== 'FINISHED') { await echec('Vidéo refusée par Meta : ' + String(st.status || st.status_code).slice(0, 200)); res.push({ id: c.id, erreur: st.status_code }); continue }
          // verrou : un seul passage peut publier ce conteneur (jamais deux fois la même vidéo)
          const { data: pris } = await service.from('social_contenus').update({ publication: { ...pub, etat: 'publication', le: new Date().toISOString() } })
            .eq('id', c.id).eq('publication->>etat', 'conteneur').eq('publication->>conteneur', String(pub.conteneur)).select('id')
          if (!pris || !pris.length) { res.push({ id: c.id, deja: true }); continue }
          let m
          try { m = await graphPost('/' + ig + '/media_publish', jeton, { creation_id: String(pub.conteneur) }) }
          catch (e) { await echec('Publication refusée : ' + String((e as Error).message).slice(0, 200)); res.push({ id: c.id, erreur: 'publish' }); continue }
          let infos: Record<string, unknown> = {}
          try { infos = await graph('/' + m.id, jeton, { fields: 'permalink,timestamp,thumbnail_url,media_url' }) } catch (_e) { /* facultatif */ }
          await service.from('social_contenus').update({ ig_media_id: String(m.id), lien: infos.permalink || null, publie_le: infos.timestamp || new Date().toISOString(),
            couverture: infos.thumbnail_url || (c.format === 'carrousel' ? (infos.media_url || c.couverture) : null) || null, statut: 'publie', source: 'admin',
            publication: { ...pub, etat: 'publie', media: m.id, le: new Date().toISOString() } }).eq('id', c.id)
          res.push({ id: c.id, publie: m.id })
        } catch (e) {
          if ((e as { code?: number }).code === 190) throw e
          await echec(String((e as Error).message).slice(0, 240))
          res.push({ id: c.id, erreur: String((e as Error).message).slice(0, 120) })
        }
      }
      // Page Facebook (v11) : après Instagram, sans jamais bloquer ni retarder la publication Instagram.
      let facebook: Record<string, unknown>[] = []
      try { facebook = await versFacebook(null) } catch (e) { facebook = [{ erreur: String((e as Error).message).slice(0, 160) }] }
      return json(200, { ok: true, resultats: res, facebook })
    }

    return json(400, { error: 'action inconnue' })
  } catch (e) {
    const err = e as Error & { code?: number }
    if (err.code === 190) await noter({ statut: 'jeton_expire' })
    return json(502, { error: 'Meta : ' + String(err.message).slice(0, 300), code: err.code || null })
  }
})
