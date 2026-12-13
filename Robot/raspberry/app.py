"""
Hospital robot - web interface + MQTT (runs on the PC; the Mosquitto broker runs on the Raspberry Pi)

- Record a new path for a room ("Doctor Martin's room"), save it in SQLite.
- "Go" to a room: the saved path is sent to the robot, which replays it.
- "Return": the robot follows the path back to the start.
- Link check: shows separately whether the broker, the ESP32 (WiFi) and the Arduino answer.

Run:   python app.py      then open  http://localhost:5000
       (settings: .env file next to this script, e.g. MQTT_HOST=<ip-du-raspberry> ; see .env.example)
"""

import json
import os
import sqlite3
import threading
import time
from datetime import datetime

import paho.mqtt.client as mqtt
from flask import Flask, Response, jsonify, request


def load_env(path):
    """Reads KEY=value lines from .env (no extra package needed). A variable already set in the
    environment wins over the file."""
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8-sig") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            os.environ.setdefault(key.strip(), value)


_HERE = os.path.dirname(os.path.abspath(__file__))
load_env(os.path.join(_HERE, ".env"))                 # raspberry/.env (if copied alone on the Pi)
load_env(os.path.join(os.path.dirname(_HERE), ".env"))  # Robot/.env (shared with the ESP sketches)

# ===================== SETTINGS =====================
MQTT_HOST = os.environ.get("MQTT_HOST", "localhost")   # IP of the Raspberry Pi (broker), set in .env
MQTT_PORT = 1883
ROBOT_ID = "robot1"
WEB_PORT = 5000
MAX_STEPS = 60               # must match MAX_STEPS in the Arduino code
PING_EVERY_S = 10            # the server asks the Arduino for its status this often
ARDUINO_TIMEOUT_S = 25       # no answer for this long = Arduino not responding
PATH_TIMEOUT_S = 10          # after "save", the path must arrive within this time
# --- Patient guidance (requests come from the hospital AI service)
ARRIVAL_WAIT_S = int(os.environ.get("ARRIVAL_WAIT_S", "10"))    # stays at the door before going back
TRIP_TIMEOUT_S = int(os.environ.get("TRIP_TIMEOUT_S", "300"))   # no ARRIVED after this = trip failed
JOB_KEEP_S = 1800            # finished guidance requests stay readable this long
ROBOT_API_KEY = os.environ.get("ROBOT_API_KEY", "")            # if set, /api/guide needs X-Robot-Key
# ====================================================

BASE = f"hospital/{ROBOT_ID}"
DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "paths.db")

STEP_FWD, STEP_BACK, STEP_TURN = 1, 2, 3

state = {
    "mqtt_connected": False,  # this server <-> broker (Raspberry Pi)
    "online": False,          # ESP32 <-> broker
    "last_arduino": 0.0,      # time of the last message that came from the Arduino
    "status": "",
    "pending_room": None,     # room name of the path being recorded
    "live_steps": [],         # steps received while recording
    "rec_stop_at": None,      # time "save" was clicked, waiting for the path
    "target": None,           # room the robot is going to
    "message": "",
}
# Guidance: one robot, several patients. The robot waits at the reception, leads a patient to the
# doctor's room, waits ARRIVAL_WAIT_S, comes back, then takes the next patient in the queue.
#   phase: reception | guiding | at_room | returning | blocked (operator must put it back) | manual
guide = {
    "phase": "reception",
    "jobs": [],               # guidance requests, oldest first
    "current": None,          # id of the job being guided
    "room": None,             # room of the current trip (for the way back)
    "since": 0.0,             # when the current phase started
}
lock = threading.RLock()      # re-entrant: guidance code sends commands while holding it
client = None


# ===================== DATABASE =====================
def db():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con


