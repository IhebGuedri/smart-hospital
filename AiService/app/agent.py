"""
Agent LangGraph : pré-triage -> spécialiste -> emploi du temps -> rendez-vous.

    START ─┬─(stage=triage)──> evaluer ──(pas assez d'infos)──> questionner ──> END
           │                      └──(conclu)──> trouver_medecins ──> verifier_emploi ──> proposer ──> END
           ├─(stage=choix)───> choisir ──(n°)──> reserver ──> END
           │                      ├──(autre)──> proposer
           │                      └──(?)─────> END (redemande)
           └─(stage=termine)─> apres_rdv ──> END

L'état de chaque conversation est gardé par le checkpointer (thread_id = cin:session).
Le JWT du patient passe par config["configurable"]["token"] (jamais stocké dans l'état).
"""
import operator
import re
import threading
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import date
from typing import Annotated, TypedDict

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.memory import MemorySaver
from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph

from . import llm, rapport, robot, spring

SPECIALITES = {
    "CARDIOLOGY": "Cardiologie", "DERMATOLOGY": "Dermatologie", "NEUROLOGY": "Neurologie",
    "PEDIATRICS": "Pédiatrie", "ORTHOPEDICS": "Orthopédie", "GYNECOLOGY": "Gynécologie",
    "ONCOLOGY": "Oncologie", "PSYCHIATRY": "Psychiatrie", "UROLOGY": "Urologie",
    "SURGERY": "Chirurgie", "EMERGENCY": "Urgences", "GENERAL_MEDICINE": "Médecine générale",
    "GASTROENTEROLOGY": "Gastro-entérologie", "PULMONOLOGY": "Pneumologie",
    "OPHTHALMOLOGY": "Ophtalmologie", "ENT": "ORL", "ENDOCRINOLOGY": "Endocrinologie",
    "RADIOLOGY": "Radiologie",
}
# Le modèle répond parfois en français : on ramène vers l'enum Spring.
ALIASES = {
    "CARDIO": "CARDIOLOGY", "DERMATO": "DERMATOLOGY", "NEURO": "NEUROLOGY", "PEDIA": "PEDIATRICS",
    "ORTHO": "ORTHOPEDICS", "TRAUMA": "ORTHOPEDICS", "GYN": "GYNECOLOGY", "OBST": "GYNECOLOGY",
    "ONCO": "ONCOLOGY", "PSY": "PSYCHIATRY", "URO": "UROLOGY", "NEPHRO": "UROLOGY",
    "CHIRURG": "SURGERY", "SURG": "SURGERY", "URGENC": "EMERGENCY", "EMERG": "EMERGENCY",
    "GENERAL": "GENERAL_MEDICINE", "GÉNÉRAL": "GENERAL_MEDICINE", "INTERNE": "GENERAL_MEDICINE",
    "GASTRO": "GASTROENTEROLOGY", "HEPATO": "GASTROENTEROLOGY", "PNEUMO": "PULMONOLOGY",
    "PULMO": "PULMONOLOGY", "OPHTA": "OPHTHALMOLOGY", "OPHTH": "OPHTHALMOLOGY", "ORL": "ENT",
    "OTO": "ENT", "ENDOC": "ENDOCRINOLOGY", "DIABET": "ENDOCRINOLOGY", "RADIO": "RADIOLOGY",
}
JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
MIN_TOURS, MAX_TOURS = 3, 6       # réponses du patient avant de conclure
NB_OPTIONS = 3

# Le modèle répond en ~10-20 s : pendant que evaluer() juge s'il en sait assez, la question suivante est déjà
# préparée en parallèle (même durée qu'un seul appel). Brouillons gardés par conversation (thread_id).
_pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="agent-llm")
_drafts: dict[str, Future] = {}
_drafts_lock = threading.Lock()


