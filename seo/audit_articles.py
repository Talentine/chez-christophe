#!/usr/bin/env python3
"""Contrôle automatique des articles du blog Marchéo selon seo/regles-articles.md (les principes marqués [auto]).

Usage :
  python seo/audit_articles.py            audite tous les articles, écrit seo/rapports/audit-articles.md
  python seo/audit_articles.py <slug>...  audite seulement ces articles et affiche le détail

Règle de publication : au moins 90/100 et aucun point bloquant.
Les vitrines « Nos commerçants » ont des seuils allégés (longueur, nombre de H2).
"""
import re
import sys
import unicodedata
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

ROOT = build.ROOT
ARTS_DIR = build.SEO / "articles"
SOURCES_FIABLES = ("gouv.fr", "service-public.fr", "economie.gouv.fr", "insee.fr", "francenum", "legifrance", "europa.eu",
                   "cci.fr", "artisanat.fr", "cma-", "bpifrance", "inao", "anses", "ademe", "agriculture.gouv")
LIENS_VAGUES = ("cliquez ici", "ici", "cet article", "en savoir plus", "lien", "voir", "ce lien")


def sans_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()


def mots(s: str) -> list[str]:
    return re.findall(r"[\wÀ-ÿ'’-]+", s)


def mots_cles_importants(kw: str) -> list[str]:
    vides = {"de", "du", "des", "la", "le", "les", "un", "une", "pour", "en", "et", "a", "au", "aux", "sur", "son", "sa", "ses", "mon",
             "ma", "mes", "sans", "avec", "par", "quel", "quelle", "comment", "d", "l", "faire", "ou", "est", "ce", "que", "qui"}
    return [m for m in mots(sans_accents(kw)) if m not in vides and len(m) > 2]


def contient_kw(texte: str, kw: str, part: float = 0.6) -> bool:
    """Vrai si le texte contient au moins `part` des mots importants du mot-clé (forme proche acceptée)."""
    t = sans_accents(texte)
    imp = mots_cles_importants(kw)
    if not imp:
        return True
    trouves = sum(1 for m in imp if m in t or m.rstrip("s") in t)
    return trouves / len(imp) >= part


def paragraphes(body: str) -> list[str]:
    blocs = re.split(r"\n\s*\n", body)
    return [b.strip() for b in blocs if b.strip() and not b.strip().startswith(("#", "|", "-", "*", "1.", "!", ">", "<"))
            and not re.match(r"^\d+\.\s", b.strip())]


