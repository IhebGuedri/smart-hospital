"""
Robot guide : un patient qui a un rendez-vous MAINTENANT peut demander au robot de l'accueil de
l'accompagner jusqu'au cabinet du médecin (bouton, chat, ou à la voix en derja / fr / en).

Le robot est piloté par le serveur Flask du dossier Robot/raspberry (ROBOT_URL) :
    POST   /api/guide            {patient_key, patient, doctor_id, doctor_nom} -> demande (file d'attente)
    GET    /api/guide/<id>       état : queued | guiding | arrived | done | failed | cancelled
    DELETE /api/guide/<id>       annule une demande encore en attente
Un seul robot : s'il accompagne déjà un autre patient, la demande attend (« il arrive bientôt »).
"""
import re
import threading
from datetime import date, datetime, timedelta

import httpx

from . import config, spring


class RobotError(RuntimeError):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code = status, code


# job robot -> CIN du patient (un patient ne lit / n'annule que ses propres demandes)
_owners: dict[str, str] = {}
_owners_lock = threading.Lock()


# ------------------------------------------------------------------ rendez-vous « maintenant »
def _hhmm(value) -> tuple[int, int] | None:
    m = re.match(r"(\d{1,2}):(\d{2})", str(value or ""))
    return (int(m.group(1)), int(m.group(2))) if m else None


def window(rdv: dict) -> tuple[datetime, datetime] | None:
    """Plage pendant laquelle le guidage est possible : de WINDOW_BEFORE min avant le début
    jusqu'à la fin du créneau (au moins WINDOW_AFTER min après le début)."""
    try:
        day = date.fromisoformat(str(rdv.get("date"))[:10])
    except ValueError:
        return None
    hd = _hhmm(rdv.get("heureDebut"))
    if not hd:
        return None
    start = datetime.combine(day, datetime.min.time()).replace(hour=hd[0], minute=hd[1])
    hf = _hhmm(rdv.get("heureFin"))
    end = start.replace(hour=hf[0], minute=hf[1]) if hf else start
    end = max(end, start + timedelta(minutes=config.ROBOT_WINDOW_AFTER_MIN))
    return start - timedelta(minutes=config.ROBOT_WINDOW_BEFORE_MIN), end


def is_now(rdv: dict | None) -> bool:
    if not rdv or rdv.get("statut") == "ANNULE":
        return False
    w = window(rdv)
    return bool(w) and w[0] <= datetime.now() <= w[1]


def current_rdv(token: str, rdv_id: str | None = None) -> dict | None:
    """Rendez-vous du patient connecté pour lequel le robot peut le guider maintenant (le plus proche)."""
    rdvs = [r for r in (spring.my_rendez_vous(token) or []) if is_now(r)]
    if rdv_id:
        rdvs = [r for r in rdvs if str(r.get("id")) == str(rdv_id)]
    rdvs.sort(key=lambda r: abs((window(r)[0] - datetime.now()).total_seconds()))
    return rdvs[0] if rdvs else None


# ------------------------------------------------------------------ appels au serveur du robot
def _call(method: str, path: str, **kw) -> dict:
    if not config.ROBOT_URL:
        raise RobotError(503, "ROBOT_DOWN", "Le robot guide n'est pas configuré (ROBOT_URL).")
    headers = {"X-Robot-Key": config.ROBOT_API_KEY} if config.ROBOT_API_KEY else {}
    try:
        r = httpx.request(method, f"{config.ROBOT_URL}{path}", headers=headers, timeout=8, **kw)
    except httpx.HTTPError as e:
        raise RobotError(503, "ROBOT_DOWN", "Le robot guide est injoignable pour le moment.") from e
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code >= 400:
        raise RobotError(r.status_code, data.get("code") or "ROBOT_ERROR",
                         data.get("error") or f"Robot : erreur HTTP {r.status_code}")
    return data


def _owned(job_id: str, profil: dict):
    with _owners_lock:
        if _owners.get(job_id) != profil.get("cin"):
            raise RobotError(404, "NOT_FOUND", "Demande de guidage introuvable.")


