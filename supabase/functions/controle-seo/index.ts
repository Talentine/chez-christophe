// Contrôle SEO/IA du soir — version sans IA (17/12/2026). Remplace la tâche planifiée Claude
// « Contrôle SEO/IA du soir » (mêmes vérifications, mêmes règles de Paul du 29/11, 04/12 et 12/12/2026).
// Lecture seule : rien n'est modifié sur le site. Coût : 0 $.
// Cron pg « controle-seo » (18 h 21, heure de Paris en hiver), en-tête x-surveillance-secret.
// Vérifie : 1. l'article de chaque boutique payée (dans le sitemap, indexable, dans llms.txt, lien vers la boutique
// avant le premier <h2>) et l'absence de section « Nos clients » sur /blog ; 2. la page de chaque boutique payée
// (indexable, nom dans le <title>) ; 3. les articles du jour (indexables, dans le sitemap et llms.txt ; alerte si
// aucun article ni aujourd'hui ni hier) ; 4. robots.txt et llms.txt (robots de recherche des IA non bloqués).
// Prévient Paul par e-mail SEULEMENT s'il y a une anomalie. Bilan noté dans public.taches_api_conso (tache 'controle-seo').
import postgres from "npm:postgres@3";

const SITE = "https://xn--marcho-fva.fr";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Robots de RECHERCHE des assistants IA (visibilité dans ChatGPT, Claude, Perplexity). Les robots d'entraînement
// (GPTBot, ClaudeBot…) sont volontairement interdits depuis le 15/12/2026 : ne pas les signaler.
const ROBOTS_IA = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot"];

async function page(url: string): Promise<{ ok: boolean; code: number; t: string }> {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "MarcheoControleSEO/1.0" } });
      const t = await r.text();
      if (r.ok) return { ok: true, code: r.status, t };
      if (i === 1) return { ok: false, code: r.status, t };
    } catch { if (i === 1) return { ok: false, code: 0, t: "" }; }
    await dormir(30_000);
  }
  return { ok: false, code: 0, t: "" };
}
const indexable = (t: string) => /<meta\s+name=["']robots["']\s+content=["']index/i.test(t);
const sansAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const chemin = (u: string) => u.replace(/^https?:\/\/[^/]+/, "").replace(/\/$/, "");