class State(TypedDict, total=False):
    messages: Annotated[list[dict], operator.add]   # historique {role, content}
    patient: dict                                    # profil Spring (nom, âge)
    stage: str                                       # triage | choix | termine
    triage: dict                                     # maladie, specialite, urgence, resume, conclu
    medecins: list[dict]
    creneaux: list[dict]                             # tous les créneaux libres trouvés
    options: list[dict]                              # créneaux proposés à l'instant
    deja_proposes: list[str]
    choix: int
    rendez_vous: dict
    reply: str
    langue: str                                      # derja | fr | en (renseignée par la voix)
    canal: str                                       # TEXTE | VOIX
    historique: list[dict]                           # maladies confirmées par les médecins (Spring)


# ---------------------------------------------------------------- helpers
def _token(config: RunnableConfig) -> str:
    return config["configurable"]["token"]


def _say(text: str) -> dict:
    return {"reply": text, "messages": [{"role": "assistant", "content": text}]}


def _tours(state: State) -> int:
    return sum(1 for m in state.get("messages", []) if m["role"] == "user")


def _transcript(state: State) -> str:
    who = {"user": "Patient", "assistant": "Assistant"}
    return "\n".join(f"{who[m['role']]}: {m['content']}" for m in state.get("messages", []))


def _profil(state: State) -> str:
    p = state.get("patient") or {}
    bits = []
    if p.get("age"):
        bits.append(f"{p['age']} ans")
    if p.get("sexe") in ("M", "F"):
        bits.append("homme" if p["sexe"] == "M" else "femme")
    if p.get("nom"):
        bits.append(f"nom : {p['nom']}")
    hist = [h for h in state.get("historique") or [] if h.get("maladieConfirmee")][:5]
    if hist:
        bits.append("antécédents confirmés par un médecin : " + "; ".join(
            f"{h['maladieConfirmee']} ({str(h.get('dateValidation', ''))[:10]})" for h in hist))
    return ", ".join(bits) or "inconnu"


def normaliser_specialite(value: str | None) -> str:
    v = (value or "").strip().upper().replace(" ", "_").replace("-", "_")
    if v in SPECIALITES:
        return v
    for key, spec in ALIASES.items():
        if key in v:
            return spec
    return "GENERAL_MEDICINE"


def _fmt_slot(s: dict) -> str:
    d = date.fromisoformat(s["date"])
    return f"{JOURS[d.weekday()]} {d:%d/%m} à {s['heureDebut']}"


def _slot_key(s: dict) -> str:
    return f"{s['doctorId']}|{s['date']}|{s['heureDebut']}"


# ---------------------------------------------------------------- nodes
def _thread(config: RunnableConfig) -> str:
    return str(config["configurable"].get("thread_id", ""))


def evaluer(state: State, config: RunnableConfig) -> dict:
    """Le modèle juge si on en sait assez pour orienter le patient (la question suivante se prépare en même temps)."""
    tours = _tours(state)
    if tours < 2:
        return {"triage": {"conclu": False}}
    if tours < MAX_TOURS:
        with _drafts_lock:
            _drafts[_thread(config)] = _pool.submit(_question_text, state)
    specs = ", ".join(SPECIALITES)
    res = llm.chat_json([
        {"role": "system", "content": (
            "Tu analyses une conversation de pré-triage médical entre un assistant et un patient "
            f"(profil : {_profil(state)}).\n"
            "Réponds UNIQUEMENT avec un objet JSON, sans texte autour :\n"
            '{"suffisant": true|false, "maladie": "diagnostic probable en français", '
            f'"specialite": "une valeur parmi [{specs}]", "urgence": "FAIBLE|MOYENNE|ELEVEE", '
            '"resume": "résumé clinique en 1-2 phrases"}\n'
            '"suffisant" = true seulement si on connaît le symptôme principal, sa durée et au moins 2 précisions.')},
        {"role": "user", "content": _transcript(state)},
    ]) or {}
    urgence = str(res.get("urgence", "MOYENNE")).upper()
    urgence = urgence if urgence in ("FAIBLE", "MOYENNE", "ELEVEE") else "MOYENNE"
    conclu = bool(res) and (
        (res.get("suffisant") and tours >= MIN_TOURS)
        or (urgence == "ELEVEE" and tours >= 2)
    ) or tours >= MAX_TOURS
    return {"triage": {
        "conclu": conclu,
        "maladie": res.get("maladie") or "Symptômes à préciser en consultation",
        "specialite": normaliser_specialite(res.get("specialite")),
        "urgence": urgence,
        "resume": res.get("resume") or "",
    }}


