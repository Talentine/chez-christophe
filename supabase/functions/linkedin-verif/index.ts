// Edge Function: linkedin-verif
// Vérifie le jeton LinkedIn (secret LINKEDIN_ACCESS_TOKEN) sans rien publier
// et renvoie l'URN de la personne (à mettre dans LINKEDIN_PERSON_URN).
// Appel : POST, header x-agent-secret (même secret que agent-prospection).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (req) => {
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: secret } = await supabase.rpc('agent_prospection_secret');
  if (!secret || req.headers.get('x-agent-secret') !== secret) return new Response('interdit', { status: 403 });
  const token = Deno.env.get('LINKEDIN_ACCESS_TOKEN');
  const urnConfig = Deno.env.get('LINKEDIN_PERSON_URN') ?? null;
  if (!token) return Response.json({ jeton: false, urn_config: urnConfig });
  const r = await fetch('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${token}` } });
  const corps = await r.json().catch(() => null);
  return Response.json({
    jeton: true,
    statut: r.status,
    urn: corps?.sub ? `urn:li:person:${corps.sub}` : null,
    nom: corps?.name ?? null,
    urn_config: urnConfig,
  });
});
