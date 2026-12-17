// Bloque les robots d'entraînement des IA et les logiciels qui aspirent les sites.
// Les robots de recherche restent autorisés (Googlebot, Bingbot, OAI-SearchBot,
// ChatGPT-User, Claude-User, Claude-SearchBot, PerplexityBot…) pour garder le
// référencement et la visibilité dans les assistants IA.
const BLOQUES = /(GPTBot|ClaudeBot|anthropic-ai|CCBot|Bytespider|meta-externalagent|FacebookBot|Amazonbot|cohere-ai|cohere-training|Diffbot|ImagesiftBot|omgili|Timpibot|PanguBot|AI2Bot|img2dataset|PetalBot|HTTrack|SiteSucker|WebCopier|Offline Explorer|WebZIP|Teleport Pro|WebReaper|Website Downloader)/i;

// Fichiers internes du dépôt (code serveur, scripts SQL, notes de travail) :
// ils n'ont rien à faire en ligne. On répond « introuvable ».
const INTERNES = /^\/(?:supabase\/|scripts\/|generate-catalogue\/|marcheo-a-deposer\/|\.claude\/|\.git|docs\/[^/]+\.md$|[^/]+\.(?:sql|md)$|(?:progress\.txt|tasks\.json|middleware\.js|package\.json|package-lock\.json|vercel\.json)$)/i;

export const config = {
  // Pas sur robots.txt (les robots doivent pouvoir lire l'interdiction),
  // ni sur les images, vidéos et polices (inutile et coûteux).
  matcher: '/((?!robots\\.txt$)(?!.*\\.(?:png|jpe?g|webp|gif|svg|ico|mp4|webm|woff2?|ttf)$).*)',
};

export default function middleware(request) {
  const chemin = new URL(request.url).pathname;
  if (INTERNES.test(chemin)) {
    return new Response('Page introuvable.', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  const ua = request.headers.get('user-agent') || '';
  if (BLOQUES.test(ua)) {
    return new Response('Accès refusé aux robots de collecte.', {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
}
