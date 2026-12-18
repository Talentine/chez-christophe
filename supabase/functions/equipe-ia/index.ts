// Équipe IA de Marchéo (17/12/2026) : le Directeur IA et ses agents spécialisés.
//
// Ajout pur : cette fonction ne modifie aucun agent existant. Elle lit les données par public.ia_lire
// (liste fermée, lecture seule) et ne touche aux files d'entrée des agents existants (social_veille,
// social_cibles, social_contenus en « idée », crm_taches) que par public.ia_executer, après la validation de Paul.
//
// Actions (POST JSON) :
//   message  { texte, projet_id? }            admin : Paul écrit au Directeur (nouveau projet ou suite d'un projet)
//   valider  { validation_id, decision }      admin : accepter / refuser une action proposée par un agent
//   arreter  { projet_id }                    admin : arrête un projet et annule ses tâches
//   budget   { projet_id }                    admin : +2 $ sur le budget d'un projet bloqué
//   verifier                                  admin ou cron : petit appel de test à l'API Claude
//   traiter                                   cron (x-equipe-secret) ou admin : fait avancer les tâches prêtes
//
// Garde-fous : plafonds jour / mois / total API (ia_budget), budget par projet, profondeur de délégation,
// nombre de tâches par projet, essais, reprises et tours par tâche, verrou anti-chevauchement, refus des doublons.
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";

// deno-lint-ignore no-explicit-any
type Any = any;

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const WORKSPACE = Deno.env.get("ANTHROPIC_WORKSPACE_ID") || "wrkspc_019yz4UBN6Q8hpjoyPMJRkEW"; // identifiant wrkspc_… (pas secret)

// $ par million de jetons ; recherche web : 10 $ les 1 000.
const PRIX: Record<string, { in: number; out: number; cw5: number; cw1h: number; cr: number }> = {
  "claude-opus-5-5": { in: 4, out: 20, cw5: 5, cw1h: 8, cr: 0.2 },
  "claude-sonnet-5-5": { in: 2, out: 10, cw5: 2.5, cw1h: 4, cr: 0.1 },
};
const PRIX_RECHERCHE = 0.01;
const FENETRE_MS = 45_000; // on ne commence plus d'appel à Claude après 45 s de passage
const TOURS_MAX = 30; // appels à Claude par tâche
const REPRISES_MAX = 4; // retours d'attente de sous-tâches par tâche
const RAPPELS_MAX = 2; // relances « termine avec rendre_resultat »
const RESULTAT_MAX = 8000; // caractères d'un résultat transmis à un autre agent

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const coupe = (s: string, n = RESULTAT_MAX) => (s.length > n ? s.slice(0, n) + "\n[… coupé]" : s);
const parisMaintenant = () => new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris" });

function client() {
  const cle = Deno.env.get("ANTHROPIC_API_KEY");
  if (!cle) throw new Error("secret ANTHROPIC_API_KEY absent dans Supabase");
  return new Anthropic({
    apiKey: cle,
    defaultHeaders: { "anthropic-workspace-id": WORKSPACE },
    timeout: 90_000,
    maxRetries: 0, // un échec compte comme un essai (3 au plus) : pas de double attente dans le même passage
  });
}

// ───────────────────────────── Accès ─────────────────────────────
async function estAdmin(req: Request) {
  const jeton = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jeton) return null;
  const { data } = await sb.auth.getUser(jeton);
  const id = data?.user?.id;
  if (!id) return null;
  const { data: r } = await sb.from("roles_utilisateurs").select("role").eq("user_id", id).eq("role", "admin").maybeSingle();
  return r ? id : null;
}

async function estCron(req: Request) {
  const s = req.headers.get("x-equipe-secret");
  if (!s) return false;
  const { data } = await sb.rpc("ia_secret");
  return !!data && s === data;
}

// ───────────────────────────── Outils ─────────────────────────────
const TYPES_ACTIONS = ["veille_compte", "cible_sociale", "studio_idee", "crm_tache", "publicite", "publication", "envoi", "modification_site", "autre"];

