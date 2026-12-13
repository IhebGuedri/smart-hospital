"""
Sous-agent « rapport » : lancé après une réservation réussie, il relit la conversation et rédige
le rapport destiné au médecin.

    START -> extraire -> diagnostiquer -> rediger -> enregistrer -> END

- extraire     : Gemini lit la conversation (derja / fr / en) et sort les symptômes EN FRANÇAIS, ainsi que
                 les questions posées par l'assistant (mediassist) et les réponses du patient.
- diagnostiquer: modèle de diagnostic (FR uniquement) ; repli = maladie estimée au triage (« provisoire »).
- rediger      : compte-rendu structuré en français pour le médecin.
- enregistrer  : POST /internal/rapports (Spring), statut BROUILLON_IA -> le médecin le validera.

Tourne en tâche de fond : la confirmation du rendez-vous au patient n'attend pas.
"""
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from . import diagnostic, gemini, llm, spring

log = logging.getLogger("rapport")
_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="rapport")


class RState(TypedDict, total=False):
    messages: list[dict]
    patient: dict
    triage: dict
    rendez_vous: dict
    canal: str
    langue: str
    historique: list[dict]
    extraction: dict
    diagnostic: dict
    resume: str
    saved: dict


EXTRACTION_SCHEMA = {
    "type": "object",
    "properties": {
        "langue": {"type": "string", "enum": ["derja", "fr", "en", "ar"]},
        "motif": {"type": "string"},
        "symptomes": {"type": "array", "items": {
            "type": "object",
            "properties": {
                "libelle": {"type": "string"}, "localisation": {"type": "string"},
                "duree": {"type": "string"}, "intensite": {"type": "string"},
            },
            "required": ["libelle"],
        }},
        "antecedents": {"type": "array", "items": {"type": "string"}},
        "traitements": {"type": "array", "items": {"type": "string"}},
        "signes_alerte": {"type": "array", "items": {"type": "string"}},
        "questions_reponses": {"type": "array", "items": {
            "type": "object",
            "properties": {"question": {"type": "string"}, "reponse": {"type": "string"}},
            "required": ["question", "reponse"],
        }},
    },
    "required": ["langue", "motif", "symptomes"],
}


def _transcript(messages: list[dict]) -> str:
    who = {"user": "Patient", "assistant": "Assistant"}
    return "\n".join(f"{who.get(m['role'], m['role'])}: {m['content']}" for m in messages)


def _paires(messages: list[dict]) -> list[dict]:
    """Repli sans Gemini : chaque message de l'assistant suivi de la réponse du patient (langue d'origine)."""
    out = []
    for i, m in enumerate(messages):
        if m.get("role") != "assistant" or "?" not in (m.get("content") or ""):
            continue
        nxt = messages[i + 1] if i + 1 < len(messages) else None
        if nxt and nxt.get("role") == "user":
            out.append({"question": m["content"].strip(), "reponse": nxt["content"].strip()})
    return out


def _hist_txt(h: list[dict]) -> str:
    return "; ".join(f"{x.get('maladieConfirmee')} ({str(x.get('dateValidation', ''))[:10]})"
                     for x in h if x.get("maladieConfirmee")) or "aucun"


# ---------------------------------------------------------------- nodes
def extraire(s: RState) -> dict:
    system = (
        "Tu es un assistant médical. On te donne une conversation de pré-triage entre un assistant et un patient "
        "tunisien ; le patient peut parler en derja tunisienne (arabe ou latin/arabizi), en français ou en anglais.\n"
        "Extrais les informations cliniques et TRADUIS-LES EN FRANÇAIS MÉDICAL (le modèle de diagnostic ne comprend "
        "que le français). N'invente rien : uniquement ce que le patient a dit. "
        "Chaque symptôme : un libellé court et standard (ex. « douleur thoracique », « fièvre », « toux sèche »).\n"
        "questions_reponses : chaque question médicale posée par l'Assistant (pas les salutations, ni le choix du "
        "médecin ou du créneau) avec la réponse du patient, les deux reformulées en français, fidèlement et "
        "brièvement, dans l'ordre de la conversation."
    )
    user = (f"Antécédents confirmés par des médecins : {_hist_txt(s.get('historique', []))}\n\n"
            f"Conversation :\n{_transcript(s['messages'])}")
    try:
        ex = gemini.chat_json(system, user, EXTRACTION_SCHEMA)
    except gemini.GeminiError as e:
        log.warning("Extraction Gemini impossible, repli sur le LLM : %s", e)
        ex = llm.chat_json([
            {"role": "system", "content": system + "\nRéponds UNIQUEMENT en JSON : " + json.dumps(
                {"langue": "fr", "motif": "...", "symptomes": [{"libelle": "...", "localisation": "", "duree": "",
                                                               "intensite": ""}],
                 "antecedents": [], "traitements": [], "signes_alerte": []}, ensure_ascii=False)},
            {"role": "user", "content": user}]) or {}
    ex.setdefault("symptomes", [])
    qr = [x for x in ex.get("questions_reponses") or [] if isinstance(x, dict) and x.get("question")]
    ex["questions_reponses"] = qr or _paires(s["messages"])
    ex["symptomes"] = [x for x in ex["symptomes"] if isinstance(x, dict) and x.get("libelle")]
    return {"extraction": ex, "langue": s.get("langue") or ex.get("langue") or "fr"}