def audit(slug: str, tous: dict) -> dict:
    texte = (ARTS_DIR / f"{slug}.md").read_text(encoding="utf-8")
    meta, body = build.parse_front_matter(texte)
    meta["faq"] = [x for x in meta.get("faq", []) if isinstance(x, dict)]
    vitrine = meta.get("rubrique") == build.VITRINE
    titre = meta.get("title", "")
    desc = build.seo_desc(meta) if meta.get("description") else ""
    kws = meta.get("keywords", []) or []
    kw = kws[0] if kws else ""
    corps_txt = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", body)
    corps_txt = re.sub(r"[#*|>`_]", " ", corps_txt)
    liste_mots = mots(corps_txt)
    n_mots = len(liste_mots)
    h2 = re.findall(r"^## (.+)$", body, re.M)
    titres = re.findall(r"^(#{2,4}) ", body, re.M)
    paras = paragraphes(body)
    premier = paras[0] if paras else ""
    liens = re.findall(r"(?<!!)\[([^\]]+)\]\(([^)]+)\)", body)
    internes = [(t, u) for t, u in liens if u.startswith("/")]
    externes = [(t, u) for t, u in liens if u.startswith("http") and "marchéo.fr" not in u and "xn--marcho-fva" not in u]
    images = re.findall(r"!\[([^\]]*)\]\(([^)]+)\)", body)
    autres = {s: m for s, m in tous.items() if s != slug}
    entrants = sum(1 for s, (m, b) in autres.items() if f"/blog/{slug})" in b or f"/blog/{slug}#" in b)
    mets = meta.get("metiers", []) or []
    questions_rotation = re.findall(r"^\d+\. (?:\([^)]*\) )?(.+?\?)", (build.SEO / "visibilite-ia.md").read_text(encoding="utf-8"), re.M)

    c = []  # (n° principe, libellé, ok, bloquant, détail)

    def chk(n, lib, ok, bloq=False, det=""):
        c.append((n, lib, bool(ok), bloq, det))

    chk(3, "mot-clé principal dans keywords", kw, True)
    meme_kw = [s for s, (m, _) in autres.items() if (m.get("keywords") or [""])[0].strip().lower() == kw.strip().lower()] if kw else []
    chk(4, "pas de cannibalisation (mot-clé principal unique)", not meme_kw, True, ", ".join(meme_kw))
    chk(11, "mot-clé dans le titre", contient_kw(titre, kw), True, titre)
    chk(12, "titre de 30 à 75 caractères", 30 <= len(titre) <= 75, False, f"{len(titre)} car.")
    t_balise = build.seo_titre(meta, titre)
    chk(13, "balise title de 70 caractères au plus", len(t_balise) <= 70, True, f"{len(t_balise)} car.")
    chk(16, "adresse courte, sans accents, avec le mot-clé",
        len(slug) <= 75 and slug == sans_accents(slug) and re.fullmatch(r"[a-z0-9-]+", slug) and contient_kw(slug.replace("-", " "), kw, 0.5), False, slug)
    chk(18, "description de 120 à 165 caractères", 120 <= len(desc) <= 165, True, f"{len(desc)} car.")
    chk(19, "mot-clé dans la description", contient_kw(desc, kw), False)
    doublon = [s for s, (m, _) in autres.items() if m.get("title") == titre or (m.get("description") and build.seo_desc(m) == desc)]
    chk(21, "titre et description uniques", not doublon, True, ", ".join(doublon))
    n_prem = len(mots(premier))
    chk(23, "réponse directe en 40 à 80 mots au 1er paragraphe", 40 <= n_prem <= 80, False, f"{n_prem} mots")
    debut = " ".join(liste_mots[:100])
    chk(24, "mot-clé dans les 100 premiers mots", contient_kw(debut, kw), False)
    min_h2 = 3 if vitrine else 4
    chk(32, f"au moins {min_h2} H2", len(h2) >= min_h2, True, f"{len(h2)} H2")
    q = sum(1 for h in h2 if h.strip().endswith("?"))
    chk(33, "au moins la moitié des H2 en question", h2 and q * 2 >= len(h2), False, f"{q}/{len(h2)}")
    chk(34, "un H2 contient le mot-clé ou une variante",
        any(contient_kw(h, k, 0.5) for h in h2 for k in kws[:6]), False)
    ordre_ok = True
    niveau = 1
    for t in titres:
        if len(t) > niveau + 1:
            ordre_ok = False
        niveau = len(t)
    chk(35, "niveaux de titres dans l'ordre", ordre_ok, False)
    sections = re.split(r"^## .+$", body, flags=re.M)[1:]
    rep_ok = sum(1 for s in sections if (p := paragraphes(s)) and 6 <= len(mots(p[0])) <= 80 and s.strip() and not s.strip().startswith(("|", "-", "1.", "###")))
    chk(36, "chaque section commence par une phrase de réponse", sections and rep_ok >= 0.8 * len(sections), False, f"{rep_ok}/{len(sections)}")
    longs = [len(mots(p)) for p in paras if len(mots(p)) > 90]
    chk(37, "paragraphes de 90 mots au plus", not longs, False, f"{len(longs)} trop longs")
    chk(39, "au moins une liste", re.search(r"^(\s*[-*] |\s*\d+\. )", body, re.M), False)
    chk(40, "au moins un tableau", re.search(r"^\|.+\|\s*$\n^\|\s*-", body, re.M), False)
    emo = re.findall(r"[\U0001F300-\U0001FAFF☀-➿]", body)
    maj = re.findall(r"\b[A-ZÀ-Ý]{12,}\b", body)
    chk(44, "pas d'émoji ni de majuscules continues dans le texte", not emo and not maj, False)
    min_mots = 600 if vitrine else 900
    chk(45, f"au moins {min_mots} mots", n_mots >= min_mots, True, f"{n_mots} mots")
    chk(47, "au moins un exemple chiffré", re.search(r"\d[\d  ,.]*\s?(€|%|kg|g\b|euros|commandes|clients|minutes|heures)", body), False)
    phrases = re.split(r"(?<=[.!?])\s+|\n", corps_txt)
    occ = sum(1 for ph in phrases if kw and contient_kw(ph, kw, 0.75))
    exact = len(re.findall(re.escape(sans_accents(kw)), sans_accents(corps_txt))) if kw else 0
    dens = exact * len(mots(kw)) / max(n_mots, 1) * 100
    chk(55, "mot-clé (ou forme proche) 3 fois au moins, densité exacte ≤ 2,5 %", occ >= 3 and dens <= 2.5, False, f"{occ} phrases, {dens:.1f} %")
    chk(60, "au moins un lien vers une source fiable",
        any(any(sf in u for sf in SOURCES_FIABLES) for _, u in externes), False, f"{len(externes)} liens sortants")
    mod = str(meta.get("modified") or meta.get("date") or "")
    try:
        age = (date.today() - date.fromisoformat(mod)).days
    except ValueError:
        age = 9999
    chk(62, "mise à jour de moins de 12 mois", age <= 365, False, mod)
    blog_int = [u for _, u in internes if u.startswith(("/blog/", "/solutions/"))]
    chk(65, "au moins 4 liens internes dans le texte", len(blog_int) >= 4, False, f"{len(blog_int)}")
    chk(66, "lien vers la page métier", not mets or any(f"/solutions/{m}" in u for m in mets for _, u in internes)
        or not any((build.SEO / "metiers.json").read_text(encoding="utf-8").count(f'"{m}"') for m in mets), False)
    chk(67, "lien vers la démo /inscription dans le texte", any(u.startswith("/inscription") for _, u in internes), False)
    vagues = [t for t, _ in liens if t.strip().lower() in LIENS_VAGUES]
    chk(68, "textes de lien descriptifs", not vagues, False, ", ".join(vagues))
    casses = [u for _, u in internes if u.startswith("/blog/") and u.split("/blog/")[1].split("#")[0].split("?")[0] not in tous]
    chk(69, "aucun lien interne cassé", not casses, True, ", ".join(casses))
    chk(70, "au moins 2 liens entrants depuis d'autres articles", entrants >= 2, False, f"{entrants}")
    chk(75, "au moins une image", images, False)
    chk(76, "texte alternatif sur chaque image", all(len(a.strip()) >= 10 for a, _ in images) if images else True, False)
    nf = len(meta["faq"])
    chk(82, "FAQ de 4 à 6 questions", 4 <= nf <= 6 if not vitrine else 3 <= nf <= 6, True, f"{nf} questions")
    rep_len = [len(mots(f.get("r", ""))) for f in meta["faq"]]
    chk(83, "réponses de FAQ de 25 à 90 mots", rep_len and all(25 <= n <= 90 for n in rep_len), False,
        f"{sum(1 for n in rep_len if not 25 <= n <= 90)} hors limites")
    chk(85, "une question de FAQ sur le prix ou le coût",
        any(re.search(r"prix|co[uû]t|combien|tarif|cher|gratuit", f.get("q", ""), re.I) for f in meta["faq"]), False)
    vise = [qr for qr in questions_rotation if contient_kw(qr, kw, 0.8)] if kw else []
    tout_q = " ".join(h2 + [f.get("q", "") for f in meta["faq"]])
    chk(88, "question IA visée reprise en H2 ou FAQ", not vise or any(sans_accents(v.strip()) in sans_accents(tout_q) for v in vise), False,
        vise[0] if vise else "")
    manque = [k for k in ("title", "description", "date", "rubrique", "keywords", "faq") if not meta.get(k)]
    if not vitrine and mets == [] and "metiers" not in meta:
        manque.append("metiers")
    chk(94, "front matter complet", not manque, True, ", ".join(manque))

    ok = sum(1 for x in c if x[2])
    score = round(ok * 100 / len(c))
    bloquants = [x for x in c if not x[2] and x[3]]
    return {"slug": slug, "score": score, "bloquants": bloquants, "echecs": [x for x in c if not x[2]], "n": len(c), "vitrine": vitrine}