function definitionsOutils(agent: Any, tache: Any, agentsIa: Any[]) {
  const codes = agentsIa.filter((a) => !["directeur", "verificateur"].includes(a.code) && a.code !== agent.code).map((a) => a.code);
  const simple = tache.genre !== "mission"; // une question ou une relecture ne délègue pas et ne propose rien
  const defs: Record<string, Any> = {
    lire_donnees: {
      name: "lire_donnees",
      description: "Lit des données réelles de Marchéo (lecture seule). Sources permises pour toi : " + agent.sources.join(", ") +
        ". Options : jours (1 à 180), limite (1 à 50), domaine (pour la source memoire).",
      input_schema: {
        type: "object",
        properties: {
          source: { type: "string", enum: agent.sources },
          jours: { type: "integer" },
          limite: { type: "integer" },
          domaine: { type: "string" },
        },
        required: ["source"],
      },
    },
    deleguer: {
      name: "deleguer",
      description: "Confie une mission précise à un autre agent de l'équipe. Elle démarre tout de suite, ou après d'autres missions (apres = leurs numéros). " +
        "Tu recevras tous les résultats dans un prochain message : quand tu as fini de déléguer, termine ton tour par une phrase courte, sans appeler rendre_resultat.",
      input_schema: {
        type: "object",
        properties: {
          agent: { type: "string", enum: codes },
          titre: { type: "string", description: "Titre court de la mission" },
          consigne: { type: "string", description: "Ce qu'il faut produire exactement, le format attendu, les contraintes" },
          apres: { type: "array", items: { type: "integer" }, description: "Numéros des missions dont celle-ci a besoin (optionnel)" },
        },
        required: ["agent", "titre", "consigne"],
      },
    },
    demander: {
      name: "demander",
      description: "Pose une question précise à un autre agent de l'équipe (par exemple un chiffre, un avis d'expert). " +
        "Tu recevras la réponse dans un prochain message : termine ton tour par une phrase courte après avoir posé tes questions.",
      input_schema: {
        type: "object",
        properties: { agent: { type: "string", enum: codes }, question: { type: "string" } },
        required: ["agent", "question"],
      },
    },
    question_paul: {
      name: "question_paul",
      description: "Pose UNE question à Paul quand une information indispensable manque et que personne dans l'équipe ne peut la trouver. Le projet attend sa réponse.",
      input_schema: { type: "object", properties: { question: { type: "string" } }, required: ["question"] },
    },
    noter_memoire: {
      name: "noter_memoire",
      description: "Enregistre un fait durable dans la mémoire commune de l'équipe (décision, résultat, chiffre de référence). Pas de données personnelles.",
      input_schema: {
        type: "object",
        properties: {
          domaine: { type: "string", enum: ["positionnement", "offre", "marketing", "commercial", "publicite", "donnees", "technique", "decisions", "resultats"] },
          cle: { type: "string", description: "Identifiant court en minuscules" },
          contenu: { type: "string" },
        },
        required: ["domaine", "cle", "contenu"],
      },
    },
    proposer_action: {
      name: "proposer_action",
      description: "Propose une action concrète que Paul validera ou refusera. Rien n'est fait sans son accord. Types branchés (exécutés après accord) : " +
        "veille_compte {compte, plateforme, nom} ajoute un compte à la veille ; cible_sociale {compte, plateforme, nom, metier, ville} ajoute un commerçant aux cibles de l'extension Marchéo Social ; " +
        "studio_idee {titre, format reel|carrousel|post, accroche, notes} crée une idée dans le Studio ; crm_tache {cle, titre, echeance AAAA-MM-JJ} ajoute un rappel au CRM. " +
        "Les autres types (publicite, publication, envoi, modification_site, autre) sont seulement présentés à Paul, qui les fera lui-même.",
      input_schema: {
        type: "object",
        properties: {
          type: { type: "string", enum: TYPES_ACTIONS },
          titre: { type: "string", description: "Ce que l'action fait, en une phrase" },
          details: { type: "object" },
        },
        required: ["type", "titre", "details"],
      },
    },
    ecrire_script_studio: {
      name: "ecrire_script_studio",
      description: "Enregistre le script complet d'une fiche du Studio créée par l'Équipe IA (après accord de Paul) et la range dans la bonne colonne : " +
        "« À tourner » si Paul doit se filmer ou enregistrer sa voix, « En montage » si la vidéo ou le carrousel peut être fabriqué sans lui.",
      input_schema: {
        type: "object",
        properties: {
          fiche_id: { type: "integer" },
          funnel: { type: "string", enum: ["TOFU", "MOFU", "BOFU"] },
          hooks: { type: "array", items: { type: "string" }, description: "5 accroches différentes, en vraies phrases, la meilleure en premier" },
          corps: {
            type: "object",
            description: "3 parties A, B, C : chacune { type (ex. Problème, Exemple, Déroulé, Preuve, Sécurité), texte }",
            properties: {
              A: { type: "object", properties: { type: { type: "string" }, texte: { type: "string" } }, required: ["type", "texte"] },
              B: { type: "object", properties: { type: { type: "string" }, texte: { type: "string" } }, required: ["type", "texte"] },
              C: { type: "object", properties: { type: { type: "string" }, texte: { type: "string" } }, required: ["type", "texte"] },
            },
            required: ["A", "B", "C"],
          },
          appel: { type: "string", description: "Fin de la vidéo : identité de Paul + appel à l'action" },
          cta_partage: { type: "string", description: "Phrase « Envoie cette vidéo à ton [métier] »" },
          legende: { type: "string", description: "Légende Instagram complète" },
          plans: { type: "string", description: "Ce qu'on voit à l'écran, étape par étape (captures, plans, textes)" },
          pret_a_monter: { type: "boolean", description: "true seulement si rien ne demande la voix ni le visage de Paul (texte à l'écran, captures, images, carrousel)" },
        },
        required: ["fiche_id", "funnel", "hooks", "corps", "appel", "legende", "plans", "pret_a_monter"],
      },
    },
    rendre_resultat: {
      name: "rendre_resultat",
      description: "Rend le résultat final de ta tâche (texte complet, en Markdown simple). Après cet outil, ta tâche est terminée.",
      input_schema: { type: "object", properties: { resultat: { type: "string" } }, required: ["resultat"] },
    },
  };
  const liste: Any[] = [];
  if (tache.genre === "redaction") return [defs.lire_donnees, defs.ecrire_script_studio, defs.rendre_resultat];
  for (const o of agent.outils as string[]) {
    if (o === "recherche_web") continue;
    if (simple && ["deleguer", "demander", "proposer_action", "question_paul"].includes(o)) continue;
    if (o === "question_paul" && (agent.code !== "directeur" || tache.parent_id)) continue;
    if (defs[o]) liste.push(defs[o]);
  }
  if ((agent.outils as string[]).includes("recherche_web")) {
    liste.push({ type: "web_search_20260318", name: "web_search", max_uses: 5, user_location: { type: "approximate", country: "FR", timezone: "Europe/Paris" } });
  }
  return liste;
}

// ───────────────────────────── Contexte ─────────────────────────────
async function contexteCommun() {
  const [{ data: agents }, { data: memoire }, { data: reglages }] = await Promise.all([
    sb.from("ia_agents").select("code, nom, genre, role, consigne, modele, outils, sources").eq("actif", true).order("ordre"),
    sb.from("ia_memoire").select("domaine, cle, contenu").in("domaine", ["regles_paul", "positionnement", "offre"]).order("domaine").order("cle"),
    sb.from("ia_etat").select("valeur").eq("cle", "reglages").maybeSingle(),
  ]);
  return { agents: agents || [], memoire: memoire || [], reglages: reglages?.valeur || {} };
}

function systeme(agent: Any, ctx: Any) {
  const equipe = ctx.agents.filter((a: Any) => a.genre === "ia").map((a: Any) => `- ${a.code} : ${a.nom}. ${a.role}`).join("\n");
  const existants = ctx.agents.filter((a: Any) => a.genre === "existant").map((a: Any) => `- ${a.nom} : ${a.role}`).join("\n");
  const memoire = ctx.memoire.map((m: Any) => `- [${m.domaine}/${m.cle}] ${m.contenu}`).join("\n");
  return `${agent.consigne}

ÉQUIPE IA DE MARCHÉO (agents à qui tu peux confier une mission ou poser une question) :
${equipe}

AGENTS ET AUTOMATISATIONS DÉJÀ EN PLACE (tu peux lire leurs données, jamais les modifier ni les remplacer) :
${existants}

MÉMOIRE COMMUNE (règles de Paul et faits de référence, à respecter) :
${memoire}

RÈGLES DE TRAVAIL :
- Écris en français, en vraies phrases claires. Pas d'em-dash, pas de formules elliptiques.
- Ne simule jamais un résultat : si une donnée ou un outil manque, dis-le. N'invente ni commerce, ni chiffre, ni source.
- Tu ne publies, n'envoies, ne dépenses et ne modifies rien. Une action concrète passe par proposer_action, et Paul décide.
- Sois économe : quelques lectures ciblées. Utilise la recherche web quand ta mission demande des noms, des sources ou des faits extérieurs à Marchéo, sinon évite-la. Budget du projet : ${ctx.reglages.budget_projet_usd ?? 2} $.
- Termine toujours ta tâche avec rendre_resultat.`;
}

