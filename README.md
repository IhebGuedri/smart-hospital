# Hôpital Intelligent

Plateforme hospitalière assistée par IA : le patient scanne sa CIN, décrit ses symptômes à un assistant
(texte ou appel vocal en derja / français / anglais) qui l'oriente et lui réserve un rendez-vous.
Un rapport de pré-consultation (Gemini + modèle de diagnostic MediAssist) est préparé pour le médecin,
qui valide ou corrige le diagnostic, rédige l'ordonnance et met à jour le dossier médical.

## Structure

| Dossier | Contenu | Technologies |
|---|---|---|
| `Backend/hospital_backend` | API REST : comptes, agenda, rendez-vous, rapports, dossier médical | Spring Boot 4, PostgreSQL, JWT |
| `AiService` | Agent de triage, rapport médecin, appel vocal, OCR de la CIN | FastAPI, LangGraph, Gemini, YOLO + PaddleOCR |
| `Fontend` | Application web (médecin, administrateur, patient) | React, Vite, Tailwind |
| `Mobile` | Application Android du patient (scan CIN, assistant, rendez-vous, dossier) | Java, Android SDK |
| `presentation` | Support de présentation | HTML |
| `docker-compose.yml` | Lance tout le projet en conteneurs | Docker |

Documentation détaillée :
- [README-DOCKER.md](README-DOCKER.md) : lancer le projet avec Docker
- [README-IA.md](README-IA.md) : parcours patient IA, rapport médecin, appel vocal

## Démarrage rapide (Docker)

```powershell
Copy-Item .env.example .env                 # renseigner les secrets (voir ci-dessous)
Copy-Item AiService/.env.example AiService/.env   # clés LLM / Gemini
docker compose up -d --build
```

Front web : http://localhost:3000 — API : http://localhost:8080 — service IA : http://localhost:8000/health

## Configuration et secrets

Aucun secret n'est versionné. Chaque partie lit les siens dans un fichier ignoré par git :

| Fichier (non commité) | Modèle commité | Contenu |
|---|---|---|
| `.env` | `.env.example` | Docker : mots de passe PostgreSQL, `JWT_SECRET`, `INTERNAL_KEY`, `SEED_PASSWORD` |
| `AiService/.env` | `AiService/.env.example` | Clés LLM (MediAssist) et Gemini, `INTERNAL_KEY` |
| `Backend/hospital_backend/src/main/resources/application-secrets.properties` | `application-secrets.properties.example` | Lancement du backend depuis l'IDE |

- `INTERNAL_KEY` doit être identique côté backend et service IA.
- Comptes de démonstration (admin + médecins) créés sur une base vide avec `SEED_PASSWORD`
  (sinon un mot de passe aléatoire est écrit dans les logs du backend).
- Swagger UI (`http://localhost:8080/swagger-ui.html`) est réservé à l'administrateur
  (identifiants admin demandés par le navigateur) ; `SWAGGER_ENABLED=false` le désactive.

## Lancement sans Docker (développement)

1. PostgreSQL local avec une base `hospital_db`, puis le backend depuis IntelliJ (ou `mvnw spring-boot:run`).
2. Service IA : `python -m uvicorn app.main:app --host 0.0.0.0 --port 8000` dans `AiService`.
3. Front : `npm install` puis `npm run dev` dans `Fontend` (Vite relaie `/api` et `/ai`).
4. Android : ouvrir `Mobile` dans Android Studio ; indiquer l'adresse IP du PC dans l'application.