def _question_msgs(state: State) -> list[dict]:
    system = (
        "Tu es l'assistant de pré-triage d'un hôpital tunisien. Ton but est de comprendre le problème du patient "
        "pour l'orienter vers le bon médecin spécialiste.\n"
        f"Profil connu du patient : {_profil(state)} (ne redemande ni l'âge ni le sexe).\n"
        "Règles : pose UNE seule question courte à la fois (localisation, durée, intensité, symptômes associés, "
        "antécédents, traitements...). Ne donne pas encore de diagnostic, ne prescris rien, ne propose pas de "
        "rendez-vous. Réponds dans la langue du patient (français par défaut). Sois chaleureux et bref.\n"
        "INTERDIT : citer une maladie, un diagnostic possible, une liste de pathologies ou des pourcentages — le "
        "diagnostic est réservé au médecin. Ta réponse est uniquement la question suivante."
    )
    return [{"role": "system", "content": system}] + [
        {"role": m["role"], "content": m["content"]} for m in state["messages"]]


# Une « question » qui contient des pourcentages ou une liste de maladies est un diagnostic : jamais au patient.
_DIAG_RE = re.compile(r"\d+(?:[.,]\d+)?\s*%|probab|diagnostic|الاحتمالات", re.I)
QUESTION_SECOURS = "Pouvez-vous me décrire un peu plus ce que vous ressentez, et depuis quand ?"


def _sans_diagnostic(text: str) -> str:
    return QUESTION_SECOURS if _DIAG_RE.search(text or "") else text


def _question_text(state: State) -> str:
    return _sans_diagnostic(llm.chat(_question_msgs(state), temperature=0.4))


def questionner(state: State, config: RunnableConfig) -> dict:
    """Pose la question suivante (une seule, courte) : celle préparée pendant evaluer(), sinon on la génère."""
    write = get_stream_writer()   # no-op hors /chat/stream
    with _drafts_lock:
        draft = _drafts.pop(_thread(config), None)
    if draft is not None:
        try:
            text = draft.result().strip()
        except llm.LLMError:
            text = ""
        if text:
            write({"token": text})
            return _say(text)
    text = _question_text(state).strip()   # vérifiée avant d'être montrée (pas de diagnostic)
    write({"token": text})
    return _say(text)


def trouver_medecins(state: State, config: RunnableConfig) -> dict:
    """Cherche les médecins de la spécialité (repli : urgences si grave, puis médecine générale)."""
    with _drafts_lock:
        _drafts.pop(_thread(config), None)   # triage conclu : la question préparée ne sert plus
    t = dict(state["triage"])
    chaine = [t["specialite"]]
    if t["urgence"] == "ELEVEE":
        chaine.append("EMERGENCY")
    chaine.append("GENERAL_MEDICINE")
    for spec in dict.fromkeys(chaine):
        docs = spring.doctors(_token(config), spec)
        if docs:
            t["specialite_retenue"] = spec
            return {"triage": t, "medecins": docs}
    t["specialite_retenue"] = None
    return {"triage": t, "medecins": [], **_say(
        "Merci pour vos réponses. "
        "Malheureusement aucun médecin n'est disponible dans l'application pour le moment. "
        "Veuillez contacter l'accueil de l'hôpital.")}