function premierMessage(t: Any, projet: Any, deps: Any[], historique: string) {
  const lignes = [`Nous sommes le ${parisMaintenant()} (heure de Paris).`, `PROJET #${projet.id} : « ${projet.titre} »`, `Demande de Paul : ${projet.demande}`];
  if (historique) lignes.push(`Échanges précédents du projet avec Paul :\n${historique}`);
  const quoi = t.genre === "question" ? "QUESTION" : t.genre === "verification" ? "LIVRABLE À VÉRIFIER" : "TA MISSION";
  lignes.push(`${quoi} (tâche #${t.id}, demandée par ${t.demandeur}) : ${t.titre}\n${t.consigne}`);
  for (const d of deps) lignes.push(`Résultat de la mission #${d.id} (${d.agent}, ${d.titre}) dont tu as besoin :\n${coupe(d.resultat || d.erreur || "(pas de résultat)")}`);
  return lignes.join("\n\n");
}

// ───────────────────────────── Journal des échanges ─────────────────────────────
async function message(projet_id: number | null, tache_id: number | null, de: string, a: string | null, genre: string, texte: string, donnees: Any = {}) {
  await sb.from("ia_messages").insert({ projet_id, tache_id, de, a, genre, texte: coupe(texte, 20000), donnees });
}

// ───────────────────────────── Appel à Claude ─────────────────────────────
function preparerMessages(fil: Any[]) {
  // Un seul point de cache glissant : sur le dernier bloc du dernier message (toujours un message de Paul / du système).
  const msgs = JSON.parse(JSON.stringify(fil));
  for (const m of msgs) if (Array.isArray(m.content)) for (const c of m.content) delete c.cache_control;
  const dernier = msgs[msgs.length - 1];
  if (dernier?.role === "user" && Array.isArray(dernier.content) && dernier.content.length) {
    const c = dernier.content[dernier.content.length - 1];
    if (c.type === "text" || c.type === "tool_result") c.cache_control = { type: "ephemeral" };
  }
  return msgs;
}

function ajouterUser(fil: Any[], blocs: Any[]) {
  const d = fil[fil.length - 1];
  if (d?.role === "user") d.content = [...(Array.isArray(d.content) ? d.content : [{ type: "text", text: String(d.content) }]), ...blocs];
  else fil.push({ role: "user", content: blocs });
}

async function appelerClaude(agent: Any, t: Any, sys: string, outils: Any[], fil: Any[]) {
  const c = client();
  const corps: Any = {
    model: agent.modele,
    max_tokens: 16000,
    system: [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }],
    tools: outils,
    messages: preparerMessages(fil),
    output_config: { effort: "medium" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  };
  const r: Any = await c.beta.messages.create(corps);
  const u = r.usage || {};
  const p = PRIX[r.model] || PRIX[agent.modele] || PRIX["claude-opus-5-5"];
  const cw5 = u.cache_creation?.ephemeral_5m_input_tokens ?? u.cache_creation_input_tokens ?? 0;
  const cw1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const rech = u.server_tool_use?.web_search_requests ?? 0;
  const cout = ((u.input_tokens || 0) * p.in + (u.output_tokens || 0) * p.out + cw5 * p.cw5 + cw1h * p.cw1h + (u.cache_read_input_tokens || 0) * p.cr) / 1e6 + rech * PRIX_RECHERCHE;
  await sb.rpc("ia_noter_conso", {
    p_projet: t.projet_id, p_tache: t.id, p_agent: agent.code, p_modele: r.model || agent.modele,
    p_entree: u.input_tokens || 0, p_sortie: u.output_tokens || 0, p_cw: cw5 + cw1h, p_cr: u.cache_read_input_tokens || 0,
    p_recherches: rech, p_cout: Math.round(cout * 10000) / 10000,
  });
  return r;
}

// ───────────────────────────── Exécution des outils ─────────────────────────────
type Etat = { attendre: boolean; fini: boolean; resultat?: string; bloqueePaul?: boolean; verification?: boolean };

