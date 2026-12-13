r"""Teste la chaîne vocale réelle avec ta clé (.env) : traduction -> synthèse vocale -> transcription.
Lancer :  & "C:\classe\Tp\computer vision\tp1\.venv\Scripts\python.exe" -X utf8 voice_probe.py
Écrit test_voix.wav (à écouter). La clé n'est jamais affichée."""
import asyncio
import sys
import time

sys.path.insert(0, ".")
from app import config, gemini, voice   # noqa: E402  (charge .env)


async def main():
    print(f"Modèles : texte={config.GEMINI_TEXT_MODEL}  stt={config.GEMINI_STT_MODEL}  tts={config.GEMINI_TTS_MODEL}  "
          f"voix={config.GEMINI_VOICE or 'Kore'}  api={config.GEMINI_API_VERSION or 'défaut'}")
    reponse_fr = "Depuis combien de temps avez-vous cette douleur à la poitrine ?"

    t = time.monotonic()
    derja = await gemini.traduire_reponse(reponse_fr, "derja")
    print(f"1. Traduction derja ({time.monotonic() - t:.1f} s) : {derja}")

    t, pcm, premier = time.monotonic(), b"", None
    async for chunk in gemini.synthese(derja, "derja"):
        premier = premier or time.monotonic() - t
        pcm += chunk
    print(f"2. Synthèse vocale : {len(pcm) / 48000:.1f} s d'audio, premier son après {premier or 0:.1f} s, "
          f"total {time.monotonic() - t:.1f} s")
    with open("test_voix.wav", "wb") as f:
        f.write(voice.wav_bytes(pcm, 24000))
    print("   -> écoute test_voix.wav")

    # Transcription : on rééchantillonne la voix de synthèse 24 kHz -> 16 kHz comme un micro
    import numpy as np
    x = np.frombuffer(pcm[: len(pcm) - len(pcm) % 2], dtype="<i2").astype(np.float32)
    y = np.interp(np.arange(0, len(x), 1.5), np.arange(len(x)), x).astype("<i2").tobytes()
    t = time.monotonic()
    res = await gemini.transcrire(voice.wav_bytes(y))
    print(f"3. Transcription ({time.monotonic() - t:.1f} s) : langue={res.get('langue')}  "
          f"texte={res.get('transcription')!r}  ->  fr={res.get('message_fr')!r}")
    print("OK : la chaîne vocale fonctionne." if res.get("message_fr") else "Transcription vide : à vérifier.")


asyncio.run(main())