def init_db():
    with db() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS rooms (
                   id INTEGER PRIMARY KEY AUTOINCREMENT,
                   name TEXT UNIQUE NOT NULL,
                   steps TEXT NOT NULL,
                   updated_at TEXT NOT NULL)"""
        )
        cols = [r[1] for r in con.execute("PRAGMA table_info(rooms)")]
        if "doctor" not in cols:   # doctor linked to the room (id or name from the hospital app)
            con.execute("ALTER TABLE rooms ADD COLUMN doctor TEXT")


def save_room(name, steps):
    now = datetime.now().isoformat(timespec="seconds")
    with db() as con:
        con.execute(
            """INSERT INTO rooms(name, steps, updated_at) VALUES(?, ?, ?)
               ON CONFLICT(name) DO UPDATE SET steps = excluded.steps,
                                               updated_at = excluded.updated_at""",
            (name, json.dumps(steps), now),
        )


def list_rooms():
    with db() as con:
        rows = con.execute("SELECT id, name, steps, updated_at, doctor FROM rooms ORDER BY name").fetchall()
    return [
        {"id": r["id"], "name": r["name"], "steps": json.loads(r["steps"]), "updated_at": r["updated_at"],
         "doctor": r["doctor"] or ""}
        for r in rows
    ]


def get_room(room_id):
    with db() as con:
        r = con.execute("SELECT id, name, steps FROM rooms WHERE id = ?", (room_id,)).fetchone()
    if r is None:
        return None
    return {"id": r["id"], "name": r["name"], "steps": json.loads(r["steps"])}


# ===================== MQTT =====================
BOOT_TEXT = {
    "BOOT_WATCHDOG": "il était bloqué, le watchdog l'a relancé",
    "BOOT_BROWNOUT": "chute de tension",
    "BOOT_RESET": "bouton reset ou téléversement",
}
POWER_HINT = ("Cause probable : chute de tension quand les moteurs démarrent. Vérifie les piles/la batterie "
              "(chargées ?), et alimente l'ESP32-CAM séparément ou ajoute un condensateur 470–1000 µF sur son 5 V.")

def on_connect(c, userdata, *args):
    with lock:
        state["mqtt_connected"] = True
    c.subscribe(f"{BASE}/#")
    c.publish(f"{BASE}/cmd", "PING", qos=1)


def on_disconnect(c, userdata, *args):
    with lock:
        state["mqtt_connected"] = False
        state["online"] = False


def on_message(c, userdata, msg):
    topic = msg.topic[len(BASE) + 1:]
    payload = msg.payload.decode(errors="replace").strip()

    with lock:
        if topic == "online":
            state["online"] = payload == "online"
            return

        if topic == "espboot":
            if payload != "POWERON":
                state["message"] = (f"L'ESP32-CAM a redémarré (raison : {payload}). "
                                    + (POWER_HINT if payload == "BROWNOUT" else ""))
            return

        if topic not in ("status", "step", "path"):
            return                      # e.g. our own commands on .../cmd

        if topic == "status" and payload.startswith("BOOT_"):
            if not msg.retain and payload != "BOOT_POWER":
                was_recording = state["status"] == "RECORDING"
                state["message"] = (f"L'Arduino a redémarré ({BOOT_TEXT.get(payload, payload)}). "
                                    + ("L'enregistrement en cours est perdu, recommence-le. " if was_recording else "")
                                    + (POWER_HINT if payload in ("BOOT_BROWNOUT", "BOOT_WATCHDOG") else ""))
                state["pending_room"] = None
                state["rec_stop_at"] = None
                guide_on_status("BOOT")
            if not msg.retain:
                state["last_arduino"] = time.time()
            return                      # an "IDLE" status follows right after

        # The retained status is an old message: it does not prove the Arduino is alive now
        if not msg.retain:
            state["last_arduino"] = time.time()

        if topic == "status":
            state["status"] = payload
            if not msg.retain:
                guide_on_status(payload)
            if payload == "ARRIVED" and state["target"]:
                state["message"] = f"Arrivé : {state['target']}"
            elif payload == "STOPPED":
                state["message"] = "Robot arrêté."
            elif payload == "OBSTACLE":
                state["message"] = "Obstacle détecté : le robot le contourne puis revient sur son trajet."
            elif payload == "BLOCKED":
                state["message"] = ("Trajet interrompu : le robot est bloqué par des obstacles "
                                    "(des deux côtés, ou contournement trop long).")
            elif payload == "GYRO_ERROR":
                state["message"] = ("Trajet interrompu : le gyroscope ne répond plus, le robot ne peut pas "
                                    "tourner. Vérifie les fils SDA (A4) / SCL (A5) du MPU6050.")
            elif payload == "NO_PATH":
                state["message"] = "Le robot n'a pas reçu de trajet."
            elif payload == "NOT_RECORDING":
                state["message"] = "Le robot n'était pas en train d'enregistrer."
                state["rec_stop_at"] = None

        elif topic == "step":
            # "num,type,value"
            try:
                _, t, v = (int(x) for x in payload.split(","))
                state["live_steps"].append([t, v])
            except ValueError:
                pass

        elif topic == "path":
            try:
                steps = json.loads(payload)
            except json.JSONDecodeError:
                state["message"] = "Trajet reçu illisible (liaison série Arduino → ESP32 ?)."
                return
            room = state["pending_room"] or "Trajet " + datetime.now().strftime("%d-%m %H:%M:%S")
            save_room(room, steps)
            state["pending_room"] = None
            state["rec_stop_at"] = None
            state["message"] = f"Trajet enregistré pour « {room} » ({len(steps)} étapes)."


def make_client():
    # Unique client id: two servers with the same id would keep disconnecting each other
    cid = f"hospital-web-{os.getpid()}"
    try:  # paho-mqtt 2.x
        c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=cid)
    except AttributeError:  # paho-mqtt 1.x
        c = mqtt.Client(client_id=cid)
    c.on_connect = on_connect
    c.on_disconnect = on_disconnect
    c.on_message = on_message
    # connect_async: the web page still starts if the Pi is not reachable yet,
    # and paho keeps retrying in the background until the broker answers.
    c.reconnect_delay_set(min_delay=1, max_delay=10)
    c.connect_async(MQTT_HOST, MQTT_PORT, keepalive=30)
    c.loop_start()
    return c


def ping_loop():
    """Ask the Arduino for its status regularly, to know if it is still answering."""
    while True:
        time.sleep(PING_EVERY_S)
        with lock:
            ok = state["mqtt_connected"] and state["online"]
        if ok:
            client.publish(f"{BASE}/cmd", "PING", qos=1)


def send_commands(lines):
    """Publish commands to the robot. Returns an error text, or None if sent."""
    if client is None or not client.is_connected():
        return f"Pas de connexion au broker MQTT ({MQTT_HOST}). Vérifie que le Raspberry et Mosquitto tournent."
    with lock:
        online = state["online"]
    if not online:
        return "Le robot (ESP32-CAM) est hors ligne : vérifie son alimentation et son Wi-Fi."
    info = client.publish(f"{BASE}/cmd", "\n".join(lines), qos=1)
    if info.rc != mqtt.MQTT_ERR_SUCCESS:
        return "Envoi MQTT impossible."
    return None


def send_path_and_go(steps):
    lines = ["CLR"] + [f"ADD:{t},{v}" for t, v in steps] + ["LOADED", "REPLAY"]
    return send_commands(lines)


def merge_turns(steps):
    """Join turns that follow each other into one (each turn adds a small error),
    keep the angle between -180 and +180 deg, drop turns that cancel out."""
    out = []
    for t, v in steps:
        if t == STEP_TURN and out and out[-1][0] == STEP_TURN:
            out[-1][1] += v
        else:
            out.append([t, v])
    result = []
    for t, v in out:
        if t == STEP_TURN:
            v = (v + 1800) % 3600 - 1800        # tenths of degree, -180..+180
            if v == -1800:
                v = 1800
            if abs(v) < 20:                     # < 2 deg: nothing to do
                continue
        result.append([t, v])
    return result


def return_path(steps):
    """Path back to the start: U-turn, steps in reverse order with turns inverted, U-turn."""
    back = [[t, -v if t == STEP_TURN else v] for t, v in reversed(steps)]
    return merge_turns([[STEP_TURN, 1800]] + back + [[STEP_TURN, 1800]])


def arduino_ok():
    return time.time() - state["last_arduino"] < ARDUINO_TIMEOUT_S


# ===================== PATIENT GUIDANCE =====================
import re
import unicodedata
import uuid

STOP_WORDS = {"dr", "docteur", "doctor", "doc", "pr", "professeur", "salle", "cabinet", "bureau", "room",
              "de", "du", "des", "la", "le", "les", "d", "l"}
FAIL_TEXT = {
    "BLOCKED": "le robot est bloqué par un obstacle",
    "GYRO_ERROR": "le gyroscope du robot ne répond plus",
    "STOPPED": "le robot a été arrêté",
    "NO_PATH": "le robot n'a pas reçu le trajet",
    "BOOT": "le robot a redémarré",
    "TIMEOUT": "le robot n'est pas arrivé à temps",
}


def _tokens(text):
    t = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    return {w for w in re.split(r"[^a-z0-9]+", t) if w and w not in STOP_WORDS}


def find_room(doctor_id, doctor_nom):
    """Room of a doctor: first the room explicitly linked to the doctor (id or name in the 'doctor' column),
    then a room whose name matches the doctor's name (« Dr Aya » <-> « Aya Ben Salah »)."""
    rooms = [r for r in list_rooms() if r["steps"]]
    did = str(doctor_id or "").strip().lower()
    doc = _tokens(doctor_nom)
    if did:
        for r in rooms:
            if r["doctor"].strip().lower() == did:
                return r
    for field in ("doctor", "name"):
        for r in rooms:
            words = _tokens(r[field])
            if words and doc and (words <= doc or doc <= words):
                return r
    return None