def diagnostiquer(s: RState) -> dict:
    ex = s["extraction"]
    symptomes = [x["libelle"] for x in ex["symptomes"]]
    details = "; ".join(
        ", ".join(v for v in (x["libelle"], x.get("localisation"), x.get("duree"), x.get("intensite")) if v)
        for x in ex["symptomes"])
    texte = f"{ex.get('motif', '')}. {details}".strip(". ")
    antecedents = (ex.get("antecedents") or []) + [h["maladieConfirmee"] for h in s.get("historique", [])
                                                   if h.get("maladieConfirmee")]
    p = s.get("patient") or {}
    return {"diagnostic": diagnostic.predict(symptomes, texte, antecedents,
                                             repli=(s.get("triage") or {}).get("maladie"),
                                             age=p.get("age"), sexe=p.get("sexe"))}


def rediger(s: RState) -> dict:
    t, ex, d, p, r = s.get("triage") or {}, s["extraction"], s["diagnostic"], s.get("patient") or {}, s["rendez_vous"]
    hyp = ", ".join(f"{m['nom']}" + (f" ({m['probabilite']:.0%})" if m.get("probabilite") is not None else "")
                    for m in d["maladies"])
    system = (
        "Tu rédiges, en français, un compte-rendu de pré-consultation destiné au médecin, à partir de données "
        "structurées. Style clinique, concis, en Markdown avec ces sections : **Motif**, **Histoire de la maladie**, "
        "**Symptômes**, **Antécédents / traitements**, **Signes d'alerte**, **Hypothèses diagnostiques**, "
        "**Urgence**. Indique que les hypothèses sont " +
        ("issues du modèle de diagnostic." if d["source"] == "modele"
         else "PROVISOIRES (estimation du LLM, modèle de diagnostic indisponible).") +
        " N'ajoute aucune information absente des données. Pas de traitement prescrit."
    )
    data = {
        "patient": {"age": p.get("age")}, "rendez_vous": {"medecin": r.get("doctorNom"), "date": r.get("date"),
                                                          "heure": r.get("heureDebut")},
        "extraction": ex, "hypotheses": hyp, "urgence": t.get("urgence"), "specialite": t.get("specialite_retenue")
        or t.get("specialite"), "resume_triage": t.get("resume"),
        "antecedents_confirmes": _hist_txt(s.get("historique", [])),
    }
    user = json.dumps(data, ensure_ascii=False)
    try:
        txt = gemini.chat_text(system, user)
    except gemini.GeminiError as e:
        log.warning("Rédaction Gemini impossible, repli sur le LLM : %s", e)
        try:
            txt = llm.chat([{"role": "system", "content": system}, {"role": "user", "content": user}], temperature=0.2)
        except llm.LLMError:
            txt = (f"**Motif** : {ex.get('motif', '')}\n\n**Symptômes** : "
                   + ", ".join(x["libelle"] for x in ex["symptomes"])
                   + f"\n\n**Hypothèses** : {hyp}\n\n**Urgence** : {t.get('urgence')}")
    return {"resume": txt}


def enregistrer(s: RState) -> dict:
    t, r = s.get("triage") or {}, s["rendez_vous"]
    payload = {
        "rendezVousId": r.get("id"),
        "resume": s["resume"],
        "symptomes": s["extraction"].get("symptomes", []),
        "maladiesProbables": s["diagnostic"]["maladies"],
        "sourceDiagnostic": s["diagnostic"]["source"],
        "urgence": t.get("urgence"),
        "specialite": t.get("specialite_retenue") or t.get("specialite"),
        "langue": s.get("langue", "fr"),
        "canal": s.get("canal", "TEXTE"),
        "transcription": _transcript(s["messages"]),
        "questionsReponses": s["extraction"].get("questions_reponses", []),
    }
    return {"saved": spring.save_rapport(payload)}


def build():
    g = StateGraph(RState)
    for name, fn in [("extraire", extraire), ("diagnostiquer", diagnostiquer),
                     ("rediger", rediger), ("enregistrer", enregistrer)]:
        g.add_node(name, fn)
    g.add_edge(START, "extraire")
    g.add_edge("extraire", "diagnostiquer")
    g.add_edge("diagnostiquer", "rediger")
    g.add_edge("rediger", "enregistrer")
    g.add_edge("enregistrer", END)
    return g.compile()


graph = build()


def generer(state: dict, rdv: dict) -> dict:
    """Exécution synchrone (tests). `state` = état de l'agent au moment de la réservation."""
    return graph.invoke({
        "messages": state.get("messages", []), "patient": state.get("patient", {}),
        "triage": state.get("triage", {}), "rendez_vous": rdv, "canal": state.get("canal") or "TEXTE",
        "langue": state.get("langue") or "", "historique": state.get("historique", []),
    })


def lancer(state: dict, rdv: dict) -> None:
    """Lance le sous-agent en tâche de fond (n'échoue jamais côté patient)."""
    if not rdv or not rdv.get("id"):
        log.warning("Rendez-vous sans id : rapport non généré.")
        return

    def _run():
        try:
            out = generer(state, rdv)
            log.info("Rapport enregistré pour le rendez-vous %s (%s)", rdv["id"], out["diagnostic"]["source"])
        except Exception:
            log.exception("Échec du rapport pour le rendez-vous %s", rdv.get("id"))

    _pool.submit(_run)
