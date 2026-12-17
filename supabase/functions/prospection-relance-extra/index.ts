// Relance supplémentaire des associations de commerçants (demande de Paul, 17/12/2026).
// Fonction à part : ni le robot agent-prospection ni prospection-partenaires ne sont modifiés.
// Envoie le texte validé par Paul aux lignes programmées dans prospection_relances_extra :
//  - prospect_id   → associations du robot (agent_prospects), désinscription du robot ;
//  - partenaire_id → associations de prospection_partenaires (mails des 4-6/11), désinscription ?u=<id>.
//
// POST (header x-agent-secret, même secret que agent-prospection) :
//   {}                      → envoie les relances dont l'heure est passée (5 au plus par passage)
//   { test: "a@b.fr" }      → envoie un exemple à cette adresse, sans rien enregistrer
//   { test: "a@b.fr", source: "partenaire" } → idem avec une association de prospection_partenaires
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const RESEND_API_KEY = env("RESEND_API_KEY");
const SIGNATURE_NOM = env("SIGNATURE_NOM", "Paul Merieult");
const SIGNATURE_ROLE = env("SIGNATURE_ROLE", "Fondateur");
const SIGNATURE_TEL = env("SIGNATURE_TEL");
const ADRESSE_ENVOI = (env("RESEND_FROM").match(/<([^>]+)>/)?.[1] ?? env("RESEND_FROM")) || "onboarding@resend.dev";
const FROM = env("PROSPECTION_FROM", `${SIGNATURE_NOM} — Marchéo <${ADRESSE_ENVOI}>`);
const OWNER_EMAIL = env("OWNER_EMAIL", "marcheo.contact@gmail.com");
const REPLY_TO = env("PROSPECTION_REPLY_TO", OWNER_EMAIL);
const URL_ROBOT = env("SUPABASE_URL") + "/functions/v1/agent-prospection";
const URL_PARTENAIRES = env("SUPABASE_URL") + "/functions/v1/prospection-partenaires";

// deno-lint-ignore no-explicit-any
type Any = any;

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const ville = (v: string | null) => v ? v.replace(/\s*\d{5}$/, "").toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) : "";
const lienDesinscription = (p: Any) => p.partenaire
  ? `${URL_PARTENAIRES}?u=${p.id}`
  : `${URL_ROBOT}?action=desinscription&t=${p.unsubscribe_token}`;
const signature = () => [`${SIGNATURE_NOM}, ${SIGNATURE_ROLE}, Marchéo`, SIGNATURE_TEL, "marchéo.fr"].filter(Boolean).join("\n");

function rediger(p: Any) {
  const v = ville(p.ville);
  const sujet = v ? `Pour les adhérents de ${v} en 2027` : "Pour vos adhérents en 2027";
  const corps = `${p.contact_nom ? `Bonjour ${p.contact_nom},` : "Bonjour,"}

Je vous avais écrit il y a quelques semaines au sujet d'un tarif partenaire pour les adhérents de votre association. Je me permets de revenir vers vous avant la nouvelle année.

Cette année encore, beaucoup de commerçants ont laissé 25 à 30 % de chaque commande aux plateformes. Avec Marchéo, chacun a sa boutique en ligne à son nom, sans commission, dès 19 €/mois.

Vos adhérents ont un tarif partenaire dégressif sur l'installation : plus ils sont nombreux à nous rejoindre, plus la remise est forte, jusqu'à -50 % à partir de 10 commerçants. Et chacun a 2 mois d'abonnement offerts.

Si vous préparez votre programme 2027, je peux vous présenter tout ça en 15 minutes, par téléphone ou en visio. Une réponse d'une ligne me suffit pour caler un moment, ou pour ne plus vous écrire.

Bien cordialement,
${signature()}`;
  return { sujet, corps };
}

function html(corps: string, p: Any) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const paras = corps.split(/\n{2,}/).map((b) => `<p style="margin:0 0 14px">${esc(b).replace(/\n/g, "<br>")}</p>`).join("");
  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222;max-width:600px">${paras}