def _job(job_id):
    return next((j for j in guide["jobs"] if j["id"] == job_id), None)


def _set_phase(phase):
    guide["phase"] = phase
    guide["since"] = time.time()


def _current():
    return _job(guide["current"]) if guide["current"] else None


def job_view(j):
    queued = [x for x in guide["jobs"] if x["status"] == "queued"]
    ahead = next((i for i, x in enumerate(queued) if x["id"] == j["id"]), None)
    robot_ok = state["mqtt_connected"] and state["online"] and arduino_ok()
    return {
        "id": j["id"], "status": j["status"], "message": j["message"],
        "room": j["room_name"], "doctor_nom": j["doctor_nom"], "patient": j["patient"],
        "created_at": j["created_at"],
        # number of patients served before this one (the trip in progress counts as one)
        "ahead": None if ahead is None else ahead + (1 if guide["phase"] in ("guiding", "at_room") else 0),
        "robot_phase": guide["phase"],
        "robot_at_reception": guide["phase"] == "reception",
        "robot_online": robot_ok,
    }


def guide_on_status(payload):
    """Called (with the lock held) for every live status message of the robot."""
    phase, cur = guide["phase"], _current()
    if payload == "ARRIVED":
        if phase == "guiding":
            _set_phase("at_room")
            if cur:
                cur["status"], cur["message"] = "arrived", f"Arrivé devant « {cur['room_name']} »."
        elif phase == "returning":
            _set_phase("reception")
            guide["current"], guide["room"] = None, None
        elif phase == "manual" and state["target"] == "point de départ":
            _set_phase("reception")          # operator brought it back: guidance resumes
    elif payload in FAIL_TEXT and phase in ("guiding", "returning"):
        _fail(payload)


