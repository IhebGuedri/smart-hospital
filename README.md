# Hôpital Intelligent

Plateforme hospitalière assistée par IA, avec un robot qui guide les patients jusqu'au cabinet.

1. **Accueil** : le patient scanne sa carte d'identité (CIN) depuis l'application mobile ou web.
2. **Triage** : il décrit ses symptômes à un assistant, par écrit ou par appel vocal (derja, français, anglais).
   L'assistant l'oriente vers la bonne spécialité et lui réserve un rendez-vous.
3. **Pré-consultation** : un rapport (Gemini + modèle de diagnostic MediAssist) est préparé pour le médecin.
4. **Guidage** : à l'heure du rendez-vous, le robot d'accueil accompagne le patient jusqu'au cabinet.
5. **Consultation** : le médecin valide ou corrige le diagnostic, rédige l'ordonnance et met à jour le dossier médical.

## Architecture

```
 Application Android ─┐
                      ├──► Backend Spring Boot (:8080) ──► PostgreSQL
 Application web ─────┤        comptes, agenda, rendez-vous, rapports, dossier médical
   (React, :3000)     │              ▲
                      │              │ X-Internal-Key
                      └──► Service IA FastAPI (:8000)
                             triage LangGraph, rapport, voix, OCR de la CIN
                                     │ HTTP (X-Robot-Key)
                                     ▼
                           Serveur robot Flask (:5000, Raspberry Pi)
                                     │ MQTT (Mosquitto :1883)
                                     ▼
                           ESP32-CAM / ESP8266 (Wi-Fi) ──série──► Arduino UNO (moteurs)
```

## Contenu du dépôt

| Dossier | Rôle | Technologies |
|---|---|---|
| `Backend/hospital_backend` | API REST : comptes, agenda, rendez-vous, rapports, dossier médical, relais vers le robot (admin) | Spring Boot 4, PostgreSQL, JWT |
| `AiService` | Agent de triage, rapport médecin, appel vocal, OCR de la CIN, demandes de guidage | FastAPI, LangGraph, Gemini, YOLO + PaddleOCR |
| `Fontend` | Application web : patient, médecin, administrateur (dont la gestion du robot) | React, Vite, Tailwind |
| `Mobile` | Application Android du patient : scan CIN, assistant, rendez-vous, dossier | Java / Android SDK (une version Expo est aussi présente) |
| `Robot` | Robot guide : serveur du Raspberry Pi, ponts Wi-Fi, code Arduino | Python (Flask, MQTT), Arduino C++ |
| `presentation` | Support de présentation du robot guide | HTML |
| `docker-compose.yml` | Lance la base, le backend, le service IA et le front web en conteneurs | Docker |

## Documentation

| Fichier | Sujet |
|---|---|
| [README-DOCKER.md](README-DOCKER.md) | Lancer le projet avec Docker : services, ports, base de données, APK Android |
| [README-IA.md](README-IA.md) | Parcours patient IA, rapport médecin, chat SSE, appel vocal |
| [Robot/README.md](Robot/README.md) | Câblage, installation du Raspberry Pi, enregistrement des trajets, API et topics MQTT |
| [Mobile/VOICE.md](Mobile/VOICE.md) | Appel vocal dans l'application mobile |

## Prérequis

- Docker Desktop (lancement rapide), ou Java 17+, Python 3.12, Node.js 22+ et PostgreSQL (lancement manuel)
- Une clé API Gemini et l'accès au modèle MediAssist (voir `AiService/.env.example`)
- Pour le robot : un Raspberry Pi, une ESP32-CAM ou une ESP8266, un Arduino UNO et l'Arduino IDE

## Démarrage rapide (Docker)

```powershell
Copy-Item .env.example .env                       # mots de passe et clés de la plateforme
Copy-Item AiService/.env.example AiService/.env   # clés LLM / Gemini
docker compose up -d --build
```

| Service | Adresse |
|---|---|
| Application web | http://localhost:3000 |
| API (backend) | http://localhost:8080 |
| Swagger UI (administrateur) | http://localhost:8080/swagger-ui.html |
| Service IA (santé) | http://localhost:8000/health |
| Serveur robot | http://<ip-du-raspberry>:5000 |

Le robot n'est pas lancé par Docker : sans lui, la plateforme fonctionne et le guidage est simplement indisponible.

## Lancement sans Docker (développement)

1. **Base et backend** : PostgreSQL local avec une base `hospital_db`, puis le backend depuis IntelliJ
   ou `mvnw spring-boot:run` dans `Backend/hospital_backend`.
2. **Service IA** : dans `AiService`, `python -m uvicorn app.main:app --host 0.0.0.0 --port 8000`.
3. **Application web** : dans `Fontend`, `npm install` puis `npm run dev` (Vite relaie `/api` et `/ai`).
4. **Android** : ouvrir `Mobile` dans Android Studio et indiquer l'adresse IP du PC dans l'application.
5. **Robot** : voir [Robot/README.md](Robot/README.md). En résumé :
   - Raspberry Pi : installer Mosquitto, puis lancer `python3 app.py` dans `Robot/raspberry`.
   - Remplir `Robot/.env`, puis lancer `python tools/env_to_secrets.py` pour générer `secrets.h`.
   - Téléverser le pont Wi-Fi (`esp32cam_bridge` ou `esp8266_bridge`) et `arduino_robot`.
   - Côté plateforme, `ROBOT_URL=http://<ip-du-raspberry>:5000` dans `.env` (Docker) ou `AiService/.env`.

## Configuration et secrets

Aucun secret n'est versionné. Chaque partie lit les siens dans un fichier ignoré par git, à créer à partir du modèle :

| Fichier (non versionné) | Modèle versionné | Contenu |
|---|---|---|
| `.env` | `.env.example` | Docker : mots de passe PostgreSQL, `JWT_SECRET`, `INTERNAL_KEY`, `SEED_PASSWORD`, `ROBOT_URL`, `ROBOT_API_KEY` |
| `AiService/.env` | `AiService/.env.example` | Clés LLM (MediAssist) et Gemini, `INTERNAL_KEY`, `ROBOT_URL`, `ROBOT_API_KEY` |
| `Backend/hospital_backend/src/main/resources/application-secrets.properties` | `application-secrets.properties.example` | Secrets du backend lancé depuis l'IDE |
| `Robot/.env` | `Robot/.env.example` | Wi-Fi des ESP, adresse IP du Raspberry Pi (`MQTT_HOST`), `ROBOT_API_KEY` |
| `Robot/*/secrets.h` | — | Généré à partir de `Robot/.env` par `Robot/tools/env_to_secrets.py` |

- `INTERNAL_KEY` doit être identique côté backend et service IA.
- `ROBOT_API_KEY` doit être identique côté backend, service IA et serveur robot. Vide = pas de clé (réseau fermé uniquement).
- Les comptes de démonstration (administrateur et médecins) sont créés sur une base vide avec `SEED_PASSWORD`.
  Sans cette variable, un mot de passe aléatoire est écrit dans les journaux du backend.
- Swagger UI est réservé à l'administrateur ; `SWAGGER_ENABLED=false` le désactive.

## Sécurité (limites connues)

Projet académique, non prêt pour la production :

- La connexion patient se fait par CIN seule ; il faudrait ajouter une vérification (SMS / OTP).
- Le broker MQTT et la page locale du robot n'ont pas de mot de passe : à utiliser uniquement sur un réseau fermé.
- L'état des conversations de l'assistant est en mémoire et se perd au redémarrage du service IA.

## Équipe

Iheb Guedri · Aya Ouesleti · Oumayma Messaoudi