async function executerOutil(b: Any, agent: Any, t: Any, projet: Any, ctx: Any, etat: Etat): Promise<string> {
  const x = b.input || {};
  const reg = ctx.reglages;
  switch (b.name) {
    case "lire_donnees": {
      if (!agent.sources.includes(x.source)) return JSON.stringify({ erreur: "source non permise pour toi" });
      const p: Any = {};
      for (const k of ["jours", "limite", "domaine"]) if (x[k] !== undefined) p[k] = x[k];
      const { data, error } = await sb.rpc("ia_lire", { p_source: x.source, p });
      return coupe(JSON.stringify(error ? { erreur: error.message } : data), 30000);
    }
    case "deleguer":
    case "demander": {
      const genre = b.name === "deleguer" ? "mission" : "question";
      const cible = ctx.agents.find((a: Any) => a.code === x.agent && a.genre === "ia");
      if (!cible || ["directeur", "verificateur"].includes(x.agent) || x.agent === agent.code) return "Refusé : agent inconnu ou non permis.";
      if (t.profondeur + 1 > (reg.profondeur_max ?? 3)) return "Refusé : profondeur de délégation maximale atteinte. Fais-le toi-même ou rends ce que tu as.";
      const { count } = await sb.from("ia_taches").select("id", { count: "exact", head: true }).eq("projet_id", t.projet_id);
      if ((count || 0) >= (reg.taches_max_projet ?? 25)) return "Refusé : nombre maximal de tâches pour ce projet atteint.";
      const consigne = String(genre === "mission" ? x.consigne : x.question || "").trim();
      if (consigne.length < 10) return "Refusé : consigne trop vague.";
      const { data: doublon } = await sb.from("ia_taches").select("id").eq("projet_id", t.projet_id).eq("agent", x.agent).eq("consigne", consigne).limit(1);
      if (doublon?.length) return `Refusé : la même demande existe déjà (tâche #${doublon[0].id}).`;
      let apres: number[] = Array.isArray(x.apres) ? x.apres.map(Number).filter(Number.isFinite) : [];
      if (apres.length) {
        const { data: ok } = await sb.from("ia_taches").select("id").eq("projet_id", t.projet_id).in("id", apres);
        apres = (ok || []).map((o: Any) => o.id);
      }
      const titre = String(x.titre || consigne).slice(0, 140);
      const { data: n, error } = await sb.from("ia_taches").insert({
        projet_id: t.projet_id, parent_id: t.id, agent: x.agent, demandeur: agent.code, genre, titre, consigne,
        depend_de: apres, profondeur: t.profondeur + 1, statut: apres.length ? "attente" : "prete",
      }).select("id").single();
      if (error) return "Erreur : " + error.message;
      await message(t.projet_id, n.id, agent.code, x.agent, genre === "mission" ? "delegation" : "question",
        genre === "mission" ? `${titre}\n\n${consigne}` : consigne, { apres });
      etat.attendre = true;
      return `${genre === "mission" ? "Mission" : "Question"} #${n.id} confiée à ${cible.nom}${apres.length ? `, démarre après ${apres.map((i) => "#" + i).join(", ")}` : ""}.`;
    }
    case "question_paul": {
      const q = String(x.question || "").trim();
      await sb.from("ia_projets").update({ statut: "attente_paul", blocage: q, maj: new Date().toISOString() }).eq("id", t.projet_id);
      await message(t.projet_id, t.id, agent.code, "paul", "chat", q, { question: true });
      etat.bloqueePaul = true;
      return "Question envoyée à Paul. Termine ton tour maintenant : sa réponse te sera donnée dans le prochain message.";
    }
    case "noter_memoire": {
      if (["regles_paul"].includes(x.domaine)) return "Refusé : seules les consignes de Paul vont dans regles_paul.";
      const cle = String(x.cle || "").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 60);
      if (!cle || !x.contenu) return "Refusé : clé ou contenu vide.";
      const { error } = await sb.from("ia_memoire").upsert(
        { domaine: x.domaine, cle, contenu: String(x.contenu).slice(0, 2000), agent: agent.code, source: `projet ${t.projet_id}, tâche ${t.id}`, maj: new Date().toISOString() },
        { onConflict: "domaine,cle" },
      );
      return error ? "Erreur : " + error.message : "Noté dans la mémoire commune.";
    }
    case "proposer_action": {
      if (!TYPES_ACTIONS.includes(x.type)) return "Refusé : type inconnu.";
      const { data: v, error } = await sb.from("ia_validations").insert({
        projet_id: t.projet_id, tache_id: t.id, agent: agent.code, type: x.type, titre: String(x.titre || "").slice(0, 300), details: x.details || {},
      }).select("id").single();
      if (error) return "Erreur : " + error.message;
      await message(t.projet_id, t.id, agent.code, "paul", "validation", String(x.titre || ""), { validation_id: v.id, type: x.type, details: x.details || {} });
      return `Proposition #${v.id} enregistrée. Paul décidera dans l'onglet Validations. Continue ton travail sans l'attendre.`;
    }
    case "ecrire_script_studio": {
      const id = Number(x.fiche_id);
      const { data: f } = await sb.from("social_contenus").select("id, statut, source, script, tags, titre, format").eq("id", id).maybeSingle();
      if (!f || f.source !== "equipe_ia") return "Refusé : fiche introuvable ou pas créée par l'Équipe IA.";
      if (!["idee", "script"].includes(f.statut)) return `Refusé : la fiche est déjà en « ${f.statut} ».`;
      const hooks = (Array.isArray(x.hooks) ? x.hooks : []).map((h: Any) => String(h || "").trim()).filter(Boolean).slice(0, 5);
      const c = x.corps || {};
      if (hooks.length < 3 || !c.A?.texte || !c.B?.texte || !c.C?.texte || !String(x.appel || "").trim() || !String(x.legende || "").trim()) {
        return "Refusé : il faut au moins 3 accroches, les 3 parties du corps, l'appel et la légende.";
      }
      const funnel = ["TOFU", "MOFU", "BOFU"].includes(x.funnel) ? x.funnel : "TOFU";
      const statut = x.pret_a_monter === true ? "montage" : "script";
      const script = {
        ...(f.script || {}),
        hooks: hooks.map((h: string, i: number) => ({ n: `H${i + 1}`, texte: h })),
        corps: { A: { type: String(c.A.type || "Partie A"), texte: String(c.A.texte) }, B: { type: String(c.B.type || "Partie B"), texte: String(c.B.texte) }, C: { type: String(c.C.type || "Partie C"), texte: String(c.C.texte) } },
        appel: String(x.appel).trim(), cta: String(x.appel).trim(), cta_partage: String(x.cta_partage || "").trim() || undefined,
        plans: String(x.plans || "").trim(), funnel, charte: true, equipe_ia: { tache: t.id, redige_le: new Date().toISOString(), pret_a_monter: statut === "montage" },
      };
      const tags = Array.from(new Set([...(f.tags || []), "equipe-ia", funnel.toLowerCase()]));
      const { error } = await sb.from("social_contenus").update({ script, accroche: hooks[0], legende: String(x.legende).trim(), statut, tags }).eq("id", id);
      if (error) return `Erreur : ${error.message}`;
      return `Fiche ${id} enregistrée, colonne « ${statut === "montage" ? "En montage" : "À tourner"} ». Termine avec rendre_resultat (2 phrases).`;
    }
    case "rendre_resultat": {
      const res = String(x.resultat || "").trim();
      if (!res) return "Refusé : résultat vide.";
      etat.fini = true;
      etat.resultat = res;
      return "Résultat enregistré.";
    }
  }
  return "Outil inconnu.";
}

// ───────────────────────────── Une tâche ─────────────────────────────
async function resultatsEnfants(t: Any) {
  const { data } = await sb.from("ia_taches").select("id, agent, genre, titre, statut, resultat, erreur").eq("parent_id", t.id).order("id");
  return data || [];
}

// Ajoute au fil les résultats des sous-tâches terminées que l'agent n'a pas encore reçus (liste dans notes).
async function donnerNouveauxResultats(t: Any, fil: Any[]) {
  let vus: number[] = [];
  try { vus = JSON.parse(t.notes || "[]"); } catch { vus = []; }
  const enfants = await resultatsEnfants(t);
  const nouveaux = enfants.filter((e: Any) => ["faite", "echec", "annulee", "bloquee"].includes(e.statut) && !vus.includes(e.id));
  if (!nouveaux.length) return false;
  const verif = nouveaux.filter((e: Any) => e.genre === "verification");
  const autres = nouveaux.filter((e: Any) => e.genre !== "verification");
  const texte = [
    ...autres.map((e: Any) => `Résultat de la ${e.genre === "question" ? "question" : "mission"} #${e.id} (${e.agent}, ${e.titre}) : ${e.statut === "faite" ? "" : "[" + e.statut + "] "}\n${coupe(e.resultat || e.erreur || "(pas de résultat)")}`),
    ...verif.map((e: Any) => `Avis du Vérificateur sur ton livrable :\n${coupe(e.resultat || e.erreur || "(pas d'avis)")}\n\nCorrige ce qui doit l'être, puis rends la version finale complète avec rendre_resultat (elle ira directement à Paul).`),
  ].join("\n\n");
  ajouterUser(fil, [{ type: "text", text: texte }]);
  t.notes = JSON.stringify([...vus, ...nouveaux.map((e: Any) => e.id)]);
  await sb.from("ia_taches").update({ notes: t.notes }).eq("id", t.id);
  return true;
}