def _fail(reason):
    cur = _current()
    if cur and cur["status"] == "guiding":
        cur["status"] = "failed"
        cur["message"] = f"Guidage interrompu : {FAIL_TEXT.get(reason, reason)}. Adressez-vous à l'accueil."
    guide["current"], guide["room"] = None, None
    _set_phase("blocked")
    state["message"] = (f"Guidage interrompu ({FAIL_TEXT.get(reason, reason)}). Ramène le robot à l'accueil "
                        "puis clique « Robot à l'accueil ».")


def guide_loop():
    """Starts queued guidance trips, sends the robot back after arrival, detects stuck trips."""
    while True:
        time.sleep(0.5)
        with lock:
            now = time.time()
            guide["jobs"] = [j for j in guide["jobs"]
                             if j["status"] in ("queued", "guiding", "arrived") or now - j["updated"] < JOB_KEEP_S]
            phase = guide["phase"]

            if phase in ("guiding", "returning") and now - guide["since"] > TRIP_TIMEOUT_S:
                _fail("TIMEOUT")
                continue

            if phase == "at_room" and now - guide["since"] >= ARRIVAL_WAIT_S:
                cur = _current()
                if cur:
                    cur["status"], cur["updated"] = "done", now
                steps = return_path(guide["room"]["steps"]) if guide["room"] else None
                if not steps or len(steps) > MAX_STEPS or send_path_and_go(steps):
                    _set_phase("blocked")
                    state["message"] = "Impossible de renvoyer le robot à l'accueil : ramène-le à la main."
                else:
                    _set_phase("returning")
                    state["target"] = "point de départ"
                    state["message"] = "Patient déposé, le robot revient à l'accueil."
                continue

            if phase != "reception":
                continue
            nxt = next((j for j in guide["jobs"] if j["status"] == "queued"), None)
            if nxt is None:
                continue
            room = get_room(nxt["room_id"])
            if room is None or not room["steps"]:
                nxt.update(status="failed", updated=now, message="Le trajet vers ce cabinet n'existe plus.")
                continue
            if not (state["online"] and arduino_ok()):
                nxt["message"] = "Le robot est momentanément indisponible, il viendra dès qu'il sera reconnecté."
                continue
            err = send_path_and_go(room["steps"])
            if err:
                nxt["message"] = err
                continue
            guide["current"], guide["room"] = nxt["id"], room
            nxt.update(status="guiding", updated=now, message=f"Suivez le robot jusqu'à « {room['name']} ».")
            _set_phase("guiding")
            state["target"] = room["name"]
            state["message"] = f"Guidage de {nxt['patient']} vers « {room['name']} »."


def _check_key():
    if ROBOT_API_KEY and request.headers.get("X-Robot-Key") != ROBOT_API_KEY:
        return error("Clé robot invalide.", 401)
    return None


# ===================== WEB =====================
app = Flask(__name__)


def error(msg, code=400):
    return jsonify({"error": msg}), code


@app.before_request
def _require_key():
    """With ROBOT_API_KEY set, the robot is managed only through the hospital app: the admin space
    (Spring, role ADMIN) for paths / tests, the AI service for patient guidance. Both send X-Robot-Key."""
    if ROBOT_API_KEY and request.path.startswith("/api/"):
        return _check_key()
    return None


@app.get("/")
def index():
    if ROBOT_API_KEY:
        return Response(LOCKED_PAGE, mimetype="text/html")
    return Response(PAGE, mimetype="text/html")


