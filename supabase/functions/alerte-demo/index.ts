// Alerte « nouvelle démo » (17/12/2026, demande de Paul : être prévenu tout de suite pour rappeler le prospect).
//
// Déclenchée par le trigger AFTER INSERT public.commercants (fonction public.alerte_nouvelle_demo, pg_net),
// en-tête x-surveillance-secret = secret vault surveillance_secret (le même que la surveillance).
// Envoie à Paul, par les canaux déjà en place pour la surveillance :
//   - un SMS (Twilio, numéro surveillance.reglages 'tel_alerte')
//   - un e-mail (Resend, RELANCES_EQUIPE_EMAIL ou marcheo.contact@gmail.com)
// Pas d'alerte pour : les démos créées sur un compte admin (démos faites à la main par Paul), les boutiques
// sans compte (créées depuis l'admin), les comptes de test (@example.com, @marcheo.test…), les boutiques supprimées.
// Une seule alerte par boutique (table public.alertes_demo). Aucun appel à l'IA, coût = un SMS.
// Corps : { commercant_id } ; { commercant_id, essai: true } calcule le message sans rien envoyer.
import postgres from "npm:postgres@3";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const SITE = "https://www.xn--marcho-fva.fr";
const TEST = /@(example\.(com|org|net)|marcheo\.test|test\.(com|fr))$|^test[+@.]/i;

const METIERS: Record<string, string> = {
  boucherie: "boucherie", boulangerie: "boulangerie", fromagerie: "fromagerie", primeur: "primeur", traiteur: "traiteur",
  epicerie: "épicerie", poissonnerie: "poissonnerie", caviste: "caviste", fleuriste: "fleuriste", restaurant: "restaurant",
  charcuterie: "charcuterie", chocolaterie: "chocolaterie", autre: "autre métier",
};

async function envoyerSms(texte: string) {
  const [reg] = await sql`select valeur->>'numero' n from surveillance.reglages where cle = 'tel_alerte'`;
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID"), tok = Deno.env.get("TWILIO_AUTH_TOKEN"), from = Deno.env.get("TWILIO_PHONE_NUMBER");
  if (!reg?.n || !sid || !tok || !from) return "sms non configuré";
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${sid}:${tok}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: reg.n, From: from, Body: texte.slice(0, 480) }),
  });
  return r.ok ? "sms envoyé" : `sms refusé (${r.status})`;
}

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]!));

