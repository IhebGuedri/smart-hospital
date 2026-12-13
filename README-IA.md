# Parcours patient IA : scan CIN → assistant → rendez-vous

```
 Application mobile (Expo)          Service IA (FastAPI, :8000)             Spring Boot (:8080)
 ─────────────────────────          ───────────────────────────             ───────────────────
 1. Photo du recto de la CIN ──►  POST /ocr/cin  (extract.py : YOLO + PaddleOCR)
 2. Le patient vérifie les champs ─────────────────────────────────────►  POST /auth/patient/cin
                                                                          (connexion, ou création du dossier) → JWT
 3. Chat ──────────────────────►  POST /chat  (agent LangGraph)
                                    evaluer / questionner  → modèle mediassist-8b
                                    trouver_medecins   ─────────────────►  GET  /patient/doctors?speciality=
                                    verifier_emploi    ─────────────────►  GET  /patient/doctors/{id}/disponibilites
                                    proposer → choisir → reserver ──────►  POST /patient/rendez-vous
 4. Mes rendez-vous ───────────────────────────────────────────────────►  GET/DELETE /patient/rendez-vous
```

Le rendez-vous apparaît dans l'agenda du médecin (front web) avec le statut `EN_ATTENTE`,
ou `URGENCE_IA` si le modèle juge le cas urgent. Le motif contient le diagnostic probable et le résumé.

## Lancer

1. **PostgreSQL + Spring Boot** (IntelliJ, ou `mvnw spring-boot:run` dans `Backend/hospital_backend`).
   Au démarrage, 10 médecins (une spécialité chacun) sont ajoutés pour que l'agent trouve toujours quelqu'un.

2. **Service IA** (utilise le venv du TP qui contient déjà Paddle / YOLO) :
   ```powershell
   cd C:\classe\Project\GL\AiService
   & "C:\classe\Tp\computer vision\tp1\.venv\Scripts\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8000
   ```
   Réglages dans `AiService/.env` (clé et modèle `mediassist-8b`, URL Spring, dossier de `extract.py`).
   Vérification : http://localhost:8000/health (`"ocr": {"loaded": true}`).

3. **Application mobile** :
   ```powershell
   cd C:\classe\Project\GL\Mobile
   npx expo start
   ```
   Scannez le QR code avec Expo Go (téléphone sur le même Wi-Fi que le PC). L'app déduit l'adresse du PC
   depuis Expo et appelle `http://<ip-du-pc>:8080` et `:8000` — autorisez Java et Python dans le pare-feu Windows.
   `npx expo start --web` pour tester dans le navigateur.

4. **Front web** (`Fontend`, `npm run dev`) : le patient peut aussi scanner sa CIN à l'inscription
   (`/register`) et utiliser l'assistant sur `/assistant`. Vite redirige `/ai/*` vers le service IA.

## Points à connaître
- Spécialités ajoutées à la **fin** de l'enum `Speciality` (stockée en ordinal). Ne pas réordonner.
- Grille de consultation utilisée pour les créneaux libres : lun–ven, 08:30–12:00 et 14:00–17:00, 30 min
  (`DisponibiliteService`), moins les créneaux de l'emploi, indisponibilités et RDV existants.
- L'état des conversations est en mémoire (`MemorySaver`) : il est perdu au redémarrage du service IA.
- La connexion patient se fait par CIN seule (comme le login patient existant) : à durcir (SMS/OTP) avant production.

## Rapport médecin, chat SSE et appel vocal

- **`POST /chat/stream`** (SSE) : mêmes entrée et auth que `/chat`. Événements `step {node,label}`, `token {t}`, `done {vue}`, `error {status,detail}`, plus des pings. `POST /chat` reste disponible.
- **`WS /voice/ws`** : appel vocal en pipeline (derja / fr / en). Premier message `{"type":"start","token","session_id"}`, puis PCM16 16 kHz en entrée et PCM16 24 kHz en sortie. Le serveur détecte chaque phrase (VAD), Gemini la transcrit et la traduit en français, l'agent LangGraph répond, la réponse est traduite dans la langue du patient puis lue par Gemini TTS. L'agent décide toujours ; le patient peut couper la parole. Protocole dans `app/voice.py`.
- **Sous-agent rapport** (`app/rapport.py`) : il se lance en tâche de fond après chaque réservation. Il extrait les symptômes en français, demande les maladies probables à mediassist-8b (`app/diagnostic.py`, `DIAGNOSTIC_MODEL`) avec un repli sur la maladie estimée au triage (`source=llm_provisoire`), rédige le compte-rendu, puis envoie `POST /internal/rapports` à Spring (`X-Internal-Key`).
- **Historique** : les maladies confirmées par les médecins (`GET /patient/historique`) sont ajoutées au profil utilisé par l'agent et par le rapport.
- Variables à ajouter dans `.env` : `GEMINI_API_KEY`, `GEMINI_TEXT_MODEL`, `GEMINI_STT_MODEL`, `GEMINI_TTS_MODEL`, `GEMINI_VOICE`, `DIAGNOSTIC_MODEL`, `INTERNAL_KEY` (voir `.env.example`). Installer aussi `pip install "google-genai>=3.7,<4"` dans le venv.