async function finirTache(t: Any, agent: Any, projet: Any, res: string, ctx: Any): Promise<"fini" | "verification"> {
  const racineDirecteur = agent.code === "directeur" && !t.parent_id;
  if (racineDirecteur) {
    // Avant de rendre le livrable à Paul, une relecture par le Vérificateur (une seule par tâche).
    const enfants = await resultatsEnfants(t);
    const dejaVerifie = enfants.some((e: Any) => e.genre === "verification");
    const aDelegue = enfants.some((e: Any) => e.genre !== "verification");
    if (!dejaVerifie && (aDelegue || res.length > 1500) && ctx.agents.some((a: Any) => a.code === "verificateur")) {
      const { data: v } = await sb.from("ia_taches").insert({
        projet_id: t.projet_id, parent_id: t.id, agent: "verificateur", demandeur: "directeur", genre: "verification",
        titre: "Relecture du livrable avant envoi à Paul", consigne: `Livrable proposé par le Directeur :\n\n${res}`, profondeur: t.profondeur + 1,
      }).select("id").single();
      await message(t.projet_id, v?.id ?? null, "directeur", "verificateur", "verification", "Peux-tu relire ce livrable avant que je l'envoie à Paul ?", {});
      return "verification";
    }
  }
  await sb.from("ia_taches").update({ statut: "faite", resultat: res, fini_le: new Date().toISOString(), verrou_le: null }).eq("id", t.id);
  if (racineDirecteur) {
    await sb.from("ia_projets").update({ statut: "termine", livrable: res, blocage: null, maj: new Date().toISOString() }).eq("id", t.projet_id);
    await message(t.projet_id, t.id, "directeur", "paul", "chat", res, { livrable: true });
  } else {
    await message(t.projet_id, t.id, agent.code, t.demandeur, t.genre === "question" ? "reponse" : t.genre === "verification" ? "verification" : "resultat", res);
    if (!t.parent_id && projet.livrable) {
      // Tâche ajoutée après coup (ex. rédaction d'une fiche validée) : le projet redevient « terminé » quand plus rien ne tourne.
      const { count } = await sb.from("ia_taches").select("id", { count: "exact", head: true }).eq("projet_id", t.projet_id)
        .in("statut", ["attente", "prete", "en_cours", "attente_sous_taches", "bloquee"]);
      if (!count) await sb.from("ia_projets").update({ statut: "termine", maj: new Date().toISOString() }).eq("id", t.projet_id);
    }
  }
  return "fini";
}

