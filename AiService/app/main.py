"""
Service IA de l'hôpital :
  POST /ocr/cin          photo de la CIN (mobile)  -> champs lus par YOLO + PaddleOCR
  POST /chat             message du patient        -> agent LangGraph (triage + rendez-vous)
  POST /chat/stream      idem en Server-Sent Events (jetons + étapes + vue finale)
  WS   /voice/ws         appel vocal (Gemini Live, derja / fr / en) piloté par le même agent
  GET  /chat/{session}   état d'une conversation (pour la reprendre)
  GET  /robot/eligible   rendez-vous « maintenant » pour lequel le robot peut guider le patient
  POST /robot/guide      demande au robot d'accompagner le patient au cabinet (file d'attente)
  GET/DELETE /robot/guide/{id}  suivi / annulation de la demande
Lancement :  uvicorn app.main:app --host 0.0.0.0 --port 8000
"""
import json
import logging
import re
import queue
import threading
import time

from fastapi import FastAPI, File, Header, HTTPException, UploadFile, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import agent, config, llm, ocr, robot, spring, voice

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")

app = FastAPI(title="Hôpital Intelligent — Service IA")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.on_event("startup")
def _preload():
    if config.OCR_PRELOAD:   # en tâche de fond : le chat répond pendant le chargement
        threading.Thread(target=lambda: _safe(ocr.load), daemon=True).start()


@app.on_event("startup")
async def _prechauffer_voix():
    if config.GEMINI_API_KEY:   # messages d'attente de l'appel vocal (« Lahtha, nchouf… »), en tâche de fond
        voice.prechauffer_attente()


def _safe(fn):
    try:
        fn()
    except Exception as e:  # visible via /health
        print("OCR non chargé :", e)


@app.get("/health")
def health():
    return {"status": "ok", "model": config.LLM_MODEL, "spring": config.SPRING_URL, "ocr": ocr.status(),
            "gemini": bool(config.GEMINI_API_KEY), "stt_model": config.GEMINI_STT_MODEL, "live_models": config.GEMINI_LIVE_MODELS, "api_version": config.GEMINI_API_VERSION or "v1beta",
            "diagnostic_model": config.DIAGNOSTIC_MODEL}


# ------------------------------------------------------------------ OCR
@app.post("/ocr/cin")
async def scan_cin(image: UploadFile = File(...)):
    data = await image.read()
    if not data:
        raise HTTPException(400, "Image vide.")
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(413, "Image trop lourde (15 Mo max).")
    try:
        result = ocr.scan(data)
    except Exception as e:
        raise HTTPException(500, f"Lecture de la CIN impossible : {e}")
    if not result["isCin"]:
        raise HTTPException(422, "Aucune carte d'identité détectée. Cadrez le recto de la CIN, bien éclairé.")
    return result


# ------------------------------------------------------------------ Chat
_profils: dict[str, tuple[float, dict]] = {}


def _patient(authorization: str | None) -> tuple[str, dict]:
    """Valide le JWT auprès de Spring (cache 5 min) et renvoie (token, profil patient)."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Connexion requise.")
    token = authorization[7:]
    hit = _profils.get(token)
    if hit and time.time() - hit[0] < 300:
        return token, hit[1]
    try:
        profil = spring.me(token)
    except spring.SpringError as e:
        raise HTTPException(401 if e.status in (401, 403) else 502, str(e))
    _profils[token] = (time.time(), profil)
    return token, profil


class ChatIn(BaseModel):
    session_id: str = Field(min_length=4, max_length=80)
    message: str = Field(min_length=1, max_length=2000)


def _view(state: dict, session_id: str) -> dict:
    return {
        "session_id": session_id,
        "reply": state.get("reply", ""),
        "stage": state.get("stage", "triage"),
        "triage": {k: v for k, v in (state.get("triage") or {}).items()} or None,
        "options": [
            {"index": i, "doctorId": s["doctorId"], "doctorNom": s["doctorNom"], "speciality": s.get("speciality"),
             "date": s["date"], "heureDebut": s["heureDebut"], "heureFin": s["heureFin"]}
            for i, s in enumerate(state.get("options") or [], 1)
        ] if state.get("stage") == "choix" else [],
        "rendez_vous": state.get("rendez_vous"),
        "messages": state.get("messages", []),
    }


def _cfg(token: str, profil: dict, session_id: str) -> dict:
    # thread lié au patient : un autre patient ne peut pas lire cette conversation
    return {"configurable": {"thread_id": f"{profil['cin']}:{session_id}", "token": token}}


_historiques: dict[str, tuple[float, list]] = {}


def _historique(token: str) -> list[dict]:
    """Maladies confirmées du patient (cache 5 min). Jamais bloquant pour le chat."""
    hit = _historiques.get(token)
    if hit and time.time() - hit[0] < 300:
        return hit[1]
    try:
        h = spring.historique(token)
    except spring.SpringError as e:
        print("Historique indisponible :", e)
        h = []
    _historiques[token] = (time.time(), h)
    return h


def agent_input(token: str, profil: dict, message: str, canal: str = "TEXTE", langue: str | None = None) -> dict:
    inp = {"messages": [{"role": "user", "content": message.strip()}], "reply": "",
           "patient": {"nom": profil.get("nom"), "age": profil.get("age"), "sexe": profil.get("sexe")},
           "historique": _historique(token), "canal": canal}
    if langue:
        inp["langue"] = langue
    return inp


def _robot_shortcut(token: str, profil: dict, session_id: str, message: str) -> dict | None:
    """« Guide-moi chez le médecin » / « nheb el robot ywassalni » : demande au robot, sans passer par l'agent.
    Sans rendez-vous imminent et sans le mot « robot », le message reste pour l'agent de triage."""
    if not robot.is_guide_request(message):
        return None
    res = robot.chat_request(token, profil)
    if res.get("code") == "NO_RDV" and not re.search(robot._ROBOT, message.lower()):
        return None
    state = agent.graph.get_state(_cfg(token, profil, session_id)).values or {}
    return {**_view(state, session_id), "reply": res["reply_fr"], "robot": res["robot"]}


