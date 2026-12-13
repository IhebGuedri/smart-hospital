# Robot hôpital : MQTT + interface web

```
 Navigateur (PC / téléphone)
        │  HTTP :5000
        ▼
 Raspberry Pi ── app.py (Flask + SQLite) ──┐
        │  Mosquitto (broker MQTT :1883)  ◄─┘
        │  Wi-Fi
        ▼
 ESP8266 (pont Wi-Fi ⇄ série)
        │  série 9600 bauds (D7 / D8)
        ▼
 Arduino UNO (moteurs, gyroscope, télécommande IR)
```

L'Arduino UNO n'a pas de Wi-Fi : un **ESP8266** (NodeMCU ou Wemos D1 mini) sert de pont entre l'Arduino et le broker MQTT du Raspberry Pi.

## 1. Câblage ESP8266 ⇄ Arduino

| ESP8266 | Arduino UNO |
|---|---|
| TX | D7 |
| RX | D8 **à travers un diviseur** : D8 → résistance 1 kΩ → RX de l'ESP, et RX de l'ESP → résistance 2 kΩ → GND |
| GND | GND |
| VIN (5 V) | 5V |

Le diviseur est obligatoire : l'Arduino envoie du 5 V et l'ESP8266 n'accepte que du 3,3 V.

## 2. Raspberry Pi

```bash
sudo apt update
sudo apt install -y mosquitto mosquitto-clients python3-venv
sudo cp mosquitto-robot.conf /etc/mosquitto/conf.d/robot.conf
sudo systemctl restart mosquitto

python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python3 app.py
```

Note l'adresse IP du Raspberry (`hostname -I`). L'interface est sur `http://<ip-du-raspberry>:5000`.

## 3. ESP8266

