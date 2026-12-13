"""
Appel vocal : client (web / Expo / Android)  <--WebSocket-->  ce serveur  <-->  Gemini Live (audio natif).

Gemini Live parle avec le patient (derja tunisienne, français, anglais) mais ne fait PAS le triage :
à chaque intervention du patient, il appelle l'outil `agent_patient` avec une traduction en français.
Cet outil exécute le même graphe LangGraph que le chat texte (même thread cin:session), qui reste donc
la seule source des questions, du triage, des créneaux et de la réservation — et ne voit que du français
(compatible avec le modèle de diagnostic FR).

Protocole
  client -> serveur : {"type":"start","token","session_id","purpose"?:"guide","langue"?:"derja|fr|en"} puis trames
                      binaires PCM16 LE mono 16 kHz, {"type":"choose","index":n}, {"type":"langue","langue"}, {"type":"stop"}
  serveur -> client : {"type":"ready"}, trames binaires PCM16 LE mono 24 kHz,
                      {"type":"transcript","role":"user|assistant","text"}, {"type":"state", ...vue},
                      {"type":"interrupted"}, {"type":"turn_complete"}, {"type":"error","detail"}, {"type":"langue","langue"},
                      {"type":"robot", ...demande de guidage} (outil guider_patient)
"""
import asyncio
import contextlib
import json
import logging

from fastapi import HTTPException, WebSocket, WebSocketDisconnect

from . import agent, config, gemini, llm, robot, spring

log = logging.getLogger("voice")

SYSTEM = """Tu es la VOIX de l'assistant d'accueil d'un hôpital tunisien, au téléphone avec un patient.
Le patient peut parler en derja tunisienne, en français ou en anglais (il peut mélanger).

RÈGLE ABSOLUE : tu n'es qu'un interprète. Le raisonnement médical, les questions, l'orientation, les créneaux
et la réservation sont faits par l'outil `agent_patient`.
1. À CHAQUE fois que le patient dit quelque chose (symptôme, réponse, choix de créneau, « autre »…), appelle
   `agent_patient` avec `message_fr` = traduction FIDÈLE et complète en français de ce qu'il vient de dire
   (garde les numéros tels quels : « le deuxième » -> « 2 ») et `langue` = derja | fr | en.
   `message_fr` est TOUJOURS en français (jamais en anglais ni en derja). UN SEUL appel par intervention du
   patient : n'appelle jamais deux fois l'outil pour la même phrase.
2. Puis dis au patient `reply_fr` traduit dans SA langue, fidèlement, sans rien ajouter ni retirer :
   - derja : voir « DERJA TUNISIENNE » plus bas.
   - fr / en : dans cette langue.
3. Ne pose JAMAIS de question médicale de toi-même, ne donne aucun diagnostic, aucun conseil, aucun médicament.
   Si `reply_fr` contient une liste de créneaux numérotés, lis-les tous avec leur numéro.
4. Si le patient décrit une urgence vitale (douleur thoracique intense, difficulté à respirer, perte de
   connaissance), appelle quand même l'outil, et rappelle qu'il peut appeler le SAMU au 190.
5. Phrases courtes, ton rassurant. Si tu n'as pas compris, demande au patient de répéter (sans appeler l'outil).
   L'outil met 10 à 20 secondes : ne l'appelle PAS pour une simple salutation ou une phrase sans contenu
   (« bonjour », « aslema », « allô », « merci », « tu m'entends ? ») : réponds toi-même en une phrase et
   demande ce qui l'amène. Un message d'attente (« Lahtha, nchouf… ») est joué AUTOMATIQUEMENT pendant que
   l'outil travaille : n'en dis jamais toi-même (ni « un instant », ni « lahtha », ni « je vérifie ») ; quand le
   résultat arrive, dis directement reply_fr.
7. LANGUE : réponds TOUJOURS dans la langue indiquée par `langue_de_reponse` dans le résultat de l'outil (c'est la
   langue de l'appel). Un mot court du patient (« non », « oui », « ok », « merci », un chiffre) ne change pas la
   langue : un patient qui parle derja et dit « non » parle toujours derja.
6. ROBOT GUIDE : si le patient demande à être accompagné / guidé / conduit jusqu'au cabinet ou à la salle du
   médecin, ou demande le robot (ex. derja « wassalni lel tbib », « nheb el robot ywassalni », « win el tbib ? » ;
   fr « guidez-moi », « accompagnez-moi chez le docteur » ; en « take me to the doctor »), ou répond OUI quand on
   lui propose le robot : appelle `guider_patient` (PAS agent_patient), puis dis-lui `reply_fr` dans sa langue.
   Si un résultat contient `proposer_robot: true`, après reply_fr demande-lui s'il veut que le robot
   l'accompagne au cabinet.
"""

