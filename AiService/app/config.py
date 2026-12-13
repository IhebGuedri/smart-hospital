import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

LLM_API_URL = os.getenv("LLM_API_URL", "https://ai.achrafyoussef.tech/api/chat/completions")
LLM_API_KEY = os.getenv("LLM_API_KEY", "")
# Agent de conversation (questions, triage) : Gemini ; mediassist reste le modèle de DIAGNOSTIC
LLM_MODEL = os.getenv("LLM_MODEL", "gemini-3.5-flash-lite")
# Désactive la réflexion du modèle (reasoning_effort=none) ; vide = laisser le serveur décider.
LLM_REASONING_EFFORT = os.getenv("LLM_REASONING_EFFORT", "none")
SPRING_URL = os.getenv("SPRING_URL", "http://localhost:8080").rstrip("/")
OCR_DIR = os.getenv("OCR_DIR", r"C:\classe\Tp\computer vision\tp1\cin-recto-v2")
OCR_PRELOAD = os.getenv("OCR_PRELOAD", "true").lower() == "true"

# --- Gemini (voix Live + sous-agent rapport)
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_TEXT_MODEL = os.getenv("GEMINI_TEXT_MODEL", "gemini-3.5-flash-lite")
# Appel vocal (pipeline) : transcription+traduction -> agent -> traduction -> synthèse vocale
GEMINI_STT_MODEL = os.getenv("GEMINI_STT_MODEL", "") or GEMINI_TEXT_MODEL
GEMINI_TTS_MODEL = os.getenv("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts")
# Modèles Live essayés dans l'ordre (séparés par des virgules) : on passe au suivant s'il plante (1011) ou est introuvable
GEMINI_LIVE_MODELS = [m.strip() for m in os.getenv(
    "GEMINI_LIVE_MODEL", "gemini-4-live,gemini-3.8-live,gemini-3.1-flash-live-preview,gemini-2.5-flash-native-audio-latest"
).split(",") if m.strip()]
GEMINI_LIVE_MODEL = GEMINI_LIVE_MODELS[0]
GEMINI_VOICE = os.getenv("GEMINI_VOICE", "")            # vide = voix par défaut du modèle
GEMINI_API_VERSION = os.getenv("GEMINI_API_VERSION", "").strip()   # vide = défaut du SDK (v1beta) ; ex. v1alpha
GEMINI_VERTEX = os.getenv("GEMINI_VERTEX", "false").lower() == "true"  # clé Vertex AI (mode express, « AQ. »)

# --- Modèle de diagnostic (FR uniquement) : mediassist-8b sur le même endpoint que LLM_API_URL.
# Indisponible -> repli sur la maladie estimée au triage, marquée « provisoire »
DIAGNOSTIC_MODEL = os.getenv("DIAGNOSTIC_MODEL", "mediassist-8b-q4-k-m")
DIAGNOSTIC_TIMEOUT = float(os.getenv("DIAGNOSTIC_TIMEOUT", "20"))

# --- Robot guide (serveur Flask du dossier Robot/raspberry). Vide = guidage désactivé
ROBOT_URL = os.getenv("ROBOT_URL", "http://localhost:5000").rstrip("/")
ROBOT_API_KEY = os.getenv("ROBOT_API_KEY", "")             # = ROBOT_API_KEY du serveur robot (optionnel)
ROBOT_WINDOW_BEFORE_MIN = int(os.getenv("ROBOT_WINDOW_BEFORE_MIN", "60"))   # guidage possible X min avant le RDV
ROBOT_WINDOW_AFTER_MIN = int(os.getenv("ROBOT_WINDOW_AFTER_MIN", "30"))     # ... et jusqu'à X min après son début

# --- Secret partagé avec Spring pour POST /internal/rapports
INTERNAL_KEY = os.getenv("INTERNAL_KEY", "")