1. Arduino IDE → Préférences → URL de cartes supplémentaires : `http://arduino.esp8266.com/stable/package_esp8266com_index.json`, puis installer « esp8266 » dans le gestionnaire de cartes.
2. Installer la bibliothèque **PubSubClient** (Nick O'Leary).
3. Copier `.env.example` en `.env` (dossier `Robot/`), y mettre `WIFI_SSID`, `WIFI_PASSWORD` et `MQTT_HOST` (IP du Raspberry), puis lancer `python tools/env_to_secrets.py` : il génère `secrets.h` (ignoré par git) dans chaque dossier de sketch.
4. **Débrancher le fil RX de l'ESP** pendant le téléversement, puis le rebrancher.

## 3 bis. Avec une ESP32-CAM à la place de l'ESP8266

Utiliser `esp32cam_bridge/esp32cam_bridge.ino`. La liaison passe par un deuxième port série (GPIO13 / GPIO14), donc le port de téléversement reste libre.

| ESP32-CAM | Arduino UNO |
|---|---|
| GPIO14 (TX) | D7 |
| GPIO13 (RX) | D8 **à travers le diviseur** 1 kΩ / 2 kΩ |
| GND | GND |
| 5V | 5V |

1. Arduino IDE → URL de cartes supplémentaires : `https://espressif.github.io/arduino-esp32/package_esp32_index.json`, installer « esp32 » (Espressif), choisir la carte **AI Thinker ESP32-CAM**.
2. Installer **PubSubClient**, renseigner `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_HOST` dans `Robot/.env`, puis `python tools/env_to_secrets.py`.
3. Téléverser avec la carte **ESP32-CAM-MB** (support USB), ou un adaptateur USB-série 3,3 V : relier **GPIO0 à GND** pendant le téléversement, puis l'enlever et appuyer sur RESET.
4. Moniteur série à 115200 bauds : on doit voir `WiFi OK` puis `MQTT ... OK`.

Si l'ESP32-CAM redémarre en boucle (« Brownout detector »), son alimentation est trop faible : ajouter un condensateur de 470 µF entre 5V et GND près du module, ou l'alimenter par un régulateur 5 V séparé.

## 4. Arduino

Téléverser `arduino_robot/arduino_robot.ino`. La télécommande IR fonctionne comme avant.

## Utilisation

1. **Nouveau trajet** : tape le nom de la salle (ex. « Salle docteur Martin »), clique sur **Commencer l'enregistrement**, conduis le robot avec la télécommande depuis le point de départ, puis clique sur **Enregistrer le trajet**. Le trajet apparaît dans la liste des salles.
2. **Aller** : pose le robot au point de départ, orienté comme pendant l'enregistrement, et clique sur **Aller**. Le robot rejoue le trajet.
3. **Retour** : une fois arrivé, **Retour** le ramène au point de départ (demi-tour, trajet à l'envers, demi-tour).
4. **STOP** arrête le robot à tout moment. N'importe quelle touche de la télécommande l'arrête aussi.

Réenregistrer une salle qui existe déjà remplace son trajet.

## Guidage des patients (projet GL)

Le patient connecté à l'application de l'hôpital (projet GL) qui a un rendez-vous **maintenant** peut demander
au robot de l'accompagner jusqu'au cabinet : bouton « Me guider vers le cabinet », en tapant « guide-moi » dans le
chat, ou à la voix (derja, français, anglais). L'agent le propose aussi juste après une réservation imminente.

```
 Patient (web) ──► Service IA (FastAPI :8000) ──HTTP──► app.py (:5000) ──MQTT──► robot
                    vérifie le RDV « maintenant »        file d'attente des guidages
```

- Le robot doit être **à l'accueil** (point de départ des trajets). Il emmène le patient, attend
  `ARRIVAL_WAIT_S` secondes (10 par défaut) devant le cabinet, revient, puis prend le patient suivant.
- S'il accompagne déjà quelqu'un, la demande attend : le patient voit « le robot arrive bientôt (N avant vous) ».
- **Cabinet d'un médecin** : la salle liée au médecin (liste déroulante « Médecin » dans l'espace admin),
  sinon la salle dont le nom correspond (« Dr Aya » ↔ « Aya Ben Salah »).
- Si le robot est bloqué, arrêté ou redémarre pendant un guidage, le guidage passe en échec et les suivants
  attendent : ramène le robot à l'accueil puis clique **Robot à l'accueil (reprendre les guidages)**.
  Utiliser Aller / Retour / Enregistrer à la main met les guidages en pause (un Retour complet les relance).

### Gestion réservée à l'administrateur

Enregistrer un trajet, tester Aller / Retour, renommer, supprimer, lier une salle à un médecin et STOP se font
dans l'application de l'hôpital, **compte administrateur → menu « Robot guide »** (`/admin/robot`).
Spring (rôle ADMIN) relaie vers ce serveur. Le principe de navigation ne change pas : trajet enregistré à la
télécommande depuis l'accueil, puis rejoué par le robot.

Pour que personne d'autre ne puisse piloter le robot, choisis une clé et mets-la aux trois endroits :

```bash
ROBOT_API_KEY=une-cle-secrete python3 app.py            # serveur du robot
```
- Spring : variables d'environnement `ROBOT_URL=http://<ip>:5000` et `ROBOT_API_KEY=une-cle-secrete`
- Service IA (`AiService/.env`) : `ROBOT_URL` et `ROBOT_API_KEY`

Avec la clé, toutes les routes `/api/*` exigent l'en-tête `X-Robot-Key` et la page web locale (port 5000)
renvoie vers l'espace admin. Sans clé, la page locale reste utilisable comme avant (réseau fermé uniquement).

| API (pour le service IA) | |
|---|---|
| `POST /api/guide` | `{patient_key, patient, doctor_id, doctor_nom}` → demande (`queued`) |
| `GET /api/guide/<id>` | `queued` · `guiding` · `arrived` · `done` · `failed` · `cancelled`, `ahead`, `robot_at_reception` |
| `DELETE /api/guide/<id>` | annule une demande encore en attente |

## Topics MQTT

| Topic | Sens | Contenu |
|---|---|---|
| `hospital/robot1/cmd` | serveur → robot | commandes, une par ligne : `REC_START`, `REC_STOP`, `REPLAY`, `STOP`, `CLR`, `ADD:type,valeur`, `LOADED`, `PING` |
| `hospital/robot1/status` | robot → serveur | `IDLE`, `RECORDING`, `REPLAY 2/5`, `ARRIVED`, `STOPPED`, `LOADED`, `NO_PATH` (retenu) |
| `hospital/robot1/step` | robot → serveur | `numéro,type,valeur` à chaque étape enregistrée |
| `hospital/robot1/path` | robot → serveur | trajet complet en JSON `[[type,valeur],...]` |
| `hospital/robot1/online` | robot → serveur | `online` / `offline` (retenu, dernier message) |

Type : 1 = avancer (mm), 2 = reculer (mm), 3 = tourner (dixièmes de degré, + = gauche).

Tester le broker sans le robot :

```bash
mosquitto_sub -h localhost -t 'hospital/#' -v
mosquitto_pub -h localhost -t hospital/robot1/status -m ARRIVED
```

## Sécurité

Le broker et l'interface n'ont pas de mot de passe : à utiliser uniquement sur un réseau local fermé. Pour un vrai hôpital, il faudrait activer l'authentification Mosquitto et protéger l'interface web.