async function travaillerTache(t: Any, ctx: Any, debut: number): Promise<string> {
  const agent = ctx.agents.find((a: Any) => a.code === t.agent);
  const { data: projet } = await sb.from("ia_projets").select("*").eq("id", t.projet_id).single();
  if (!agent || agent.genre !== "ia") {
    await sb.from("ia_taches").update({ statut: "echec", erreur: "agent inconnu ou non exécutable", fini_le: new Date().toISOString() }).eq("id", t.id);
    return "agent inconnu";
  }
  if (Number(projet.cout_usd) >= Number(projet.budget_usd)) {
    await sb.from("ia_taches").update({ statut: "prete", essais: Math.max(0, t.essais - 1), verrou_le: null }).eq("id", t.id);
    await sb.from("ia_projets").update({ statut: "attente_paul", blocage: `Budget du projet atteint (${Number(projet.budget_usd).toFixed(2)} $). Ajoute 2 $ pour continuer.`, maj: new Date().toISOString() }).eq("id", t.projet_id);
    await message(t.projet_id, t.id, "systeme", "paul", "systeme", `Le projet a utilisé son budget de ${Number(projet.budget_usd).toFixed(2)} $. Il est en pause : le bouton « +2 $ » le relance.`);
    return "budget du projet atteint";
  }

  // Consignes et outils figés au premier appel de la tâche : l'historique envoyé à Claude ne doit jamais changer.
  if (!t.contexte?.systeme) {
    t.contexte = { systeme: systeme(agent, ctx), outils: definitionsOutils(agent, t, ctx.agents.filter((a: Any) => a.genre === "ia")) };
    await sb.from("ia_taches").update({ contexte: t.contexte }).eq("id", t.id);
  }
  const sys: string = t.contexte.systeme;
  const outils: Any[] = t.contexte.outils;
  let fil: Any[] = Array.isArray(t.fil) ? t.fil : [];
  const etat: Etat = { attendre: false, fini: false };

  if (!fil.length) {
    let deps: Any[] = [];
    if (t.depend_de?.length) deps = (await sb.from("ia_taches").select("id, agent, titre, resultat, erreur").in("id", t.depend_de)).data || [];
    let historique = "";
    if (!t.parent_id) {
      const { data: h } = await sb.from("ia_messages").select("de, texte").eq("projet_id", t.projet_id).eq("genre", "chat").order("id", { ascending: false }).limit(8);
      historique = (h || []).reverse().map((m: Any) => `${m.de === "paul" ? "Paul" : "Directeur"} : ${coupe(m.texte, 3000)}`).join("\n\n");
    }
    fil = [{ role: "user", content: [{ type: "text", text: premierMessage(t, projet, deps, historique) }] }];
  } else if (fil[fil.length - 1]?.role === "assistant") {
    // Retour après attente : on donne les résultats des sous-tâches, questions et relectures pas encore transmis.
    if (!(await donnerNouveauxResultats(t, fil))) ajouterUser(fil, [{ type: "text", text: "Les tâches attendues sont terminées. Continue." }]);
  }

  let rappels = 0;
  while (true) {
    if (Date.now() - debut > FENETRE_MS) {
      await sb.from("ia_taches").update({ fil, statut: "prete", essais: Math.max(0, t.essais - 1), verrou_le: null }).eq("id", t.id);
      return "suite au prochain passage";
    }
    const { data: b } = await sb.rpc("ia_budget");
    const reg = b?.reglages || {};
    if (Number(b.jour) >= (reg.plafond_jour_usd ?? 2) || Number(b.mois) >= (reg.plafond_mois_usd ?? 40) ||
        Number(b.mois) + Number(b.redaction_mois) >= (reg.plafond_api_total_mois_usd ?? 90)) {
      await sb.from("ia_taches").update({ fil, statut: "prete", essais: Math.max(0, t.essais - 1), verrou_le: null }).eq("id", t.id);
      return "plafond atteint";
    }
    const { data: tours } = await sb.from("ia_taches").select("tours").eq("id", t.id).single();
    if ((tours?.tours || 0) >= TOURS_MAX) {
      await sb.from("ia_taches").update({ fil, statut: "echec", erreur: `Arrêtée après ${TOURS_MAX} appels sans finir.`, fini_le: new Date().toISOString() }).eq("id", t.id);
      await message(t.projet_id, t.id, "systeme", t.demandeur, "systeme", `La tâche #${t.id} (${agent.nom}) a été arrêtée : trop d'étapes sans résultat.`);
      return "trop de tours";
    }

    let r: Any;
    try {
      r = await appelerClaude(agent, t, sys, outils, fil);
    } catch (e) {
      // Historique modifié par le passé (pensée liée à une autre conversation) : on retire ces blocs de pensée
      // à partir du message signalé, comme le prévoit l'API, puis on réessaie une fois.
      const m = String(e).match(/messages\.(\d+)\.content\.\d+: Invalid `signature` in `thinking` block\. The block is bound to a different conversation/);
      if (!m) throw e;
      for (let i = Number(m[1]); i < fil.length; i++) {
        if (fil[i].role !== "assistant" || !Array.isArray(fil[i].content)) continue;
        fil[i].content = fil[i].content.filter((c: Any) => c.type !== "thinking" && c.type !== "redacted_thinking");
        if (!fil[i].content.length) fil[i].content = [{ type: "text", text: "(réflexion retirée)" }];
      }
      await sb.from("ia_taches").update({ fil }).eq("id", t.id);
      r = await appelerClaude(agent, t, sys, outils, fil);
    }
    fil.push({ role: "assistant", content: r.content });

    if (r.stop_reason === "refusal") {
      await sb.from("ia_taches").update({ fil, statut: "echec", erreur: "Demande refusée par le modèle (sécurité).", fini_le: new Date().toISOString() }).eq("id", t.id);
      await message(t.projet_id, t.id, "systeme", t.demandeur, "systeme", `La tâche #${t.id} a été refusée par le modèle pour des raisons de sécurité.`);
      return "refus";
    }
    if (r.stop_reason === "pause_turn") {
      await sb.from("ia_taches").update({ fil }).eq("id", t.id);
      continue;
    }
    if (r.stop_reason === "max_tokens") {
      ajouterUser(fil, [{ type: "text", text: "Ta réponse a été coupée car trop longue. Continue, plus court, et finis avec rendre_resultat." }]);
      await sb.from("ia_taches").update({ fil }).eq("id", t.id);
      continue;
    }

    const appels = (r.content || []).filter((x: Any) => x.type === "tool_use");
    if (appels.length) {
      const resultats: Any[] = [];
      for (const a of appels) {
        let contenu: string;
        try {
          contenu = await executerOutil(a, agent, t, projet, ctx, etat);
        } catch (e) {
          contenu = "Erreur : " + String(e).slice(0, 300);
        }
        resultats.push({ type: "tool_result", tool_use_id: a.id, content: contenu });
      }
      ajouterUser(fil, resultats);
      if (etat.fini) {
        const issue = await finirTache(t, agent, projet, etat.resultat!, ctx);
        if (issue === "verification") {
          ajouterUser(fil, [{ type: "text", text: "Ton livrable est chez le Vérificateur. Termine ton tour par une phrase courte : son avis te sera donné ensuite." }]);
          etat.fini = false;
          etat.attendre = true;
          continue; // laisse l'agent clore son tour, puis on attend la relecture
        }
        await sb.from("ia_taches").update({ fil }).eq("id", t.id);
        await sb.rpc("ia_debloquer", { p_projet: t.projet_id });
        return "faite";
      }
      if (etat.bloqueePaul) {
        await sb.from("ia_taches").update({ fil, statut: "bloquee", verrou_le: null }).eq("id", t.id);
        return "attend Paul";
      }
      await sb.from("ia_taches").update({ fil }).eq("id", t.id);
      continue;
    }

    // Fin de tour sans outil.
    const enfants = await resultatsEnfants(t);
    const enCours = enfants.some((e: Any) => !["faite", "echec", "annulee", "bloquee"].includes(e.statut));
    if (enCours) {
      if (t.reprises >= REPRISES_MAX) {
        await sb.from("ia_taches").update({ fil, statut: "echec", erreur: "Trop d'allers-retours avec les sous-tâches.", fini_le: new Date().toISOString() }).eq("id", t.id);
        return "trop de reprises";
      }
      await sb.from("ia_taches").update({ fil, statut: "attente_sous_taches", verrou_le: null }).eq("id", t.id);
      await sb.rpc("ia_debloquer", { p_projet: t.projet_id });
      return "attend ses sous-tâches";
    }
    // Des résultats sont arrivés pendant ce tour (par exemple la relecture) : on les donne avant de conclure.
    if (await donnerNouveauxResultats(t, fil)) {
      await sb.from("ia_taches").update({ fil }).eq("id", t.id);
      continue;
    }
    if (rappels < RAPPELS_MAX) {
      rappels++;
      ajouterUser(fil, [{ type: "text", text: "Rien n'est en attente. Termine ta tâche maintenant avec l'outil rendre_resultat (texte complet)." }]);
      continue;
    }
    const texte = (r.content || []).filter((x: Any) => x.type === "text").map((x: Any) => x.text).join("\n").trim();
    await finirTache(t, agent, projet, texte || "(aucun résultat rendu)", { ...ctx, agents: ctx.agents.filter((a: Any) => a.code !== "verificateur") });
    await sb.from("ia_taches").update({ fil }).eq("id", t.id);
    await sb.rpc("ia_debloquer", { p_projet: t.projet_id });
    return "faite (sans rendre_resultat)";
  }
}