def verifier_emploi(state: State, config: RunnableConfig) -> dict:
    """Lit l'emploi du temps de chaque médecin et récupère ses créneaux libres."""
    urgent = state["triage"]["urgence"] == "ELEVEE"
    slots = []
    for doc in state["medecins"][:5]:
        slots += spring.free_slots(_token(config), doc["id"], days=3 if urgent else 14, limit=10)
    if not slots and urgent:   # rien sous 3 jours : on élargit
        for doc in state["medecins"][:5]:
            slots += spring.free_slots(_token(config), doc["id"], days=14, limit=10)
    slots.sort(key=lambda s: (s["date"], s["heureDebut"]))
    if not slots:
        return {"creneaux": [], **_say(
            "Les médecins concernés n'ont aucun créneau libre dans les deux prochaines semaines. "
            "Veuillez contacter l'accueil de l'hôpital.")}
    return {"creneaux": slots, "deja_proposes": []}


def proposer(state: State) -> dict:
    t = state["triage"]
    vus = set(state.get("deja_proposes", []))
    restants = [s for s in state["creneaux"] if _slot_key(s) not in vus]
    if not restants:
        return {"options": [], **_say(
            "Je n'ai plus d'autres créneaux à vous proposer. Choisissez parmi les précédents en répondant "
            "« recommencer », ou contactez l'accueil.")} | {"deja_proposes": []}
    # Pour une urgence : les plus tôt. Sinon : varier médecin / demi-journée.
    options, cles = [], set()
    if t["urgence"] != "ELEVEE":
        for s in restants:
            k = (s["doctorId"], s["date"], s["heureDebut"] < "12:00")
            if k not in cles:
                cles.add(k)
                options.append(s)
            if len(options) == NB_OPTIONS:
                break
    for s in restants:
        if len(options) == NB_OPTIONS:
            break
        if s not in options:
            options.append(s)
    options.sort(key=lambda s: (s["date"], s["heureDebut"]))

    spec = SPECIALITES.get(t.get("specialite_retenue") or t["specialite"], t["specialite"])
    lignes = [f"{i}. Dr {s['doctorNom']} — {_fmt_slot(s)}" for i, s in enumerate(options, 1)]
    intro = "" if state.get("deja_proposes") else (
        # Pas de diagnostic au patient : seulement l'orientation (le diagnostic va au médecin, dans le rapport IA)
        f"Merci pour vos réponses. Je vous oriente vers : **{spec}**"
        + (" (cas jugé urgent)" if t["urgence"] == "ELEVEE" else "") + ".\n\n")
    alerte = ("\n\n⚠️ Si la douleur devient intense ou si vous avez du mal à respirer, appelez immédiatement "
              "le SAMU (190) ou rendez-vous aux urgences." if t["urgence"] == "ELEVEE" else "")
    texte = (intro + "Créneaux disponibles :\n" + "\n".join(lignes)
             + "\n\nRépondez avec le numéro du créneau, ou « autre » pour d'autres horaires." + alerte)
    return {"options": options, "stage": "choix",
            "deja_proposes": state.get("deja_proposes", []) + [_slot_key(s) for s in options],
            **_say(texte)}


MOTS = {"premier": 1, "1er": 1, "un": 1, "deux": 2, "deuxième": 2, "second": 2, "trois": 3, "troisième": 3}


def choisir(state: State) -> dict:
    msg = state["messages"][-1]["content"].strip().lower()
    n = len(state.get("options", []))
    if "recommencer" in msg:
        return {"choix": -1, "deja_proposes": []}
    m = re.search(r"\b(\d)\b", msg)
    court = len(msg.split()) <= 3   # « non », « non merci » = refus ; « non, pas d'allergie… » = hors sujet
    if not m and (re.search(r"autre|suivant|plus tard|pas dispo|aucun (ne|de)", msg) or (court and re.search(r"\bnon\b|aucun", msg))):
        return {"choix": -1}
    idx = int(m.group(1)) if m else next((v for k, v in MOTS.items() if re.search(rf"\b{k}\b", msg)), None)
    if idx and 1 <= idx <= n:
        return {"choix": idx - 1}
    return {"choix": -2, **_say(f"Merci de répondre avec un numéro entre 1 et {n}, ou « autre ».")}