LOCKED_PAGE = """<!doctype html><html lang="fr"><meta charset="utf-8"><title>Robot hôpital</title>
<body style="font-family:system-ui;max-width:560px;margin:60px auto;color:#1d2330">
<h1>Robot hôpital</h1><p>La gestion du robot (trajets, tests Aller / Retour, renommer, supprimer) se fait
dans l'espace <strong>administrateur</strong> de l'application de l'hôpital, menu « Robot guide ».</p></body></html>"""


@app.get("/api/state")
def api_state():
    with lock:
        if state["rec_stop_at"] and time.time() - state["rec_stop_at"] > PATH_TIMEOUT_S:
            state["rec_stop_at"] = None
            state["message"] = ("Aucun trajet reçu de l'Arduino. Vérifie le fil Arduino D8 → diviseur → "
                                "GPIO13 de l'ESP32-CAM.")
        s = {k: v for k, v in state.items() if k != "last_arduino"}
        s["live_steps"] = list(state["live_steps"])
        s["arduino_ok"] = state["online"] and arduino_ok()
        s["broker"] = MQTT_HOST
        s["guide_phase"] = guide["phase"]
        s["guide_jobs"] = [job_view(j) for j in guide["jobs"]]
    s["rooms"] = list_rooms()
    return jsonify(s)


def _manual():
    """The operator takes the robot over: a guidance trip in progress is dropped."""
    with lock:
        if guide["phase"] in ("guiding", "at_room", "returning"):
            cur = _current()
            if cur and cur["status"] == "guiding":
                cur.update(status="failed", updated=time.time(),
                           message="Guidage annulé par l'accueil. Adressez-vous à l'accueil.")
            guide["current"], guide["room"] = None, None
        _set_phase("manual")


# ----- guidance API (called by the hospital AI service)
@app.post("/api/guide")
def api_guide():
    bad = _check_key()
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    patient_key = str(body.get("patient_key") or "").strip()
    if not patient_key:
        return error("patient_key manquant.")
    with lock:
        for j in guide["jobs"]:   # same patient asks again: give back the request in progress
            if j["patient_key"] == patient_key and j["status"] in ("queued", "guiding", "arrived"):
                return jsonify(job_view(j))
    room = find_room(body.get("doctor_id"), body.get("doctor_nom"))
    if room is None:
        return jsonify({"error": f"Aucun trajet enregistré vers le cabinet de Dr {body.get('doctor_nom') or '?'}.",
                        "code": "NO_ROOM"}), 404
    if len(room["steps"]) > MAX_STEPS:
        return error("Trajet trop long pour le robot.")
    now = time.time()
    j = {"id": uuid.uuid4().hex[:12], "patient_key": patient_key,
         "patient": str(body.get("patient") or "Patient")[:80],
         "doctor_id": str(body.get("doctor_id") or ""), "doctor_nom": str(body.get("doctor_nom") or "")[:80],
         "room_id": room["id"], "room_name": room["name"], "status": "queued",
         "message": "Demande reçue.", "created_at": datetime.now().isoformat(timespec="seconds"),
         "updated": now}
    with lock:
        guide["jobs"].append(j)
        state["message"] = f"Nouvelle demande de guidage : {j['patient']} → « {room['name']} »."
        return jsonify(job_view(j)), 201


@app.get("/api/guide/<job_id>")
def api_guide_get(job_id):
    bad = _check_key()
    if bad:
        return bad
    with lock:
        j = _job(job_id)
        return jsonify(job_view(j)) if j else error("Demande introuvable.", 404)


@app.delete("/api/guide/<job_id>")
def api_guide_cancel(job_id):
    bad = _check_key()
    if bad:
        return bad
    with lock:
        j = _job(job_id)
        if j is None:
            return error("Demande introuvable.", 404)
        if j["status"] != "queued":
            return error("Le robot est déjà en route, la demande ne peut plus être annulée.", 409)
        j.update(status="cancelled", updated=time.time(), message="Demande annulée.")
        return jsonify(job_view(j))


@app.post("/api/guide/reset")
def api_guide_reset():
    """Operator: the robot is back at the reception, guidance can resume."""
    with lock:
        guide["current"], guide["room"] = None, None
        _set_phase("reception")
        state["message"] = "Robot à l'accueil : les guidages reprennent."
    return jsonify({"ok": True})


@app.post("/api/rooms/<int:room_id>/doctor")
def api_room_doctor(room_id):
    doctor = str((request.get_json(silent=True) or {}).get("doctor", "")).strip()
    with db() as con:
        con.execute("UPDATE rooms SET doctor = ? WHERE id = ?", (doctor or None, room_id))
    return jsonify({"ok": True})


