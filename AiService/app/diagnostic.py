"""
Diagnostic des maladies probables par le modèle personnel mediassist-8b (français uniquement),
via le même endpoint Open WebUI que l'agent (LLM_API_URL / LLM_API_KEY), modèle DIAGNOSTIC_MODEL.

Le sous-agent rapport lui envoie toujours des symptômes déjà traduits en français.
Si le modèle est indisponible (erreur, délai DIAGNOSTIC_TIMEOUT, JSON illisible), on renvoie la
maladie estimée au triage, marquée source="llm_provisoire".
"""
import re

from . import config, llm

PROMPT = (
    "Tu es un modèle d'aide au diagnostic médical. À partir des symptômes d'un patient, donne les "
    "maladies les plus probables (au plus 5), de la plus probable à la moins probable, avec une probabilité "
    "entre 0 et 1. La 1re ligne donne l'âge et le sexe du patient (ex. « 24, male »). Tiens compte des antécédents confirmés. Noms de maladies en français médical standard.\n"
    "Réponds UNIQUEMENT avec un objet JSON, sans texte autour :\n"
    '{"maladies": [{"nom": "...", "probabilite": 0.0}]}'
)


SEXE_EN = {"M": "male", "F": "female"}


def entete_patient(age, sexe) -> str:
    """1re ligne attendue par mediassist : « 24, male » / « 60, female » (ce qui est connu)."""
    bits = []
    try:
        if age and int(age) > 0:
            bits.append(str(int(age)))
    except (TypeError, ValueError):
        pass
    if SEXE_EN.get(str(sexe or "").upper()):
        bits.append(SEXE_EN[str(sexe).upper()])
    return ", ".join(bits)


def predict(symptomes_fr: list[str], texte_fr: str, antecedents: list[str] | None = None,
            repli: str | None = None, age=None, sexe=None) -> dict:
    entete = entete_patient(age, sexe)
    user = ((entete + "\n") if entete else "") + (
            f"Symptômes : {', '.join(symptomes_fr) or 'non précisés'}\n"
            f"Description : {texte_fr or '-'}\n"
            f"Antécédents : {', '.join(antecedents or []) or 'aucun'}")
    try:
        res = llm.chat_json([{"role": "system", "content": PROMPT}, {"role": "user", "content": user}],
                            model=config.DIAGNOSTIC_MODEL, timeout=config.DIAGNOSTIC_TIMEOUT) or {}
        maladies = []
        for m in res.get("maladies") or []:
            if not isinstance(m, dict) or not m.get("nom"):
                continue
            try:
                p = float(m["probabilite"]) if m.get("probabilite") is not None else None
            except (TypeError, ValueError):
                p = None
            if p is not None and p > 1:      # le modèle répond parfois en pourcentage
                p = p / 100
            # Le modèle colle parfois la probabilité au nom : « Céphalée de tension (100.0%) »
            nom = re.sub(r"\s*\(?\s*\d+(?:[.,]\d+)?\s*%\s*\)?\s*$", "", str(m["nom"])).strip()
            maladies.append({"nom": nom or str(m["nom"]).strip(), "probabilite": p})
        if maladies:
            maladies.sort(key=lambda m: -(m["probabilite"] or 0))
            return {"maladies": maladies[:5], "source": "modele"}
        print("Diagnostic : réponse vide ou illisible de", config.DIAGNOSTIC_MODEL)
    except llm.LLMError as e:
        print("Modèle de diagnostic indisponible :", e)
    return {"maladies": [{"nom": repli or "Symptômes à préciser en consultation", "probabilite": None}],
            "source": "llm_provisoire"}
