# Lancer le projet avec Docker

| Service       | Dossier                      | Image                     | Port PC | Rôle |
|---------------|------------------------------|---------------------------|---------|------|
| `db`          | —                            | `postgres:17-alpine`      | 5433    | Base `hospital_db` (volume `db-data`) |
| `backend`     | `Backend/hospital_backend`   | `hospital-backend`        | 8080    | API Spring Boot |
| `ai`          | `AiService`                  | `hospital-ai`             | 8000    | FastAPI : agent, rapport Gemini, voix, OCR CIN |
| `web`         | `Fontend`                    | `hospital-web`            | 3000    | React servi par nginx ; `/api` → backend, `/ai` → ai |
| `mobile-apk`  | `Mobile`                     | `hospital-mobile-builder` | —       | Compile l'APK Android (profil `mobile`, pas un serveur) |

## Démarrage

```powershell
Copy-Item .env.example .env        # puis changer POSTGRES_PASSWORD et INTERNAL_KEY
docker compose up -d --build
```

- Front web : http://localhost:3000 (comptes de démo créés au premier démarrage, ex. `Khaoula@Khaoula.com` / `Pass1234!`)
- Santé du service IA : http://localhost:8000/health (`"ocr": {"loaded": true}` une fois YOLO/PaddleOCR chargés)
- Les clés LLM / Gemini sont lues dans `AiService/.env` (voir `AiService/.env.example`). `SPRING_URL`, `OCR_DIR`
  et `INTERNAL_KEY` y sont remplacés par docker-compose.

## Points à connaître

- **OCR** : `AiService/ocr/` contient une copie de `extract.py` du TP et des poids `best.pt` (cin-3), pour que l'image
  ne dépende pas du dossier du TP. Les modèles PaddleOCR sont téléchargés au premier démarrage (volume `paddlex-cache`).
  `WITH_OCR=false` dans `.env` donne une image IA bien plus légère, sans scan de la CIN.
- **Base de données** : le conteneur part d'une base vide (le port 5433 évite le PostgreSQL local sur 5432).
  Pour reprendre les données locales :
  ```powershell
  pg_dump -U postgres -d hospital_db -f dump.sql
  Get-Content dump.sql | docker compose exec -T db psql -U postgres -d hospital_db
  ```
- **Application Android** : `docker compose --profile mobile run --rm mobile-apk` produit `Mobile/dist/hospital-debug.apk`.
  Sur le téléphone, indiquer l'adresse IP du PC : l'app appelle `:8080` et `:8000`, publiés par docker-compose
  (autoriser Docker dans le pare-feu Windows).
- **Robot guide** : `ROBOT_URL=http://host.docker.internal:5000` vise le serveur robot lancé sur le PC.
- Arrêt : `docker compose down` (ajouter `-v` pour effacer aussi la base et le cache des modèles).