def reserver(state: State, config: RunnableConfig) -> dict:
    t, s = state["triage"], state["options"][state["choix"]]
    # Motif visible par le patient : ses symptômes, pas de diagnostic (celui-ci est dans le rapport du médecin)
    motif = f"[Assistant IA] {t['resume'] or 'Pré-consultation par l’assistant'}".strip()
    try:
        rdv = spring.book(_token(config), s["doctorId"], s["date"], s["heureDebut"], motif[:1000], t["urgence"])
    except spring.SpringError as e:
        if e.status == 409:   # pris entre-temps : on le retire et on repropose
            return {"creneaux": [c for c in state["creneaux"] if _slot_key(c) != _slot_key(s)],
                    "stage": "choix", **_say("Ce créneau vient d'être réservé par quelqu'un d'autre. "
                                            "Répondez « autre » pour voir de nouveaux horaires.")}
        raise
    # Sous-agent : rapport pour le médecin, en tâche de fond (ne retarde pas la confirmation)
    rapport.lancer(dict(state), {**(rdv or {}), "doctorNom": (rdv or {}).get("doctorNom") or s["doctorNom"],
                                 "date": (rdv or {}).get("date") or s["date"],
                                 "heureDebut": (rdv or {}).get("heureDebut") or s["heureDebut"]})
    texte = (f"✅ Rendez-vous confirmé avec Dr {s['doctorNom']} le {_fmt_slot(s)}.\n"
             f"Statut : {'urgence signalée au médecin' if t['urgence'] == 'ELEVEE' else 'en attente de confirmation par le médecin'}.\n"
             "Un résumé de vos symptômes est transmis au médecin.\n"
             "Présentez-vous 15 minutes avant avec votre CIN. Cet avis ne remplace pas une consultation médicale.")
    if robot.is_now({"date": s["date"], "heureDebut": s["heureDebut"], "heureFin": s.get("heureFin"), **(rdv or {})}):
        texte += ("\n\n🤖 Votre rendez-vous est imminent : le robot de l'accueil peut vous accompagner jusqu'au "
                  "cabinet du médecin. Cliquez sur « Me guider » ou dites « guide-moi ».")
    return {"rendez_vous": rdv, "stage": "termine", "options": [], **_say(texte)}


def apres_rdv(state: State) -> dict:
    r = state.get("rendez_vous") or {}
    return _say(f"Votre rendez-vous du {r.get('date', '')} à {r.get('heureDebut', '')} avec Dr {r.get('doctorNom', '')} "
                "est enregistré. Pour un nouveau problème de santé, démarrez une nouvelle consultation.")


# ---------------------------------------------------------------- graph
def _depart(state: State) -> str:
    return {"choix": "choisir", "termine": "apres_rdv"}.get(state.get("stage", "triage"), "evaluer")


def build_graph():
    g = StateGraph(State)
    for name, fn in [("evaluer", evaluer), ("questionner", questionner), ("trouver_medecins", trouver_medecins),
                     ("verifier_emploi", verifier_emploi), ("proposer", proposer), ("choisir", choisir),
                     ("reserver", reserver), ("apres_rdv", apres_rdv)]:
        g.add_node(name, fn)
    g.add_conditional_edges(START, _depart, ["evaluer", "choisir", "apres_rdv"])
    g.add_conditional_edges("evaluer", lambda s: "trouver_medecins" if s["triage"]["conclu"] else "questionner",
                            ["trouver_medecins", "questionner"])
    g.add_edge("questionner", END)
    g.add_conditional_edges("trouver_medecins", lambda s: "verifier_emploi" if s["medecins"] else END,
                            ["verifier_emploi", END])
    g.add_conditional_edges("verifier_emploi", lambda s: "proposer" if s["creneaux"] else END, ["proposer", END])
    g.add_edge("proposer", END)
    g.add_conditional_edges("choisir", lambda s: {-1: "proposer", -2: END}.get(s["choix"], "reserver"),
                            ["proposer", "reserver", END])
    g.add_edge("reserver", END)
    g.add_edge("apres_rdv", END)
    return g.compile(checkpointer=MemorySaver())


graph = build_graph()