def main() -> None:
    tous = {}
    for f in sorted(ARTS_DIR.glob("*.md")):
        m, b = build.parse_front_matter(f.read_text(encoding="utf-8"))
        tous[f.stem] = (m, b)
    cibles = sys.argv[1:] or list(tous)
    res = [audit(s, tous) for s in cibles]
    if sys.argv[1:]:
        for r in res:
            verdict = "PUBLIABLE" if r["score"] >= 90 and not r["bloquants"] else "À CORRIGER"
            print(f"{r['slug']} : {r['score']}/100 ({r['n']} contrôles automatiques) → {verdict}")
            for n, lib, _, bloq, det in r["echecs"]:
                print(f"  {'BLOQUANT ' if bloq else ''}n°{n} {lib}{' — ' + det if det else ''}")
        sys.exit(0 if all(r["score"] >= 90 and not r["bloquants"] for r in res) else 1)
    res.sort(key=lambda r: (r["score"], -len(r["bloquants"])))
    moy = sum(r["score"] for r in res) / len(res)
    ok = sum(1 for r in res if r["score"] >= 90 and not r["bloquants"])
    lignes = [f"# Audit des articles selon les 100 principes ({date.today().isoformat()})", "",
              "Généré par `python seo/audit_articles.py` (contrôles automatiques de `seo/regles-articles.md`). "
              "Règle : au moins 90/100 et aucun point bloquant. Chaque jour, la routine SEO corrige l'article le plus bas de cette liste.", "",
              f"**Moyenne : {moy:.0f}/100. Articles conformes : {ok}/{len(res)}.**", "",
              "| Article | Score | Bloquants | Principes à corriger |", "| --- | --- | --- | --- |"]
    for r in res:
        bl = ", ".join(f"n°{x[0]}" for x in r["bloquants"]) or "-"
        ech = "; ".join(f"n°{x[0]} {x[1]}" + (f" ({x[4]})" if x[4] else "") for x in r["echecs"]) or "-"
        lignes.append(f"| {r['slug']} | {r['score']} | {bl} | {ech} |")
    (build.SEO / "rapports" / "audit-articles.md").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    print(f"{len(res)} articles, moyenne {moy:.0f}/100, {ok} conformes ; détail dans seo/rapports/audit-articles.md")


if __name__ == "__main__":
    main()