// ───────────────────────────── Passage du moteur ─────────────────────────────
async function traiter() {
  const debut = Date.now();
  const { data: b } = await sb.rpc("ia_budget");
  const reg = b?.reglages || {};
  if (Number(b.jour) >= (reg.plafond_jour_usd ?? 2)) return { ok: true, bilan: `plafond du jour atteint (${Number(b.jour).toFixed(2)} $)` };
  if (Number(b.mois) >= (reg.plafond_mois_usd ?? 40)) return { ok: true, bilan: `plafond du mois atteint (${Number(b.mois).toFixed(2)} $)` };
  if (Number(b.mois) + Number(b.redaction_mois) >= (reg.plafond_api_total_mois_usd ?? 90)) return { ok: true, bilan: "plafond total de l'API atteint pour le mois" };

  const { data: verrou } = await sb.rpc("ia_verrou", { p_prendre: true });
  if (!verrou) return { ok: true, bilan: "un passage est déjà en cours" };
  const journal: string[] = [];
  try {
    // Idées Studio acceptées dont le script n'est pas encore lancé (rattrapage) : la rédaction démarre.
    const { data: acceptees } = await sb.from("ia_validations").select("projet_id, resultat").eq("type", "studio_idee").eq("statut", "executee")
      .gte("decide_le", new Date(Date.now() - 7 * 864e5).toISOString());
    for (const v of acceptees || []) {
      const fiche = Number(String(v.resultat || "").match(/Fiche (\d+)/)?.[1]);
      if (fiche) await lancerRedaction(v.projet_id, fiche, false);
    }
    const ctx = await contexteCommun();
    const { data: actifs } = await sb.from("ia_projets").select("id").eq("statut", "en_cours");
    for (const p of actifs || []) await sb.rpc("ia_debloquer", { p_projet: p.id });
    let stop = false;
    // Plusieurs tâches avancent en même temps (souvent de projets différents) : un projet long ne bloque plus les autres.
    const ouvrier = async () => { while (!stop && Date.now() - debut < FENETRE_MS) {
      const { data: prises, error } = await sb.rpc("ia_prendre_tache");
      if (error) throw new Error(error.message);
      const t = prises?.[0];
      if (!t) break;
      const { data: plein } = await sb.from("ia_taches").select("*").eq("id", t.id).single();
      try {
        const issue = await travaillerTache(plein, ctx, debut);
        journal.push(`#${t.id} ${t.agent} : ${issue}`);
        if (issue === "plafond atteint") { stop = true; break; }
      } catch (e) {
        const err = String(e).slice(0, 500);
        const echec = (plein.essais || 1) >= (ctx.reglages.essais_max ?? 3);
        await sb.from("ia_taches").update({
          statut: echec ? "echec" : "prete", erreur: err, verrou_le: null, ...(echec ? { fini_le: new Date().toISOString() } : {}),
        }).eq("id", t.id);
        if (echec) {
          await message(t.projet_id, t.id, "systeme", t.demandeur, "systeme", `La tâche #${t.id} (${t.agent}) a échoué après ${plein.essais} essais : ${err}`);
          await sb.rpc("ia_debloquer", { p_projet: t.projet_id });
        }
        journal.push(`#${t.id} ${t.agent} : erreur ${err.slice(0, 120)}`);
      }
    } };
    const n = Math.max(1, Math.min(4, Number(ctx.reglages.taches_paralleles ?? 3)));
    await Promise.all(Array.from({ length: n }, (_, i) => new Promise((r) => setTimeout(r, i * 400)).then(ouvrier)));
  } finally {
    await sb.rpc("ia_verrou", { p_prendre: false });
  }
  return { ok: true, bilan: journal.join(" | ") || "rien à faire", duree_s: Math.round((Date.now() - debut) / 1000) };
}

// ───────────────────────────── Actions de Paul ─────────────────────────────
async function nouveauMessage(texte: string, projetId?: number) {
  texte = texte.trim();
  if (!texte) return { ok: false, raison: "message vide" };
  if (!projetId) {
    const { data: reg } = await sb.from("ia_etat").select("valeur").eq("cle", "reglages").maybeSingle();
    const titre = texte.replace(/\s+/g, " ").slice(0, 90);
    const { data: p, error } = await sb.from("ia_projets").insert({ titre, demande: texte, budget_usd: reg?.valeur?.budget_projet_usd ?? 2 }).select("id").single();
    if (error) return { ok: false, raison: error.message };
    await message(p.id, null, "paul", "directeur", "chat", texte);
    const { data: t } = await sb.from("ia_taches").insert({
      projet_id: p.id, agent: "directeur", demandeur: "paul", titre: "Répondre à la demande de Paul", consigne: texte,
    }).select("id").single();
    await sb.rpc("ia_appel");
    return { ok: true, projet_id: p.id, tache_id: t?.id };
  }
  const { data: projet } = await sb.from("ia_projets").select("*").eq("id", projetId).single();
  if (!projet) return { ok: false, raison: "projet introuvable" };
  await message(projetId, null, "paul", "directeur", "chat", texte);
  // Le Directeur attendait une réponse de Paul : on la lui donne et il reprend.
  const { data: bloquee } = await sb.from("ia_taches").select("id, fil").eq("projet_id", projetId).eq("agent", "directeur").eq("statut", "bloquee").order("id", { ascending: false }).limit(1);
  if (bloquee?.length) {
    const fil = bloquee[0].fil || [];
    ajouterUser(fil, [{ type: "text", text: `Réponse de Paul : ${texte}` }]);
    await sb.from("ia_taches").update({ fil, statut: "prete", verrou_le: null }).eq("id", bloquee[0].id);
    await sb.from("ia_projets").update({ statut: "en_cours", blocage: null, maj: new Date().toISOString() }).eq("id", projetId);
    await sb.rpc("ia_appel");
    return { ok: true, projet_id: projetId, reprise: bloquee[0].id };
  }
  // Sinon : nouvelle consigne sur le même projet, avec l'historique du chat.
  const { data: t } = await sb.from("ia_taches").insert({
    projet_id: projetId, agent: "directeur", demandeur: "paul", titre: "Nouveau message de Paul sur le projet", consigne: texte,
  }).select("id").single();
  await sb.from("ia_projets").update({ statut: "en_cours", blocage: null, maj: new Date().toISOString() }).eq("id", projetId);
  await sb.rpc("ia_appel");
  return { ok: true, projet_id: projetId, tache_id: t?.id };
}

async function valider(id: number, decision: string) {
  if (!["acceptee", "refusee"].includes(decision)) return { ok: false, raison: "décision inconnue" };
  const { data: v } = await sb.from("ia_validations").select("*").eq("id", id).single();
  if (!v) return { ok: false, raison: "validation introuvable" };
  if (v.statut !== "attente") return { ok: false, raison: "déjà décidée" };
  await sb.from("ia_validations").update({ statut: decision, decide_le: new Date().toISOString() }).eq("id", id);
  let res: Any = { ok: true, statut: decision };
  if (decision === "acceptee") res = (await sb.rpc("ia_executer", { p_id: id })).data;
  if (decision === "acceptee" && v.type === "studio_idee") {
    const fiche = Number(String(res?.resultat || "").match(/Fiche (\d+)/)?.[1]);
    if (fiche) await lancerRedaction(v.projet_id, fiche);
  }
  await message(v.projet_id, v.tache_id, "paul", v.agent, "validation",
    decision === "acceptee" ? `Accepté : ${v.titre}${res?.resultat ? ` (${res.resultat})` : ""}` : `Refusé : ${v.titre}`, { validation_id: id, decision });
  return res;
}