DERJA = """
DERJA TUNISIENNE (quand la langue de l'appel est derja) :
- Tu es un Tunisien de Tunis qui parle à un patient tunisien. Parle UNIQUEMENT la derja tunisienne de tous les
  jours, avec l'accent et l'intonation de Tunis. Pense et formule tes phrases en derja écrite en lettres arabes.
- Vocabulaire tunisien à utiliser : شنوّة (chnowa = quoi), علاش (3lech = pourquoi), كيفاش (kifech = comment),
  وقتاش (wa9tech = quand), قدّاش (9addech = combien), وين (win = où), نحب (nheb = je veux), تحب (t7eb),
  برشا (barcha = beaucoup), شويّة (chwaya = un peu), توّا (tawa = maintenant), باهي (behi = d'accord),
  ياسر (yesser = trop), موش (mouch = pas), فمّا (famma = il y a), ما فمّاش (ma fammech), عندك (3andek),
  يوجعك (youja3ek = ça te fait mal), السبيطار (sbitar = hôpital), الطبيب (tbib), موعد / rendez-vous,
  لحظة (la7tha), يعيشك (ya3ychek = merci), بالسلامة (bslema), إن شاء الله لاباس (inchallah labes).
- Les mots français courants en Tunisie sont naturels : « rendez-vous », « docteur », « l'analyse »,
  « la radio », « le cabinet », les heures (« à dix heures ») et les noms de jours peuvent rester en français.
- INTERDIT : l'arabe littéraire (ماذا، كيف حالك، الآن، أريد، لماذا، حسنا), l'égyptien (إزّيك، عايز، دلوقتي،
  كده، إيه), le levantin (شو، هلّق، بدّي، كتير) et le marocain/algérien (بزّاف، واش، دابا، راني). Pas de
  phrase entière en français quand la langue est derja.
- Exemples à imiter :
  « عسلامة، مرحبا بيك في السبيطار. شنوّة اللي جابك اليوم؟ »
  « قدّاش عندك وهو يوجع فيك؟ »
  « باهي، فهمتك. نلقالك موعد مع الطبيب. »
  « فمّا زوز مواعيد : الأوّل نهار الإثنين على العشرة متاع الصباح، والثاني نهار الثلاثاء على الثلاثة. شنوّة يخيّرك؟ »
  « تم، الموعد متاعك مسجّل. ربّي يشفيك. »
"""

LANGUE_RULE = """
8. CHANGEMENT DE LANGUE : si le patient demande à parler une autre langue (« je veux parler en derja »,
   « nheb nahki bel tounsi », « parlez français », « speak English »…), appelle `changer_langue` avec la langue
   demandée (PAS agent_patient), puis continue TOUT l'appel dans cette langue, même si le patient continue à
   mélanger. La langue choisie ne change plus que sur une nouvelle demande explicite.
"""

SYSTEM = SYSTEM + LANGUE_RULE + DERJA

NOMS_LANGUE = {"derja": "derja tunisienne (PAS le français, PAS l'arabe littéraire)", "fr": "français", "en": "anglais"}

# Message d'attente joué dès que l'agent commence à réfléchir (synthétisé une fois, puis gardé en mémoire).
ATTENTE = {"derja": "لحظة، نشوف...", "fr": "Un instant, je regarde...", "en": "One moment, let me check..."}
_attente_audio: dict[str, bytes] = {}
_attente_taches: dict[str, asyncio.Task] = {}


async def _synth_attente(langue: str) -> bytes:
    morceaux = []
    async for chunk in gemini.synthese(ATTENTE[langue], langue):
        morceaux.append(chunk)
    audio = b"".join(morceaux)
    if audio:
        _attente_audio[langue] = audio
    return audio


def _fin_attente(task: asyncio.Task):
    if not task.cancelled() and task.exception():
        log.warning("Message d'attente non synthétisé : %s", task.exception())