@app.post("/api/record/start")
def api_record_start():
    room = (request.get_json(silent=True) or {}).get("room", "").strip()
    if not room:
        return error("Donne un nom de salle.")
    _manual()
    err = send_commands(["REC_START"])
    if err:
        return error(err, 503)
    with lock:
        state["pending_room"] = room
        state["live_steps"] = []
        state["rec_stop_at"] = None
        state["message"] = f"Enregistrement du trajet pour « {room} » : conduis le robot avec la télécommande."
    return jsonify({"ok": True})


@app.post("/api/record/stop")
def api_record_stop():
    err = send_commands(["REC_STOP"])
    if err:
        return error(err, 503)
    with lock:
        state["rec_stop_at"] = time.time()
        state["message"] = "Enregistrement terminé, réception du trajet…"
    return jsonify({"ok": True})


@app.post("/api/rooms/<int:room_id>/go")
def api_go(room_id):
    room = get_room(room_id)
    if room is None:
        return error("Salle introuvable.", 404)
    if not room["steps"]:
        return error("Ce trajet est vide.")
    if len(room["steps"]) > MAX_STEPS:
        return error(f"Trajet trop long ({len(room['steps'])} étapes, max {MAX_STEPS}).")
    _manual()
    err = send_path_and_go(room["steps"])
    if err:
        return error(err, 503)
    with lock:
        state["target"] = room["name"]
        state["message"] = f"En route vers « {room['name']} »."
    return jsonify({"ok": True})


@app.post("/api/rooms/<int:room_id>/return")
def api_return(room_id):
    room = get_room(room_id)
    if room is None:
        return error("Salle introuvable.", 404)
    steps = return_path(room["steps"])
    if len(steps) > MAX_STEPS:
        return error(f"Trajet retour trop long ({len(steps)} étapes, max {MAX_STEPS}).")
    _manual()
    err = send_path_and_go(steps)
    if err:
        return error(err, 503)
    with lock:
        state["target"] = "point de départ"
        state["message"] = f"Retour depuis « {room['name']} »."
    return jsonify({"ok": True})


@app.post("/api/rooms/<int:room_id>/rename")
def api_rename(room_id):
    name = (request.get_json(silent=True) or {}).get("name", "").strip()
    if not name:
        return error("Nom vide.")
    try:
        with db() as con:
            con.execute("UPDATE rooms SET name = ? WHERE id = ?", (name, room_id))
    except sqlite3.IntegrityError:
        return error("Une salle porte déjà ce nom.")
    return jsonify({"ok": True})


@app.delete("/api/rooms/<int:room_id>")
def api_delete(room_id):
    with db() as con:
        con.execute("DELETE FROM rooms WHERE id = ?", (room_id,))
    return jsonify({"ok": True})


@app.post("/api/stop")
def api_stop():
    err = send_commands(["STOP"])
    if err:
        return error(err, 503)
    return jsonify({"ok": True})


@app.post("/api/ping")
def api_ping():
    err = send_commands(["PING"])
    if err:
        return error(err, 503)
    with lock:
        state["message"] = "Test de liaison envoyé : le voyant Arduino doit passer au vert dans 2 secondes."
    return jsonify({"ok": True})