// Après l'accord de Paul sur une idée Studio, l'agent Marketing écrit le script complet tout de suite.
async function lancerRedaction(projetId: number, ficheId: number, reveil = true) {
  // Coupé par défaut (Paul, 17/12 : les scripts sont écrits par Claude dans le projet, pas par l'API).
  // Pour réactiver : ia_etat reglages.redaction_auto = true.
  const { data: reg } = await sb.from("ia_etat").select("valeur").eq("cle", "reglages").maybeSingle();
  if (reg?.valeur?.redaction_auto !== true) return;
  const { data: f } = await sb.from("social_contenus").select("id, titre, format, accroche, script, statut").eq("id", ficheId).maybeSingle();
  if (!f || f.statut !== "idee") return;
  const titre = `Rédiger le script de la fiche ${ficheId}`;
  const { data: deja } = await sb.from("ia_taches").select("id").eq("titre", titre).limit(1);
  if (deja?.length) return;
  const { data: modele } = await sb.from("social_contenus").select("script, legende").contains("tags", ["orion"]).eq("statut", "script").order("id", { ascending: false }).limit(1).maybeSingle();
  const exemple = modele ? JSON.stringify({ script: modele.script?.v1 ? { ...modele.script, v1: undefined } : modele.script, legende: modele.legende }) : "(aucun)";
  const consigne = `Paul a accepté cette idée et veut la retrouver prête dans le Studio, sans rien avoir à faire.
Fiche ${ficheId} (${f.format}) : « ${f.titre} »
Accroche proposée : ${f.accroche || "(aucune)"}
Notes : ${f.script?.notes || "(aucune)"}

Écris le script complet au format des fiches du Studio, puis enregistre-le avec ecrire_script_studio (fiche_id ${ficheId}) et termine avec rendre_resultat en deux phrases.
Règles de Paul :
- Vraies phrases claires, faciles à dire à voix haute. Pas d'em-dash. Un seul métier par fiche, rester dans la niche des commerçants de bouche.
- La vidéo doit faire comprendre clairement qui est Paul et ce que fait Marchéo, même si elle ne vend pas.
- Format qui marche (modèle orion.loyalty) : un métier, un exemple concret avec deux prénoms et un écart chiffré annoncé par « Prenons un exemple », des étapes numérotées, l'écran de Marchéo montré à chaque étape.
- 5 accroches différentes (méthode Hormozi), la meilleure en premier. Corps en 3 parties A, B, C.
- Appel : TOFU = « Moi c'est Paul, fils de primeur. Je crée le site internet des commerçants de bouche. » + abonne-toi ; MOFU et BOFU = même identité + « Écris DÉMO en commentaire ». Ajoute cta_partage : « Envoie cette vidéo à ton [métier]. »
- N'invente aucun chiffre présenté comme une statistique réelle : un exemple chiffré doit être présenté comme un exemple.
- pret_a_monter = true seulement si rien ne demande la voix ou le visage de Paul (carrousel, texte à l'écran avec captures et images). Si les notes prévoient la voix off ou la face cam de Paul, pret_a_monter = false.

Exemple d'une fiche déjà écrite (pour la forme, pas pour le fond) :
${coupe(exemple, 6000)}`;
  await sb.from("ia_taches").insert({ projet_id: projetId, agent: "marketing", demandeur: "paul", genre: "mission", titre, consigne, statut: "prete" });
  // Les outils de cette tâche sont fixés ici (rédaction seule, sans délégation).
  const { data: t } = await sb.from("ia_taches").select("id").eq("titre", titre).order("id", { ascending: false }).limit(1).single();
  const ctx = await contexteCommun();
  const agent = ctx.agents.find((a: Any) => a.code === "marketing");
  if (t && agent) await sb.from("ia_taches").update({ contexte: { systeme: systeme(agent, ctx), outils: definitionsOutils(agent, { genre: "redaction" }, ctx.agents.filter((a: Any) => a.genre === "ia")) } }).eq("id", t.id);
  await sb.from("ia_projets").update({ statut: "en_cours", maj: new Date().toISOString() }).eq("id", projetId).neq("statut", "arrete");
  if (reveil) await sb.rpc("ia_appel");
}

async function arreter(projetId: number) {
  await sb.from("ia_taches").update({ statut: "annulee", fini_le: new Date().toISOString(), verrou_le: null })
    .eq("projet_id", projetId).in("statut", ["attente", "prete", "en_cours", "attente_sous_taches", "bloquee"]);
  await sb.from("ia_projets").update({ statut: "arrete", maj: new Date().toISOString() }).eq("id", projetId);
  await message(projetId, null, "paul", null, "systeme", "Projet arrêté par Paul. Les tâches en cours sont annulées.");
  return { ok: true };
}

async function ajouterBudget(projetId: number) {
  const { data: p } = await sb.from("ia_projets").select("budget_usd, statut").eq("id", projetId).single();
  if (!p) return { ok: false, raison: "projet introuvable" };
  const enAttente = (await sb.from("ia_taches").select("id", { count: "exact", head: true }).eq("projet_id", projetId).eq("statut", "bloquee")).count || 0;
  await sb.from("ia_projets").update({
    budget_usd: Number(p.budget_usd) + 2, maj: new Date().toISOString(),
    ...(p.statut === "attente_paul" && !enAttente ? { statut: "en_cours", blocage: null } : {}),
  }).eq("id", projetId);
  await message(projetId, null, "paul", null, "systeme", `Budget du projet porté à ${(Number(p.budget_usd) + 2).toFixed(2)} $.`);
  await sb.rpc("ia_appel");
  return { ok: true };
}

async function verifier() {
  const c = client();
  const r: Any = await c.beta.messages.create({
    model: "claude-sonnet-5-5", max_tokens: 64, messages: [{ role: "user", content: "Réponds juste : ok" }],
    output_config: { effort: "low" }, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
  } as Any);
  const u = r.usage || {};
  const cout = ((u.input_tokens || 0) * 2 + (u.output_tokens || 0) * 10) / 1e6;
  await sb.from("ia_conso").insert({ agent: "systeme", modele: r.model, entree: u.input_tokens || 0, sortie: u.output_tokens || 0, cout_usd: Math.round(cout * 10000) / 10000 });
  return { ok: true, modele: r.model, stop: r.stop_reason };
}

// ───────────────────────────── Serveur ─────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, raison: "méthode" }, 405);
  const corps = await req.json().catch(() => ({}));
  const cron = await estCron(req);
  const admin = cron ? null : await estAdmin(req);
  if (!cron && !admin) return json({ ok: false, raison: "non autorisé" }, 401);
  try {
    switch (corps.action) {
      case "traiter": return json(await traiter());
      case "verifier": return json(await verifier());
    }
    if (!admin) return json({ ok: false, raison: "réservé à l'admin" }, 403);
    switch (corps.action) {
      case "message": return json(await nouveauMessage(String(corps.texte || ""), corps.projet_id ? Number(corps.projet_id) : undefined));
      case "valider": return json(await valider(Number(corps.validation_id), String(corps.decision)));
      case "arreter": return json(await arreter(Number(corps.projet_id)));
      case "budget": return json(await ajouterBudget(Number(corps.projet_id)));
      case "rediger": await lancerRedaction(Number(corps.projet_id), Number(corps.fiche_id)); return json({ ok: true });
    }
    return json({ ok: false, raison: "action inconnue" }, 400);
  } catch (e) {
    return json({ ok: false, raison: String(e).slice(0, 500) }, 500);
  }
});