<p style="margin:24px 0 0;font-size:12px;color:#888">Vous recevez ce message car vos coordonnées professionnelles sont publiées en ligne.
<a href="${lienDesinscription(p)}" style="color:#888">Ne plus recevoir de messages de Marchéo</a> ou répondez « stop ».</p></div>`;
}

async function envoyer(a: string, p: Any) {
  const { sujet, corps } = rediger(p);
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: FROM, to: [a], reply_to: REPLY_TO || undefined, subject: sujet,
      text: `${corps}\n\n—\nVous recevez ce message car vos coordonnées professionnelles sont publiées en ligne. Pour ne plus rien recevoir : ${lienDesinscription(p)} ou répondez « stop ».`,
      html: html(corps, p),
      headers: { "List-Unsubscribe": `<${lienDesinscription(p)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Resend ${r.status}: ${JSON.stringify(data)}`);
  return { sujet, corps, id: data.id ?? null };
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const { data: attendu } = await sb.rpc("agent_prospection_secret");
    if (!attendu || req.headers.get("x-agent-secret") !== attendu) return json({ error: "Unauthorized" }, 401);
    const body = await req.json().catch(() => ({}));

    if (body.test) {
      const source = body.source === "partenaire" ? "partenaire_id" : "prospect_id";
      const { data: l } = await sb.from("prospection_relances_extra").select("agent_prospects(*), prospection_partenaires(*)")
        .not(source, "is", null).order("envoyer_le").limit(1).single();
      const p = (l as Any).agent_prospects ?? { ...(l as Any).prospection_partenaires, partenaire: true };
      const r = await envoyer(String(body.test), p);
      return json({ test: body.test, sujet: r.sujet, desinscription: lienDesinscription(p) });
    }

    const { data: mode } = await sb.from("prospection_etat").select("valeur").eq("cle", "mode").maybeSingle();
    if (mode?.valeur?.valeur !== "live") return json({ skip: "robot en pause" });

    const { data: lot } = await sb.from("prospection_relances_extra").select("id, agent_prospects(*), prospection_partenaires(*)")
      .is("envoye_le", null).is("annule", null).lte("envoyer_le", new Date().toISOString()).order("envoyer_le").limit(5);
    const bilan: Any[] = [];
    for (const l of (lot ?? []) as Any[]) {
      const p = l.agent_prospects ?? (l.prospection_partenaires ? { ...l.prospection_partenaires, partenaire: true } : null);
      // Une réponse ou une désinscription depuis la programmation : on n'envoie pas.
      const statutOk = p?.partenaire ? p.statut === "envoye" : p?.statut === "termine";
      if (!p?.email || !statutOk) {
        await sb.from("prospection_relances_extra").update({ annule: `statut ${p?.statut ?? "inconnu"}` }).eq("id", l.id);
        bilan.push({ nom: p?.nom, annule: p?.statut });
        continue;
      }
      try {
        const r = await envoyer(p.email, p);
        if (!p.partenaire) {
          await sb.from("prospection_messages").insert({ prospect_id: p.id, canal: "email", sens: "sortant", etape: "relance_extra", sujet: r.sujet, corps: r.corps, resend_id: r.id });
          await sb.from("agent_prospects").update({ dernier_envoi_at: new Date().toISOString() }).eq("id", p.id);
        }
        await sb.from("prospection_relances_extra").update({ envoye_le: new Date().toISOString(), resend_id: r.id }).eq("id", l.id);
        bilan.push({ nom: p.nom, envoye: true });
      } catch (e) {
        await sb.from("prospection_relances_extra").update({ erreur: (e as Error).message }).eq("id", l.id);
        bilan.push({ nom: p.nom, erreur: (e as Error).message });
      }
    }
    return json({ envoyes: bilan });
  } catch (e) {
    console.error("[prospection-relance-extra]", e);
    return json({ error: (e as Error).message }, 500);
  }
});