async function envoyerEmail(sujet: string, lignes: [string, string, string?][], intro = "Une nouvelle démo vient d'être créée sur Marchéo. À rappeler vite !") {
  const cle = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("RESEND_FROM");
  const to = Deno.env.get("RELANCES_EQUIPE_EMAIL") || "marcheo.contact@gmail.com";
  if (!cle || !from) return "e-mail non configuré";
  const corps = lignes.map(([k, v, lien]) =>
    `<tr><td style="padding:4px 12px 4px 0;color:#666">${esc(k)}</td><td style="padding:4px 0"><b>${lien ? `<a href="${esc(lien)}">${esc(v)}</a>` : esc(v)}</b></td></tr>`).join("");
  const html = `<div style="font:15px/1.5 system-ui"><p>${esc(intro)}</p><table>${corps}</table></div><p style="color:#888;font:12px system-ui">Alerte automatique « nouvelle démo »</p>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject: sujet.slice(0, 120), html }),
  });
  return r.ok ? "e-mail envoyé" : `e-mail refusé (${r.status})`;
}

Deno.serve(async (req) => {
  const [s] = await sql`select decrypted_secret v from vault.decrypted_secrets where name = 'surveillance_secret'`;
  if (!s?.v || req.headers.get("x-surveillance-secret") !== s.v) return json({ ok: false, raison: "non autorisé" }, 401);
  const corps = await req.json().catch(() => ({}));
  if (corps.demande_id) return await alerteDemandePaul(String(corps.demande_id), corps.essai === true);
  const id = String(corps.commercant_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, raison: "commercant_id manquant" }, 400);
  const essai = corps.essai === true;

  const [c] = await sql`
    select c.id, c.slug, c.nom_boutique, c.business_type, c.business_config->>'label_metier' label_metier, c.ville,
           c.telephone, c.email, c.offre, c.code_promo_utilise, c.auth_user_id, c.supprime_at, c.created_at,
           exists(select 1 from public.roles_utilisateurs r where r.user_id = c.auth_user_id and r.role = 'admin') compte_admin
    from public.commercants c where c.id = ${id}`;
  if (!c) return json({ ok: false, raison: "boutique introuvable" }, 404);

  const exclusion = !c.auth_user_id ? "créée sans compte (admin)" : c.compte_admin ? "démo faite par Paul (compte admin)"
    : c.supprime_at ? "boutique supprimée" : TEST.test(c.email || "") ? "compte de test" : null;
  if (exclusion) return json({ ok: true, envoye: false, raison: exclusion });

  const metier = c.label_metier || METIERS[c.business_type] || c.business_type || "métier ?";
  const lien = `${SITE}/${c.slug}`;
  const tel = (c.telephone || "").trim();
  const sms = `Nouvelle démo Marchéo : ${c.nom_boutique} (${metier}${c.ville ? ", " + c.ville : ""}). ` +
    `Tél : ${tel || "non donné"}. E-mail : ${c.email || "?"}. Démo : ${lien}`;
  const lignes: [string, string, string?][] = [
    ["Boutique", c.nom_boutique || "?"],
    ["Métier", metier],
    ["Ville", c.ville || "non donnée"],
    ["Téléphone", tel || "non donné", tel ? "tel:" + tel.replace(/[^\d+]/g, "") : undefined],
    ["E-mail", c.email || "?", c.email ? "mailto:" + c.email : undefined],
    ["Offre choisie", c.offre || "?"],
    ...(c.code_promo_utilise ? [["Code promo", c.code_promo_utilise] as [string, string]] : []),
    ["Démo", lien, lien],
    ["CRM", "Ouvrir l'admin", `${SITE}/admin.html`],
  ];
  const sujet = `📞 Nouvelle démo : ${c.nom_boutique} (${metier}${c.ville ? ", " + c.ville : ""})${tel ? " · " + tel : ""}`;
  if (essai) return json({ ok: true, essai: true, sms, sujet, lignes });

  // Une seule alerte par boutique, même si le trigger est rejoué.
  const pris = await sql`insert into public.alertes_demo(commercant_id) values (${id}) on conflict do nothing returning commercant_id`;
  if (!pris.length) return json({ ok: true, envoye: false, raison: "déjà alerté" });
  const [rSms, rMail] = await Promise.all([envoyerSms(sms), envoyerEmail(sujet, lignes)]);
  await sql`update public.alertes_demo set resultat = ${rSms + " · " + rMail} where commercant_id = ${id}`;
  return json({ ok: true, envoye: true, sms: rSms, email: rMail });
});

// « Paul prépare ma démo » (17/12/2026) : un commerçant sans photos sous la main laisse son téléphone
// à l'étape photos de l'inscription (table public.demandes_demo_paul). Paul est prévenu tout de suite.
// Plafond : 20 alertes par jour, pour qu'un abus ne coûte pas une pluie de SMS.
async function alerteDemandePaul(id: string, essai: boolean) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, raison: "demande_id manquant" }, 400);
  const [d] = await sql`select * from public.demandes_demo_paul where id = ${id}`;
  if (!d) return json({ ok: false, raison: "demande introuvable" }, 404);
  if (d.alerte && !essai) return json({ ok: true, envoye: false, raison: "déjà alerté" });
  const metier = METIERS[d.business_type] || d.business_type || "métier ?";
  const tel = (d.telephone || "").trim();
  const sms = `Paul, prépare une démo : ${d.nom_boutique || "boutique ?"} (${metier}${d.ville ? ", " + d.ville : ""}). ` +
    `Tél : ${tel}.${d.lien ? " Lien : " + d.lien : ""}${d.email ? " E-mail : " + d.email : ""}`;
  const lienOk = d.lien && /^https?:\/\//i.test(d.lien) ? d.lien : undefined;
  const lignes: [string, string, string?][] = [
    ["Boutique", d.nom_boutique || "?"],
    ["Métier", metier],
    ["Ville", d.ville || "non donnée"],
    ["Téléphone", tel, "tel:" + tel.replace(/[^\d+]/g, "")],
    ["E-mail", d.email || "non donné", d.email ? "mailto:" + d.email : undefined],
    ["Lien (Google, Insta, site…)", d.lien || "non donné", lienOk],
    ...(d.message ? [["Message", d.message] as [string, string]] : []),
  ];
  const sujet = `🛠 Démo à préparer : ${d.nom_boutique || "boutique ?"} (${metier}${d.ville ? ", " + d.ville : ""}) · ${tel}`;
  if (essai) return json({ ok: true, essai: true, sms, sujet, lignes });
  const [{ n }] = await sql`select count(*)::int n from public.demandes_demo_paul where alerte is not null and created_at > now() - interval '1 day'`;
  if (n >= 20) {
    await sql`update public.demandes_demo_paul set alerte = 'plafond du jour atteint' where id = ${id}`;
    return json({ ok: true, envoye: false, raison: "plafond du jour" });
  }
  const [rSms, rMail] = await Promise.all([envoyerSms(sms), envoyerEmail(sujet, lignes, "Un commerçant demande que tu prépares sa démo (il n'avait pas ses photos). Rappelle-le vite !")]);
  await sql`update public.demandes_demo_paul set alerte = ${rSms + " · " + rMail} where id = ${id}`;
  return json({ ok: true, envoye: true, sms: rSms, email: rMail });
}