PAGE = r"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Robot hôpital</title>
<style>
  :root { --bg:#f5f6f8; --card:#fff; --text:#1d2330; --muted:#6b7280; --line:#e3e6eb;
          --accent:#2563eb; --ok:#15803d; --warn:#b45309; --danger:#dc2626; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
         background:var(--bg); color:var(--text); }
  header { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;
           padding:16px 24px; background:var(--card); border-bottom:1px solid var(--line); }
  h1 { font-size:20px; margin:0 0 6px; }
  main { max-width:960px; margin:0 auto; padding:24px; display:grid; gap:20px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:20px; }
  .card h2 { font-size:16px; margin:0 0 14px; }
  .row { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
  input { flex:1; min-width:200px; padding:10px 12px; font-size:15px;
          border:1px solid var(--line); border-radius:8px; }
  button { padding:10px 16px; font-size:14px; font-weight:600; border:0; border-radius:8px;
           cursor:pointer; background:var(--accent); color:#fff; }
  button.secondary { background:#eef1f6; color:var(--text); }
  button.danger { background:var(--danger); }
  button.small { padding:6px 10px; font-size:13px; }
  #stop { font-size:16px; padding:12px 22px; }
  .badges { display:flex; gap:6px; flex-wrap:wrap; }
  .badge { display:inline-block; padding:4px 10px; border-radius:999px; font-size:13px; font-weight:600; }
  .on { background:#dcfce7; color:var(--ok); } .off { background:#fee2e2; color:var(--danger); }
  .status { font-size:15px; margin-top:4px; }
  .msg { margin-top:8px; color:var(--muted); min-height:1.2em; }
  .help { margin-top:10px; padding:10px 12px; border-radius:8px; background:#fff7ed; color:var(--warn);
          font-size:14px; display:none; }
  table { width:100%; border-collapse:collapse; }
  th, td { text-align:left; padding:10px 8px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { font-size:13px; color:var(--muted); font-weight:600; }
  td.actions { white-space:nowrap; text-align:right; }
  td.actions button { margin-left:4px; }
  ol { margin:8px 0 0; padding-left:22px; color:var(--muted); font-size:14px; }
  .empty { color:var(--muted); }
</style>
</head>
<body>
<header>
  <div>
    <h1>Robot hôpital</h1>
    <div class="badges">
      <span id="b-broker" class="badge off">Broker</span>
      <span id="b-esp" class="badge off">ESP32-CAM</span>
      <span id="b-arduino" class="badge off">Arduino</span>
    </div>
  </div>
  <button id="stop" class="danger" onclick="stopRobot()">STOP</button>
</header>
<main>
  <section class="card">
    <h2>État du robot</h2>
    <div class="status" id="status">—</div>
    <div class="msg" id="message"></div>
    <div class="help" id="help"></div>
    <div class="row" style="margin-top:12px">
      <button class="secondary small" onclick="ping()">Tester la liaison</button>
    </div>
  </section>

  <section class="card">
    <h2>Guidage des patients</h2>
    <div class="status" id="g-phase">—</div>
    <div class="row" style="margin-top:12px">
      <button class="secondary small" onclick="resetGuide()">Robot à l'accueil (reprendre les guidages)</button>
    </div>
    <table style="margin-top:10px">
      <thead><tr><th>Patient</th><th>Cabinet</th><th>État</th></tr></thead>
      <tbody id="g-jobs"></tbody>
    </table>
  </section>

  <section class="card">
    <h2>Nouveau trajet</h2>
    <div class="row">
      <input id="room" placeholder="Nom de la salle (ex. Salle docteur Martin)">
      <button onclick="startRec()">Commencer l'enregistrement</button>
      <button class="secondary" onclick="stopRec()">Enregistrer le trajet</button>
    </div>
    <ol id="live"></ol>
  </section>

  <section class="card">
    <h2>Salles enregistrées</h2>
    <table>
      <thead><tr><th>Salle</th><th>Médecin</th><th>Étapes</th><th></th></tr></thead>
      <tbody id="rooms"></tbody>
    </table>
  </section>
</main>
<script>
const opened = new Set();

const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function fmtStep([t, v]) {
  if (t === 1) return `Avancer ${(v / 10).toFixed(1)} cm`;
  if (t === 2) return `Reculer ${(v / 10).toFixed(1)} cm`;
  return `Tourner ${v >= 0 ? 'à gauche' : 'à droite'} ${(Math.abs(v) / 10).toFixed(1)}°`;
}

function fmtStatus(s) {
  if (!s) return '—';
  if (s === 'RECORDING') return 'Enregistrement en cours';
  if (s === 'IDLE') return 'Prêt';
  if (s === 'ARRIVED') return 'Arrivé à destination';
  if (s === 'STOPPED') return 'Arrêté';
  if (s === 'LOADED') return 'Trajet reçu';
  if (s === 'NO_PATH') return 'Aucun trajet';
  if (s === 'NOT_RECORDING') return 'Pas en enregistrement';
  if (s.startsWith('REPLAY')) return 'En route — étape ' + s.slice(7);
  return s;
}

function badge(id, ok, label) {
  const b = document.getElementById(id);
  b.textContent = label + (ok ? ' ✓' : ' ✗');
  b.className = 'badge ' + (ok ? 'on' : 'off');
}

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' },
                               body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) alert(j.error || 'Erreur');
  refresh();
  return j;
}

function startRec() { api('POST', '/api/record/start', { room: document.getElementById('room').value }); }
function stopRec()  { api('POST', '/api/record/stop'); }
function stopRobot(){ api('POST', '/api/stop'); }
function ping()     { api('POST', '/api/ping'); }
function go(id)     { api('POST', `/api/rooms/${id}/go`); }
function back(id)   { api('POST', `/api/rooms/${id}/return`); }
function del(id, name) { if (confirm(`Supprimer le trajet « ${name} » ?`)) api('DELETE', `/api/rooms/${id}`); }
function rename(id, name) {
  const n = prompt('Nouveau nom de la salle :', name);
  if (n && n.trim()) api('POST', `/api/rooms/${id}/rename`, { name: n.trim() });
}
function toggle(id) { opened.has(id) ? opened.delete(id) : opened.add(id); refresh(); }
function resetGuide() { api('POST', '/api/guide/reset'); }
function linkDoctor(id, current) {
  const d = prompt("Médecin de cette salle (nom tel qu'il apparaît dans l'application, ou son identifiant) :", current);
  if (d !== null) api('POST', `/api/rooms/${id}/doctor`, { doctor: d.trim() });
}
const PHASE = {
  reception: "À l'accueil, prêt à guider",
  guiding: 'Guide un patient',
  at_room: 'Arrivé au cabinet, attend avant de revenir',
  returning: "Revient à l'accueil",
  blocked: "Bloqué : ramène-le à l'accueil puis clique sur le bouton",
  manual: "Commandé à la main (guidages en pause)",
};
const JOB = { queued: 'En attente', guiding: 'En route', arrived: 'Arrivé', done: 'Terminé',
              failed: 'Échec', cancelled: 'Annulé' };

async function refresh() {
  let s;
  try { s = await (await fetch('/api/state')).json(); } catch { return; }

  badge('b-broker', s.mqtt_connected, 'Broker');
  badge('b-esp', s.online, 'ESP32-CAM');
  badge('b-arduino', s.arduino_ok, 'Arduino');

  const help = document.getElementById('help');
  let h = '';
  if (!s.mqtt_connected)
    h = `Le serveur n'arrive pas à joindre le broker MQTT (${esc(s.broker)}). Vérifie que le Raspberry est allumé, que Mosquitto tourne et que l'adresse IP est la bonne.`;
  else if (!s.online)
    h = "L'ESP32-CAM n'est pas connecté : vérifie son alimentation (5V + GND), le nom et le mot de passe Wi-Fi, et l'adresse MQTT_HOST dans son code.";
  else if (!s.arduino_ok)
    h = "L'ESP32-CAM est en ligne mais l'Arduino ne répond pas. Si ça arrive après avoir roulé : " +
        "chute de tension des moteurs (piles faibles ? ESP32-CAM alimentée par le 5 V de l'Arduino ?). " +
        "Sinon vérifie : le code Arduino avec MQTT est bien téléversé, " +
        "GPIO14 → D7, D8 → diviseur → GPIO13, et le GND commun. Dans le moniteur série de l'Arduino, " +
        "« WEB cmd: PING » doit apparaître après « Tester la liaison ».";
  help.textContent = h;
  help.style.display = h ? 'block' : 'none';

  document.getElementById('status').textContent = fmtStatus(s.status);
  document.getElementById('message').textContent = s.message;

  document.getElementById('live').innerHTML = s.status === 'RECORDING' || s.pending_room
    ? s.live_steps.map(st => `<li>${fmtStep(st)}</li>`).join('') : '';

  document.getElementById('g-phase').textContent = PHASE[s.guide_phase] || s.guide_phase;
  document.getElementById('g-jobs').innerHTML = s.guide_jobs.slice().reverse().map(j => `
    <tr><td>${esc(j.patient)}</td><td>${esc(j.room)}</td>
        <td>${esc(JOB[j.status] || j.status)}${j.status === 'queued' && j.ahead ? ` (${j.ahead} avant)` : ''}</td></tr>`
  ).join('') || '<tr><td colspan="3" class="empty">Aucune demande.</td></tr>';

  const rows = s.rooms.map(r => `
    <tr>
      <td><strong>${esc(r.name)}</strong>
          ${opened.has(r.id) ? `<ol>${r.steps.map(st => `<li>${fmtStep(st)}</li>`).join('')}</ol>` : ''}</td>
      <td>${r.doctor ? esc(r.doctor) : '<span class="empty">d’après le nom</span>'}
          <button class="small secondary" onclick="linkDoctor(${r.id}, ${esc(JSON.stringify(r.doctor))})">Lier</button></td>
      <td>${r.steps.length}</td>
      <td class="actions">
        <button class="small" onclick="go(${r.id})">Aller</button>
        <button class="small secondary" onclick="back(${r.id})">Retour</button>
        <button class="small secondary" onclick="toggle(${r.id})">${opened.has(r.id) ? 'Masquer' : 'Voir'}</button>
        <button class="small secondary" onclick="rename(${r.id}, ${esc(JSON.stringify(r.name))})">Renommer</button>
        <button class="small secondary" onclick="del(${r.id}, ${esc(JSON.stringify(r.name))})">Supprimer</button>
      </td>
    </tr>`).join('');
  document.getElementById('rooms').innerHTML = rows || '<tr><td colspan="4" class="empty">Aucun trajet enregistré.</td></tr>';
}

refresh();
setInterval(refresh, 1000);
</script>
</body>
</html>
"""

if __name__ == "__main__":
    init_db()
    client = make_client()
    threading.Thread(target=ping_loop, daemon=True).start()
    threading.Thread(target=guide_loop, daemon=True).start()
    app.run(host="0.0.0.0", port=WEB_PORT, debug=False)