// robots.txt : un robot est bloqué si son groupe (ou le groupe * quand il n'a pas le sien) contient « Disallow: / ».
function robotsBloques(txt: string): string[] {
  const groupes: { agents: string[]; regles: string[] }[] = [];
  let cur: { agents: string[]; regles: string[] } | null = null;
  for (const ligne of txt.split(/\r?\n/)) {
    const l = ligne.replace(/#.*/, "").trim();
    const m = l.match(/^(user-agent|disallow|allow)\s*:\s*(.*)$/i);
    if (!m) continue;
    if (/user-agent/i.test(m[1])) {
      if (!cur || cur.regles.length) { cur = { agents: [], regles: [] }; groupes.push(cur); }
      cur.agents.push(m[2].trim().toLowerCase());
    } else if (cur) cur.regles.push(`${m[1].toLowerCase()}:${m[2].trim()}`);
  }
  return ROBOTS_IA.filter((bot) => {
    const g = groupes.find((x) => x.agents.includes(bot.toLowerCase())) || groupes.find((x) => x.agents.includes("*"));
    return !!g && g.regles.includes("disallow:/");
  });
}

Deno.serve(async (req) => {
  const [s] = await sql`select decrypted_secret v from vault.decrypted_secrets where name = 'surveillance_secret'`;
  if (!s?.v || req.headers.get("x-surveillance-secret") !== s.v) return json({ ok: false, raison: "non autorisé" }, 401);
  const corps = await req.json().catch(() => ({}));
  const essai = corps.essai === true; // essai : bilan renvoyé, rien n'est envoyé ni noté

  const anomalies: string[] = [];
  const [sitemap, llms, robots, blog] = await Promise.all([page(`${SITE}/sitemap.xml`), page(`${SITE}/llms.txt`), page(`${SITE}/robots.txt`), page(`${SITE}/blog`)]);
  const locs = [...sitemap.t.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  const dansSitemap = (p: string) => locs.some((l) => chemin(l) === p);
  const dansLlms = (p: string) => llms.t.includes(`${SITE}${p}`) || llms.t.includes(`marchéo.fr${p}`) || new RegExp(`\\(${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`).test(llms.t);

  // 4. Fichiers des IA
  if (!robots.ok) anomalies.push(`robots.txt ne répond pas (${robots.code})`);
  else { const b = robotsBloques(robots.t); if (b.length) anomalies.push(`robots.txt bloque ${b.join(", ")}`); }
  if (!llms.ok) anomalies.push(`llms.txt ne répond pas (${llms.code})`);
  if (!sitemap.ok) anomalies.push(`sitemap.xml ne répond pas (${sitemap.code})`);

  // 1 et 2. Boutiques payées
  const boutiques = await sql`select slug, nom_boutique from public.commercants
    where actif and abonnement_actif and supprime_at is null
      and coalesce(is_fixture,false) = false and coalesce(est_demo_ambassadeur,false) = false
      and abonnement_debut <= (now() at time zone 'Europe/Paris')::date - 1
    order by abonnement_debut`;
  let articlesBoutiquesOk = 0;
  for (const b of boutiques) {
    const art = locs.map(chemin).find((p) => p.startsWith(`/blog/${b.slug}`));
    if (!art) anomalies.push(`${b.nom_boutique} : aucun article /blog/${b.slug}… dans le sitemap`);
    else {
      const a = await page(`${SITE}${art}`);
      const pb: string[] = [];
      if (!a.ok) pb.push(`la page ne répond pas (${a.code})`);
      else {
        if (!indexable(a.t)) pb.push("pas indexable");
        // Haut de l'article : du titre <h1> au premier intertitre de l'article (<h2 id=…> ; l'encadré
        // publicitaire placé sous le titre a un <h2> sans id, qui ne compte pas).
        const corpsArticle = a.t.slice(Math.max(0, a.t.search(/<h1[\s>]/i)));
        const idx = corpsArticle.search(/<h2\s[^>]*id=/i);
        const avantH2 = idx >= 0 ? corpsArticle.slice(0, idx) : corpsArticle.split(/<h2[\s>]/i)[0];
        const lien = new RegExp(`href=["'](https?://(xn--marcho-fva\\.fr|marchéo\\.fr|www\\.xn--marcho-fva\\.fr))?/${b.slug}["'/?#]`, "i");
        if (!lien.test(avantH2)) pb.push("pas de lien vers la boutique en haut de l'article");
      }
      if (!dansLlms(art)) pb.push("absent de llms.txt");
      if (pb.length) anomalies.push(`Article de ${b.nom_boutique} (${art}) : ${pb.join(", ")}`); else articlesBoutiquesOk++;
    }
    const p = await page(`${SITE}/${b.slug}`);
    if (!p.ok) anomalies.push(`Page de ${b.nom_boutique} : ne répond pas (${p.code})`);
    else {
      const titre = (p.t.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || "";
      const pb: string[] = [];
      if (!indexable(p.t)) pb.push("pas indexable");
      if (!sansAccents(titre).includes(sansAccents(b.nom_boutique))) pb.push(`nom absent du titre (« ${titre.slice(0, 80)} »)`);
      if (pb.length) anomalies.push(`Page de ${b.nom_boutique} : ${pb.join(", ")}`);
    }
  }
  if (blog.ok && /(nos commer[cç]ants|nos clients|ils nous font confiance)/i.test(blog.t.replace(/<[^>]+>/g, " ")))
    anomalies.push("La page /blog a une section du type « Nos clients » qui regroupe les boutiques (Paul ne veut pas)");

  // 3. Articles du jour : les plus récents de /blog, datés par leur datePublished.
  const jour = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const hier = new Date(Date.now() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const liens = [...new Set([...blog.t.matchAll(/href="(\/blog\/[^"#?]+)"/g)].map((m) => m[1].replace(/\/$/, "")))].slice(0, 8);
  const duJour: string[] = [];
  let hierTrouve = false;
  for (const l of liens) {
    const a = await page(`${SITE}${l}`);
    const date = (a.t.match(/"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})/) || [])[1];
    if (date === hier) hierTrouve = true;
    if (date !== jour) continue;
    duJour.push(l);
    const pb: string[] = [];
    if (!a.ok) pb.push(`ne répond pas (${a.code})`);
    if (a.ok && !indexable(a.t)) pb.push("pas indexable");
    if (!dansSitemap(l)) pb.push("absent du sitemap");
    if (!dansLlms(l)) pb.push("absent de llms.txt");
    if (pb.length) anomalies.push(`Article du jour ${l} : ${pb.join(", ")}`);
  }
  if (!duJour.length && !hierTrouve) anomalies.push("Aucun nouvel article ni aujourd'hui ni hier (PC éteint ou limite atteinte ?)");

  const bilan = `${boutiques.length} boutiques payées, ${articlesBoutiquesOk} articles OK avec lien en haut ; ` +
    `${duJour.length} article(s) aujourd'hui${duJour.length ? "" : " (PC éteint ou limite possible)"} ; ` +
    `robots IA ${robots.ok && !robotsBloques(robots.t).length ? "OK" : "à vérifier"} ; ${anomalies.length} anomalie(s)`;
  if (essai) return json({ ok: true, essai: true, bilan, anomalies, duJour });

  let envoi = "";
  if (anomalies.length) {
    const cle = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("RESEND_FROM");
    const to = Deno.env.get("RELANCES_EQUIPE_EMAIL") || "marcheo.contact@gmail.com";
    if (cle && from) {
      const esc = (x: string) => x.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]!));
      const html = `<div style="font:15px/1.5 system-ui"><p>Contrôle SEO du soir : ${anomalies.length} chose(s) à regarder.</p><ul>${anomalies.map((a) => `<li>${esc(a)}</li>`).join("")}</ul><p style="color:#666">${esc(bilan)}</p><p>Pour corriger : colle ce message dans Claude.</p></div>`;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject: `SEO Marchéo : ${anomalies[0]}`.slice(0, 120), html }),
      });
      envoi = r.ok ? "e-mail envoyé" : `e-mail refusé (${r.status})`;
    } else envoi = "e-mail non configuré";
  }
  await sql`insert into public.taches_api_conso(tache, appels, cout_usd, bilan) values ('controle-seo', 0, 0, ${bilan + (envoi ? ` (${envoi})` : "")})`;
  return json({ ok: true, bilan, anomalies, envoi });
});
