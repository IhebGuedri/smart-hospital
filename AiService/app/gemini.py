"""Client Gemini partagé : texte (rapport), et pour l'appel vocal transcription, traduction et synthèse vocale."""
import json

from . import config


class GeminiError(RuntimeError):
    pass


_client = None


def client():
    global _client
    if not config.GEMINI_API_KEY:
        raise GeminiError("GEMINI_API_KEY manquant.")
    if _client is None:
        from google import genai
        kw = {"api_key": config.GEMINI_API_KEY, "vertexai": config.GEMINI_VERTEX}
        # Le SDK 3.x vise « v1 » par défaut, qui ne connaît pas la synthèse vocale (speechConfig) : v1beta.
        kw["http_options"] = {"api_version": config.GEMINI_API_VERSION or ("v1" if config.GEMINI_VERTEX else "v1beta")}
        _client = genai.Client(**kw)
    return _client


def chat_json(system: str, user: str, schema: dict | None = None, temperature: float = 0.1) -> dict:
    """Réponse JSON (sortie structurée). Lève GeminiError en cas d'échec."""
    from google.genai import types
    try:
        res = client().models.generate_content(
            model=config.GEMINI_TEXT_MODEL,
            contents=user,
            config=types.GenerateContentConfig(
                system_instruction=system,
                temperature=temperature,
                response_mime_type="application/json",
                response_json_schema=schema,
            ),
        )
        return json.loads(res.text or "{}")
    except GeminiError:
        raise
    except Exception as e:  # réseau, quota, JSON invalide…
        raise GeminiError(f"Gemini indisponible : {e}") from e


def chat_text(system: str, user: str, temperature: float = 0.2) -> str:
    from google.genai import types
    try:
        res = client().models.generate_content(
            model=config.GEMINI_TEXT_MODEL, contents=user,
            config=types.GenerateContentConfig(system_instruction=system, temperature=temperature))
        return (res.text or "").strip()
    except GeminiError:
        raise
    except Exception as e:
        raise GeminiError(f"Gemini indisponible : {e}") from e


# ---------------------------------------------------------------- voix (pipeline)
STT_SCHEMA = {
    "type": "object",
    "properties": {
        "transcription": {"type": "string", "description": "Ce que le patient a dit, dans sa langue d'origine."},
        "langue": {"type": "string", "enum": ["derja", "fr", "en", "aucune"]},
        "message_fr": {"type": "string", "description": "Traduction fidèle et complète en français."},
    },
    "required": ["transcription", "langue", "message_fr"],
}
STT_SYSTEM = (
    "Tu transcris l'audio d'un patient qui parle à l'accueil d'un hôpital tunisien, en derja tunisienne, en "
    "français ou en anglais (il peut mélanger). Donne la transcription, la langue principale, et une traduction "
    "FIDÈLE en français (sans rien ajouter ; garde les chiffres : « le deuxième » -> « 2 », « tnin » -> « 2 »). "
    "Si l'audio ne contient pas de parole compréhensible (bruit, souffle, écho), langue = \"aucune\" et "
    "chaînes vides."
)


async def transcrire(wav: bytes) -> dict:
    """Audio WAV du patient -> {transcription, langue, message_fr}."""
    from google.genai import types
    try:
        res = await client().aio.models.generate_content(
            model=config.GEMINI_STT_MODEL,
            contents=[types.Part.from_bytes(data=wav, mime_type="audio/wav"), "Transcris et traduis."],
            config=types.GenerateContentConfig(system_instruction=STT_SYSTEM, temperature=0,
                                               response_mime_type="application/json",
                                               response_json_schema=STT_SCHEMA))
        return json.loads(res.text or "{}")
    except GeminiError:
        raise
    except Exception as e:
        raise GeminiError(f"Transcription impossible : {e}") from e


LANGUES = {
    "derja": "derja tunisienne parlée, écrite en caractères arabes (pas d'arabe littéraire)",
    "en": "anglais",
}


async def traduire_reponse(texte_fr: str, langue: str) -> str:
    """Réponse de l'agent (français) -> texte à dire au patient dans sa langue, prêt pour la synthèse vocale."""
    from google.genai import types
    if langue not in LANGUES:
        return texte_fr
    system = (
        f"Traduis le message d'un assistant d'hôpital vers le {LANGUES[langue]}, pour qu'il soit LU À VOIX HAUTE. "
        "Traduction fidèle : n'ajoute ni ne retire aucune information, pas de conseil médical en plus. "
        "Garde les numéros des créneaux, les noms des médecins (« Dr … ») et les dates ; écris les heures comme on "
        "les dit. Supprime le Markdown et les emojis. Réponds uniquement avec la traduction."
    )
    try:
        res = await client().aio.models.generate_content(
            model=config.GEMINI_TEXT_MODEL, contents=texte_fr,
            config=types.GenerateContentConfig(system_instruction=system, temperature=0.2))
        return (res.text or "").strip() or texte_fr
    except Exception as e:
        raise GeminiError(f"Traduction impossible : {e}") from e


async def synthese(texte: str, langue: str):
    """Génère l'audio PCM16 24 kHz mono de `texte` par morceaux (Gemini TTS)."""
    from google.genai import types
    ton = {"derja": "Lis ce texte avec l'accent tunisien de Tunis (derja tunisienne, PAS l'arabe littéraire, PAS "
                    "l'accent égyptien ni libanais), d'une voix chaleureuse et posée : ",
           "en": "Read this warmly and calmly: "}.get(langue, "Lis ce texte d'une voix chaleureuse et posée : ")
    speech = types.SpeechConfig(voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(
        voice_name=config.GEMINI_VOICE or "Kore")))
    cfg = types.GenerateContentConfig(response_modalities=["AUDIO"], speech_config=speech)
    sent = False
    try:
        async for chunk in await client().aio.models.generate_content_stream(
                model=config.GEMINI_TTS_MODEL, contents=ton + texte, config=cfg):
            for cand in chunk.candidates or []:
                for part in (cand.content.parts if cand.content else None) or []:
                    if part.inline_data and part.inline_data.data:
                        sent = True
                        yield part.inline_data.data
        if sent:
            return
    except Exception as e:
        if sent:
            raise GeminiError(f"Synthèse vocale interrompue : {e}") from e
    try:   # repli sans streaming
        res = await client().aio.models.generate_content(model=config.GEMINI_TTS_MODEL, contents=ton + texte, config=cfg)
        for cand in res.candidates or []:
            for part in (cand.content.parts if cand.content else None) or []:
                if part.inline_data and part.inline_data.data:
                    yield part.inline_data.data
    except Exception as e:
        raise GeminiError(f"Synthèse vocale impossible : {e}") from e