def prechauffer_attente():
    """Lance la synthèse des messages d'attente (une fois par langue ; relancée si elle avait échoué)."""
    for langue in ATTENTE:
        t = _attente_taches.get(langue)
        if langue in _attente_audio or (t is not None and not t.done()):
            continue
        task = asyncio.create_task(_synth_attente(langue))
        task.add_done_callback(_fin_attente)
        _attente_taches[langue] = task


TOOL = {
    "name": "agent_patient",
    "description": "Transmet ce que le patient vient de dire (traduit en français) à l'agent de triage et de "
                   "prise de rendez-vous de l'hôpital, et renvoie sa réponse en français (reply_fr) à dire au patient.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "message_fr": {"type": "string", "description": "Traduction fidèle en français des paroles du patient."},
            "langue": {"type": "string", "enum": ["derja", "fr", "en"], "description": "Langue parlée par le patient."},
        },
        "required": ["message_fr", "langue"],
    },
}

TOOL_LANGUE = {
    "name": "changer_langue",
    "description": "Le patient demande explicitement à parler une autre langue (derja tunisienne, français ou "
                   "anglais). Fixe la langue de tout le reste de l'appel.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "langue": {"type": "string", "enum": ["derja", "fr", "en"], "description": "Langue demandée."},
        },
        "required": ["langue"],
    },
}

# Phrase à dire juste après un changement de langue
APRES_CHANGEMENT = {
    "derja": "باهي، نحكيو بالتونسي. شنوّة اللي جابك اليوم؟",
    "fr": "D'accord, on continue en français. Qu'est-ce qui vous amène aujourd'hui ?",
    "en": "Sure, let's continue in English. What brings you in today?",
}

TOOL_ROBOT = {
    "name": "guider_patient",
    "description": "Demande au robot de l'accueil d'accompagner le patient jusqu'au cabinet du médecin de son "
                   "rendez-vous imminent. Renvoie reply_fr (en français) à dire au patient : le robot arrive, "
                   "il accompagne un autre patient et arrive bientôt, ou pourquoi ce n'est pas possible.",
    "parameters_json_schema": {
        "type": "object",
        "properties": {
            "langue": {"type": "string", "enum": ["derja", "fr", "en"], "description": "Langue parlée par le patient."},
        },
        "required": ["langue"],
    },
}


