// resend-check : outil de diagnostic désactivé le 17/12/2026 (audit de sécurité).
// Il affichait publiquement la configuration des domaines Resend. L'ancienne version vérifiait
// les domaines via https://api.resend.com/domains avec RESEND_API_KEY ; à réactiver derrière l'admin si besoin.
Deno.serve(() => new Response(JSON.stringify({ error: 'desactivee' }), { status: 410, headers: { 'Content-Type': 'application/json' } }));