@app.post("/chat")
def chat(body: ChatIn, authorization: str | None = Header(default=None)):
    token, profil = _patient(authorization)
    cfg = _cfg(token, profil, body.session_id)
    short = _robot_shortcut(token, profil, body.session_id, body.message)
    if short:
        return short
    try:
        state = agent.graph.invoke(agent_input(token, profil, body.message), cfg)
    except llm.LLMError as e:
        raise HTTPException(502, str(e))
    except spring.SpringError as e:
        raise HTTPException(502 if e.status >= 500 else e.status, str(e))
    return _view(state, body.session_id)


STEP_LABELS = {
    "evaluer": "J'analyse vos réponses…",
    "questionner": "Je prépare la question suivante…",
    "trouver_medecins": "Je cherche les médecins de la spécialité…",
    "verifier_emploi": "Je consulte leurs emplois du temps…",
    "proposer": "Je sélectionne des créneaux…",
    "choisir": "Je lis votre choix…",
    "reserver": "Je réserve le rendez-vous…",
}


def _sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, default=str)}\n\n"


@app.post("/chat/stream")
def chat_stream(body: ChatIn, authorization: str | None = Header(default=None)):
    """Même échange que POST /chat, en Server-Sent Events :
    step {node,label} · token {t} · done {vue complète} · error {status,detail} · ping."""
    token, profil = _patient(authorization)
    cfg = _cfg(token, profil, body.session_id)
    inp = agent_input(token, profil, body.message)
    q: queue.Queue = queue.Queue()

    def run():
        try:
            short = _robot_shortcut(token, profil, body.session_id, body.message)
            if short:
                q.put(_sse("done", short))
                return
            q.put(_sse("step", {"node": "evaluer", "label": STEP_LABELS["evaluer"]}))
            for mode, chunk in agent.graph.stream(inp, cfg, stream_mode=["custom", "updates"]):
                if mode == "custom" and "token" in chunk:
                    q.put(_sse("token", {"t": chunk["token"]}))
                elif mode == "updates":
                    for node in chunk:
                        nxt = {"evaluer": None, "trouver_medecins": "verifier_emploi",
                               "verifier_emploi": "proposer", "choisir": None}.get(node)
                        if node == "evaluer":
                            conclu = ((chunk[node] or {}).get("triage") or {}).get("conclu")
                            nxt = "trouver_medecins" if conclu else "questionner"
                        if nxt:
                            q.put(_sse("step", {"node": nxt, "label": STEP_LABELS[nxt]}))
            state = agent.graph.get_state(cfg).values or {}
            q.put(_sse("done", _view(state, body.session_id)))
        except llm.LLMError as e:
            q.put(_sse("error", {"status": 502, "detail": str(e)}))
        except spring.SpringError as e:
            q.put(_sse("error", {"status": 502 if e.status >= 500 else e.status, "detail": str(e)}))
        except Exception as e:
            q.put(_sse("error", {"status": 500, "detail": f"Erreur interne : {e}"}))
        finally:
            q.put(None)

    threading.Thread(target=run, daemon=True).start()

    def events():
        while True:
            try:
                item = q.get(timeout=15)
            except queue.Empty:
                yield ": ping\n\n"
                continue
            if item is None:
                return
            yield item

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.websocket("/voice/ws")
async def voice_ws(ws: WebSocket):
    await voice.handle(ws)


@app.get("/chat/{session_id}")
def chat_state(session_id: str, authorization: str | None = Header(default=None)):
    token, profil = _patient(authorization)
    snap = agent.graph.get_state(_cfg(token, profil, session_id))
    return _view(snap.values or {}, session_id)


@app.get("/rendez-vous")
def mes_rendez_vous(authorization: str | None = Header(default=None)):
    token, _ = _patient(authorization)
    return spring.my_rendez_vous(token)


# ------------------------------------------------------------------ Robot guide
class GuideIn(BaseModel):
    rendez_vous_id: str | None = None


def _robot_http(fn, *args):
    try:
        return fn(*args)
    except robot.RobotError as e:
        raise HTTPException(e.status, {"code": e.code, "message": str(e)})
    except spring.SpringError as e:
        raise HTTPException(502 if e.status >= 500 else e.status, str(e))


@app.get("/robot/eligible")
def robot_eligible(authorization: str | None = Header(default=None)):
    token, _ = _patient(authorization)
    rdv = _robot_http(robot.current_rdv, token)
    return {"rendez_vous": rdv, "enabled": bool(config.ROBOT_URL),
            "window_before_min": config.ROBOT_WINDOW_BEFORE_MIN}


@app.post("/robot/guide")
def robot_guide(body: GuideIn | None = None, authorization: str | None = Header(default=None)):
    token, profil = _patient(authorization)
    return _robot_http(robot.request_guide, token, profil, body.rendez_vous_id if body else None)


@app.get("/robot/guide/{job_id}")
def robot_guide_status(job_id: str, authorization: str | None = Header(default=None)):
    _, profil = _patient(authorization)
    return _robot_http(robot.status, job_id, profil)


@app.delete("/robot/guide/{job_id}")
def robot_guide_cancel(job_id: str, authorization: str | None = Header(default=None)):
    _, profil = _patient(authorization)
    return _robot_http(robot.cancel, job_id, profil)