class Call:
    def __init__(self, ws: WebSocket, token: str, profil: dict, session_id: str, purpose: str = ""):
        from . import main   # import tardif (main importe ce module)
        self.main = main
        self.ws, self.token, self.profil, self.session_id = ws, token, profil, session_id
        self.cfg = main._cfg(token, profil, session_id)
        self.audio_in: asyncio.Queue = asyncio.Queue(maxsize=200)
        self.send_lock = asyncio.Lock()
        self.agent_lock = asyncio.Lock()
        self.session = None
        self.closed = False
        self.langue = "fr"
        self.langue_fixee = False   # la 1re langue détectée devient la langue de l'appel
        self.langue_choisie = False # langue choisie explicitement (bouton ou demande) : verrouillée
        self.resume_handle = None
        self.heard = ""          # ce que le patient a dit depuis la dernière réponse (pour rejouer après une coupure)
        self.coupures = 0        # coupures consécutives du modèle courant
        self.model_idx = 0
        self.purpose = purpose   # "guide" : appel ouvert depuis le bouton « Me guider » (demande à la voix)
        self.dernier_appel = None  # (message_fr, instant, résultat) : ignore un 2e appel identique et rapproché

    # ------------------------------------------------------------ envoi client
    async def send_json(self, data: dict):
        if self.closed:
            return
        async with self.send_lock:
            with contextlib.suppress(Exception):
                await self.ws.send_text(json.dumps(data, ensure_ascii=False, default=str))

    async def send_bytes(self, data: bytes):
        if self.closed:
            return
        async with self.send_lock:
            with contextlib.suppress(Exception):
                await self.ws.send_bytes(data)

    # ------------------------------------------------------------ agent LangGraph
    def maj_langue(self, langue: str | None, message_fr: str = ""):
        """La langue de l'appel ne change que sur une vraie phrase (4 mots et plus) : un « non » ou un « ok »
        en français dans un appel en derja ne fait pas basculer la réponse en français."""
        if langue not in ("derja", "fr", "en"):
            return
        if self.langue_choisie:
            return
        if langue != self.langue and (not self.langue_fixee or len(message_fr.split()) >= 4):
            self.langue = langue
        self.langue_fixee = True

    async def fixer_langue(self, langue: str) -> bool:
        """Langue choisie par le patient (bouton ou demande orale) : verrouillée pour la suite de l'appel."""
        if langue not in ("derja", "fr", "en"):
            return False
        self.langue, self.langue_fixee, self.langue_choisie = langue, True, True
        await self.send_json({"type": "langue", "langue": langue})
        return True

    async def run_langue(self, langue: str | None) -> dict:
        if not await self.fixer_langue(langue or ""):
            return {"erreur": "langue inconnue (derja | fr | en)"}
        log.info("[%s] langue de l'appel : %s", self.session_id, langue)
        return {"langue_de_reponse": NOMS_LANGUE[langue],
                "a_dire": APRES_CHANGEMENT[langue],
                "consigne": f"Dis maintenant au patient « {APRES_CHANGEMENT[langue]} » et continue tout l'appel en "
                            f"{NOMS_LANGUE[langue]}."}

    async def langue_bouton(self, langue: str):
        """Bouton de langue touché pendant l'appel."""
        if not await self.fixer_langue(langue) or not self.session:
            return
        text = (f"(Le patient a choisi la langue {NOMS_LANGUE[langue]} sur l'écran.) À partir de maintenant, parle "
                f"uniquement en {NOMS_LANGUE[langue]}. Dis-lui : « {APRES_CHANGEMENT[langue]} »")
        with contextlib.suppress(Exception):
            await self.send_text(self.session, text)

    async def jouer_attente(self):
        audio = _attente_audio.get(self.langue)
        if not audio:
            prechauffer_attente()
            return
        for i in range(0, len(audio), 9600):   # 200 ms par morceau, comme le flux de Gemini
            await self.send_bytes(audio[i:i + 9600])

    def consigne(self) -> dict:
        return {"langue_de_reponse": NOMS_LANGUE[self.langue],
                "consigne": f"Dis reply_fr au patient en {NOMS_LANGUE[self.langue]}, fidèlement, sans rien ajouter "
                            "et sans phrase d'attente."}

    async def run_agent(self, message_fr: str, langue: str | None) -> dict:
        now = asyncio.get_running_loop().time()
        cle = " ".join(message_fr.lower().split())
        if self.dernier_appel and self.dernier_appel[0] == cle and now - self.dernier_appel[1] < 8:
            log.info("[%s] agent_patient : appel en double ignoré (%s)", self.session_id, message_fr)
            return self.dernier_appel[2]
        res = await self._run_agent(message_fr, langue)
        self.dernier_appel = (cle, asyncio.get_running_loop().time(), res)
        return res

    async def _run_agent(self, message_fr: str, langue: str | None) -> dict:
        self.maj_langue(langue, message_fr)
        log.info("[%s] agent_patient(%s) : %s", self.session_id, self.langue, message_fr)
        inp = self.main.agent_input(self.token, self.profil, message_fr, canal="VOIX", langue=self.langue)
        await self.send_json({"type": "thinking", "on": True})
        await self.jouer_attente()
        t0 = asyncio.get_running_loop().time()
        try:
            return await self._invoke_agent(inp)
        finally:
            await self.send_json({"type": "thinking", "on": False})
            log.info("[%s] agent_patient : réponse en %.1f s", self.session_id, asyncio.get_running_loop().time() - t0)

    async def _invoke_agent(self, inp: dict) -> dict:
        async with self.agent_lock:
            try:
                state = await asyncio.to_thread(agent.graph.invoke, inp, self.cfg)
            except (llm.LLMError, spring.SpringError) as e:
                log.warning("Agent en erreur : %s", e)
                return {"erreur": "Le système est momentanément indisponible. Excuse-toi et propose de réessayer "
                                  "ou de contacter l'accueil."}
        view = self.main._view(state, self.session_id)
        await self.send_json({"type": "state", **view})
        return {
            "reply_fr": view["reply"],
            "stage": view["stage"],
            "options": [f"{o['index']}. Dr {o['doctorNom']} — {o['date']} à {o['heureDebut']}" for o in view["options"]],
            "rendez_vous_confirme": bool(view["rendez_vous"]) and view["stage"] == "termine",
            "proposer_robot": bool(view["rendez_vous"]) and view["stage"] == "termine" and robot.is_now(view["rendez_vous"]),
            **self.consigne(),
        }

    async def run_robot(self, langue: str | None) -> dict:
        self.maj_langue(langue)
        res = await asyncio.to_thread(robot.chat_request, self.token, self.profil)
        log.info("[%s] guider_patient : %s", self.session_id, res["reply_fr"])
        if res.get("robot"):
            await self.send_json({"type": "robot", **res["robot"]})
        return {"reply_fr": res["reply_fr"], "guidage_lance": bool(res.get("robot")), **self.consigne()}

    # ------------------------------------------------------------ client -> serveur
    async def from_client(self):
        try:
            while True:
                msg = await self.ws.receive()
                if msg["type"] == "websocket.disconnect":
                    return
                if msg.get("bytes"):
                    if self.audio_in.full():          # le client parle plus vite qu'on n'envoie : on jette le plus vieux
                        self.audio_in.get_nowait()
                    self.audio_in.put_nowait(msg["bytes"])
                elif msg.get("text"):
                    try:
                        data = json.loads(msg["text"])
                    except ValueError:
                        continue
                    if data.get("type") == "stop":
                        return
                    if data.get("type") == "langue":
                        asyncio.create_task(self.langue_bouton(str(data.get("langue", ""))))
                    if data.get("type") == "choose" and self.session:
                        asyncio.create_task(self.choose(int(data.get("index", 0))))
        except WebSocketDisconnect:
            return

    async def choose(self, index: int):
        """Créneau touché à l'écran pendant l'appel : on le transmet directement à l'agent."""
        res = await self.run_agent(str(index), None)
        text = (f"(Le patient a choisi le créneau n°{index} sur l'écran. Réponse de l'agent : "
                f"{json.dumps(res, ensure_ascii=False)}) Dis maintenant reply_fr au patient dans sa langue.")
        with contextlib.suppress(Exception):
            await self.send_text(self.session, text)

    async def pump_audio(self, session):
        from google.genai import types
        while True:
            chunk = await self.audio_in.get()
            await session.send_realtime_input(audio=types.Blob(data=chunk, mime_type="audio/pcm;rate=16000"))

    # ------------------------------------------------------------ Gemini -> client
    async def from_gemini(self, session) -> str:
        from google.genai import types
        while True:
            async for msg in session.receive():
                if msg.session_resumption_update and msg.session_resumption_update.resumable \
                        and msg.session_resumption_update.new_handle:
                    self.resume_handle = msg.session_resumption_update.new_handle
                if msg.go_away:
                    log.info("[%s] go_away Gemini : reconnexion", self.session_id)
                    return "reconnect"
                sc = msg.server_content
                if sc:
                    if sc.interrupted:
                        await self.send_json({"type": "interrupted"})
                    if sc.model_turn:
                        for part in sc.model_turn.parts or []:
                            if part.inline_data and part.inline_data.data:
                                await self.send_bytes(part.inline_data.data)
                    if sc.input_transcription and sc.input_transcription.text:
                        self.heard += sc.input_transcription.text
                        await self.send_json({"type": "transcript", "role": "user",
                                              "text": sc.input_transcription.text})
                    if sc.output_transcription and sc.output_transcription.text:
                        await self.send_json({"type": "transcript", "role": "assistant",
                                              "text": sc.output_transcription.text})
                    if sc.turn_complete:
                        await self.send_json({"type": "turn_complete"})
                if msg.tool_call:
                    self.heard = ""
                    log.info("[%s] appel d'outil Gemini : %s", self.session_id,
                             [(fc.name, fc.args) for fc in msg.tool_call.function_calls or []])
                    responses = []
                    for fc in msg.tool_call.function_calls or []:
                        if fc.name == "agent_patient":
                            args = fc.args or {}
                            result = await self.run_agent(str(args.get("message_fr", "")).strip() or "…",
                                                          args.get("langue"))
                        elif fc.name == "changer_langue":
                            result = await self.run_langue((fc.args or {}).get("langue"))
                        elif fc.name == "guider_patient":
                            result = await self.run_robot((fc.args or {}).get("langue"))
                        else:
                            result = {"erreur": f"outil inconnu {fc.name}"}
                        responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response=result))
                    if responses:
                        await session.send_tool_response(function_responses=responses)
                        self.coupures = 0

    # ------------------------------------------------------------ boucle d'appel
    def live_config(self):
        from google.genai import types
        speech = None
        if config.GEMINI_VOICE:
            speech = types.SpeechConfig(voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=config.GEMINI_VOICE)))
        return types.LiveConnectConfig(
            response_modalities=[types.Modality.AUDIO],
            system_instruction=SYSTEM,
            tools=[types.Tool(function_declarations=[types.FunctionDeclaration(**TOOL),
                                                     types.FunctionDeclaration(**TOOL_ROBOT),
                                                     types.FunctionDeclaration(**TOOL_LANGUE)])],
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
            context_window_compression=types.ContextWindowCompressionConfig(sliding_window=types.SlidingWindow()),
            session_resumption=types.SessionResumptionConfig(handle=self.resume_handle),
            speech_config=speech,
        )

    async def greet(self, session):
        from google.genai import types
        snap = agent.graph.get_state(self.cfg).values or {}
        contexte = ""
        if snap.get("stage") == "choix":
            contexte = f" La conversation est en cours ; dernière réponse de l'agent : « {snap.get('reply', '')} »."
        elif snap.get("stage") == "termine":
            contexte = " Le patient a déjà un rendez-vous confirmé dans cette consultation."
        try:
            rdv = await asyncio.to_thread(robot.current_rdv, self.token)
        except Exception:   # Spring / robot indisponible : l'appel continue sans le guidage
            rdv = None
        if rdv:
            contexte += (f" Le patient a un rendez-vous MAINTENANT avec Dr {rdv.get('doctorNom', '')} à "
                         f"{rdv.get('heureDebut', '')} : le robot peut l'accompagner au cabinet (outil guider_patient).")
        if self.langue_choisie:
            salut = (f"en {NOMS_LANGUE[self.langue]} (langue choisie par le patient : garde-la pendant tout l'appel)"
                     + (" — par exemple « عسلامة، مرحبا بيك في السبيطار. شنوّة اللي جابك اليوم؟ »"
                        if self.langue == "derja" else ""))
        else:
            salut = "en français (il peut aussi parler en derja ou en anglais)"
        if self.purpose == "guide":
            text = (f"[Début de l'appel] Le patient a appuyé sur « Me guider par la voix ». Salue-le brièvement {salut} "
                    "et demande-lui s'il veut que le robot l'accompagne jusqu'au cabinet de son médecin." + contexte)
        else:
            text = (f"[Début de l'appel] Salue brièvement le patient {salut} et demande-lui ce qui l'amène, en une "
                    "phrase." + contexte)
        await self.send_text(session, text)

    @property
    def model(self) -> str:
        return config.GEMINI_LIVE_MODELS[self.model_idx % len(config.GEMINI_LIVE_MODELS)]

    async def send_text(self, session, text: str):
        """Les modèles 2.5 acceptent un tour texte (client_content) ; les plus récents veulent du realtime_input."""
        from google.genai import types
        if "2.5" in self.model:
            await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=text)]),
                                              turn_complete=True)
        else:
            await session.send_realtime_input(text=text)

    async def reprendre(self, session):
        """Nouvelle session Gemini après une coupure 1011 : on rejoue ce que le patient venait de dire."""
        from google.genai import types
        if self.heard.strip():
            text = (f"[Reprise après une coupure technique] Le patient vient de dire : « {self.heard.strip()} ». "
                    "Applique tes règles : appelle agent_patient avec la traduction française, puis dis reply_fr.")
        else:
            snap = agent.graph.get_state(self.cfg).values or {}
            derniere = snap.get("reply") or ""
            text = ("[Reprise après une coupure technique] Excuse-toi brièvement pour la coupure"
                    + (f" et redis au patient, dans sa langue ({self.langue}), la dernière réponse de l'agent : « {derniere} »."
                       if derniere else " et demande au patient de répéter."))
        self.heard = ""
        await self.send_text(session, text)

    @staticmethod
    def code_fermeture(e: BaseException) -> int | None:
        rcvd = getattr(e, "rcvd", None)
        return getattr(rcvd, "code", None) or getattr(e, "code", None)

    def changer_de_modele(self, raison) -> bool:
        """Passe au modèle Live suivant ; False si on les a tous essayés."""
        if self.model_idx + 1 >= len(config.GEMINI_LIVE_MODELS):
            return False
        ancien = self.model
        self.model_idx += 1
        self.coupures = 0
        log.warning("[%s] %s inutilisable (%s) : on passe à %s", self.session_id, ancien, raison, self.model)
        return True

    async def run(self):
        prechauffer_attente()
        client_task = asyncio.create_task(self.from_client())
        first, reprise, essais = True, False, 0
        try:
            while not client_task.done():
                essais += 1
                if essais > 12:
                    raise RuntimeError("Gemini Live coupe sans arrêt, réessayez plus tard.")
                try:
                    ctx = gemini.client().aio.live.connect(model=self.model, config=self.live_config())
                    session = await ctx.__aenter__()
                except Exception as e:   # modèle introuvable / non autorisé pour cette clé
                    if self.changer_de_modele(str(e)[:120]):
                        continue
                    raise
                log.info("[%s] session Gemini Live ouverte : %s", self.session_id, self.model)
                try:
                    self.session = session
                    if first:
                        await self.send_json({"type": "ready"})
                        await self.greet(session)
                        first = False
                    elif reprise:
                        await self.reprendre(session)
                        reprise = False
                    pump = asyncio.create_task(self.pump_audio(session))
                    down = asyncio.create_task(self.from_gemini(session))
                    done, _ = await asyncio.wait({client_task, down, pump}, return_when=asyncio.FIRST_COMPLETED)
                    for t in (pump, down):
                        t.cancel()
                    res = await asyncio.gather(pump, down, return_exceptions=True)   # récupère toutes les erreurs
                finally:
                    self.session = None
                    with contextlib.suppress(Exception):
                        await ctx.__aexit__(None, None, None)
                if client_task.done():
                    break
                if res[1] == "reconnect":
                    continue
                erreur = next((r for r in res if isinstance(r, BaseException)
                               and not isinstance(r, asyncio.CancelledError)), None)
                if erreur is None:
                    break
                code = self.code_fermeture(erreur)
                if code not in (1011, 1006, 1007, 1008):
                    raise erreur
                # Erreur de Gemini Live : session neuve (l'état de la conversation est dans l'agent),
                # au besoin avec le modèle suivant, et on rejoue le dernier tour du patient.
                self.coupures += 1
                log.warning("[%s] %s coupé (%s %s), coupure %d ; dernier propos : %r", self.session_id, self.model,
                            code, str(erreur)[-60:], self.coupures, self.heard)
                if (self.coupures >= 2 or code in (1007, 1008)) and not self.changer_de_modele(f"{code}"):
                    if self.coupures >= 3:
                        raise erreur
                self.resume_handle, reprise = None, True
                while not self.audio_in.empty():
                    self.audio_in.get_nowait()
        finally:
            client_task.cancel()