def request_guide(token: str, profil: dict, rdv_id: str | None = None) -> dict:
    rdv = current_rdv(token, rdv_id)
    if rdv is None:
        raise RobotError(409, "NO_RDV", "Le robot ne peut vous accompagner que pour un rendez-vous imminent "
                                        f"(dans moins de {config.ROBOT_WINDOW_BEFORE_MIN} minutes). "
                                        "Vous n'avez pas de rendez-vous maintenant.")
    job = _call("POST", "/api/guide", json={
        "patient_key": profil.get("cin"), "patient": profil.get("nom") or "Patient",
        "doctor_id": str(rdv.get("doctorId") or ""), "doctor_nom": rdv.get("doctorNom") or "",
    })
    with _owners_lock:
        _owners[job["id"]] = profil.get("cin")
    return _out(job, rdv)


def status(job_id: str, profil: dict) -> dict:
    _owned(job_id, profil)
    return _out(_call("GET", f"/api/guide/{job_id}"))


def cancel(job_id: str, profil: dict) -> dict:
    _owned(job_id, profil)
    return _out(_call("DELETE", f"/api/guide/{job_id}"))


def _out(job: dict, rdv: dict | None = None) -> dict:
    out = {**job, "text": describe(job)}
    if rdv:
        out["rendez_vous"] = {k: rdv.get(k) for k in ("id", "doctorId", "doctorNom", "date", "heureDebut", "heureFin")}
    return out


def describe(job: dict) -> str:
    """Phrase pour le patient (affichée, et traduite par la voix)."""
    doc = f"Dr {job['doctor_nom']}" if job.get("doctor_nom") else "votre médecin"
    st = job.get("status")
    if st == "queued":
        if not job.get("robot_online"):
            return ("Votre demande est enregistrée, mais le robot est momentanément indisponible. "
                    "Il viendra dès qu'il sera reconnecté ; sinon adressez-vous à l'accueil.")
        ahead = job.get("ahead") or 0
        if ahead == 0 and job.get("robot_at_reception"):
            return f"Le robot part de l'accueil dans un instant pour vous accompagner chez {doc}. Restez près de lui."
        if ahead == 0:
            return ("Le robot termine un accompagnement et revient à l'accueil : il arrive bientôt pour vous. "
                    "Attendez à l'accueil.")
        return (f"Le robot accompagne un autre patient en ce moment. Il arrive bientôt pour vous "
                f"({ahead} patient{'s' if ahead > 1 else ''} avant vous). Attendez à l'accueil.")
    if st == "guiding":
        return f"Le robot vous accompagne : suivez-le jusqu'au cabinet de {doc}."
    if st in ("arrived", "done"):
        return f"Vous êtes arrivé au cabinet de {doc}. Bonne consultation !"
    return job.get("message") or "La demande de guidage est terminée."


# ------------------------------------------------------------------ demande en langage naturel
_ROBOT = r"robo|روبو"
_VERBE = (r"guid|accompagn|emm[eè]n|am[eè]n|conduis|conduire|montre[rz]?\s+(moi\s+)?le\s+chemin|"
          r"take me|bring me|lead me|walk me|show me the way|escort|"
          r"wass?[ae]l|wsal|warr?ini|wrini|وصل|ورّ?يني|خوذني|هزني")
_LIEU = r"salle|cabinet|bureau|docteur|m[ée]decin|tbib|t[ée]bib|طبيب|دكتور|doctor|doc\b|room|office|chambre"


def is_guide_request(text: str) -> bool:
    t = (text or "").lower()
    return bool(re.search(_ROBOT, t) or (re.search(_VERBE, t) and re.search(_LIEU, t)))


def chat_request(token: str, profil: dict) -> dict:
    """Demande faite au chat ou à la voix : {"reply_fr", "robot"|None}. Ne lève pas d'erreur."""
    try:
        job = request_guide(token, profil)
        return {"reply_fr": "🤖 " + job["text"], "robot": job}
    except RobotError as e:
        return {"reply_fr": str(e), "robot": None, "code": e.code}
    except spring.SpringError as e:
        return {"reply_fr": f"Impossible de vérifier vos rendez-vous : {e}", "robot": None, "code": "SPRING"}