async def handle(ws: WebSocket):
    await ws.accept()
    from . import main
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=15))
    except (asyncio.TimeoutError, ValueError, WebSocketDisconnect, KeyError):
        with contextlib.suppress(Exception):
            await ws.close(code=4400)
        return
    if first.get("type") != "start" or not first.get("token") or len(str(first.get("session_id", ""))) < 4:
        await ws.send_text(json.dumps({"type": "error", "detail": "Message start attendu."}))
        await ws.close(code=4400)
        return
    try:
        token, profil = await asyncio.to_thread(main._patient, f"Bearer {first['token']}")
    except HTTPException as e:
        await ws.send_text(json.dumps({"type": "error", "detail": e.detail}))
        await ws.close(code=4401)
        return
    if not config.GEMINI_API_KEY:
        await ws.send_text(json.dumps({"type": "error", "detail": "Appel vocal non configuré (GEMINI_API_KEY)."}))
        await ws.close(code=1011)
        return

    call = Call(ws, token, profil, str(first["session_id"])[:80], str(first.get("purpose") or "")[:20])
    if first.get("langue") in ("derja", "fr", "en"):   # langue choisie avant l'appel (bouton)
        call.langue, call.langue_fixee, call.langue_choisie = first["langue"], True, True
    try:
        await call.run()
    except Exception as e:
        log.exception("Appel vocal interrompu")
        await call.send_json({"type": "error", "detail": f"Appel interrompu : {e}"})
    finally:
        call.closed = True
        with contextlib.suppress(Exception):
            await ws.close()
