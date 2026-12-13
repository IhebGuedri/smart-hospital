"""Client LLM de l'agent.

- Modèle « gemini-… » (LLM_MODEL=gemini-3.5-flash-lite par défaut) : API Gemini (GEMINI_API_KEY).
- Sinon : modèle personnel derrière l'endpoint compatible OpenAI d'Open WebUI (LLM_API_URL / LLM_API_KEY),
  par ex. mediassist pour le diagnostic (diagnostic.py passe model=DIAGNOSTIC_MODEL).
"""
import json
import re

import httpx

from . import config


class LLMError(RuntimeError):
    pass


def _detail(e: Exception) -> str:
    """Message d'erreur lisible, avec la réponse du serveur (ex. « Model not found ») si HTTP 4xx/5xx."""
    if isinstance(e, httpx.HTTPStatusError):
        try:
            body = e.response.text if e.response.is_stream_consumed or not e.response.is_stream else e.response.read().decode(errors="replace")
        except Exception:
            body = ""
        return f"HTTP {e.response.status_code} {body.strip()[:300]}"
    return str(e)


def _body(model: str, messages: list[dict], temperature: float, **extra) -> dict:
    body = {"model": model, "messages": messages, "temperature": temperature, **extra}
    if config.LLM_REASONING_EFFORT:   # "none" : pas de phase de réflexion (le modèle répond tout de suite)
        body["reasoning_effort"] = config.LLM_REASONING_EFFORT
    return body


def _is_gemini(model: str | None) -> bool:
    return str(model or config.LLM_MODEL).lower().startswith("gemini")


def _gemini_args(messages: list[dict], temperature: float, json_mode: bool = False):
    """Messages OpenAI -> (contents, config) Gemini : les « system » deviennent l'instruction système."""
    from google.genai import types
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    contents = [types.Content(role="model" if m["role"] == "assistant" else "user",
                              parts=[types.Part(text=str(m["content"]))])
                for m in messages if m["role"] != "system"]
    if not contents:
        contents = [types.Content(role="user", parts=[types.Part(text="(début)")])]
    cfg = types.GenerateContentConfig(system_instruction=system or None, temperature=temperature,
                                      response_mime_type="application/json" if json_mode else None)
    return contents, cfg


def _gemini_chat(messages: list[dict], temperature: float, model: str, json_mode: bool = False) -> str:
    from . import gemini
    contents, cfg = _gemini_args(messages, temperature, json_mode)
    try:
        res = gemini.client().models.generate_content(model=model, contents=contents, config=cfg)
        return (res.text or "").strip()
    except Exception as e:
        raise LLMError(f"Modèle {model} indisponible : {str(e)[:300]}") from e


def chat(messages: list[dict], temperature: float = 0.3, timeout: float = 90, model: str | None = None,
         json_mode: bool = False) -> str:
    if _is_gemini(model):
        return _gemini_chat(messages, temperature, model or config.LLM_MODEL, json_mode)
    try:
        r = httpx.post(
            config.LLM_API_URL,
            headers={"Authorization": f"Bearer {config.LLM_API_KEY}", "Content-Type": "application/json"},
            json=_body(model or config.LLM_MODEL, messages, temperature),
            timeout=timeout,
        )
        r.raise_for_status()
        content = r.json()["choices"][0]["message"]["content"] or ""
    except (httpx.HTTPError, KeyError, ValueError) as e:
        raise LLMError(f"Modèle {model or config.LLM_MODEL} indisponible : {_detail(e)}") from e
    # Les modèles de raisonnement peuvent renvoyer <think>...</think>
    return re.sub(r"<think>.*?</think>", "", content, flags=re.S).strip()


def chat_json(messages: list[dict], model: str | None = None, timeout: float = 90) -> dict | None:
    text = chat(messages, temperature=0, timeout=timeout, model=model, json_mode=True)
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M)
    m = re.search(r"\{.*\}", text, flags=re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


def chat_stream(messages: list[dict], temperature: float = 0.3, timeout: float = 90):
    """Génère les morceaux de texte au fil de l'eau (SSE OpenAI), sans les blocs <think>.
    Si le streaming échoue avant le premier morceau, repli sur chat()."""
    if _is_gemini(None):
        from . import gemini
        contents, cfg = _gemini_args(messages, temperature)
        sent_any = False
        try:
            for chunk in gemini.client().models.generate_content_stream(
                    model=config.LLM_MODEL, contents=contents, config=cfg):
                if chunk.text:
                    sent_any = True
                    yield chunk.text
        except Exception as e:
            if sent_any:
                raise LLMError(f"Modèle {config.LLM_MODEL} indisponible : {str(e)[:300]}") from e
            yield chat(messages, temperature, timeout)
        return
    sent_any = False
    try:
        with httpx.stream(
            "POST", config.LLM_API_URL,
            headers={"Authorization": f"Bearer {config.LLM_API_KEY}", "Content-Type": "application/json"},
            json=_body(config.LLM_MODEL, messages, temperature, stream=True),
            timeout=timeout,
        ) as r:
            if r.status_code >= 400:
                r.read()
            r.raise_for_status()
            buf, in_think = "", False
            for line in r.iter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    delta = json.loads(data)["choices"][0].get("delta", {}).get("content") or ""
                except (ValueError, KeyError, IndexError):
                    continue
                buf += delta
                out = ""
                while buf:   # filtre <think>…</think>, même coupé entre deux morceaux
                    tag = "</think>" if in_think else "<think>"
                    i = buf.find(tag)
                    if i >= 0:
                        if not in_think:
                            out += buf[:i]
                        buf, in_think = buf[i + len(tag):], not in_think
                        continue
                    keep = next((k for k in range(len(tag) - 1, 0, -1) if buf.endswith(tag[:k])), 0)
                    if not in_think:
                        out += buf[:len(buf) - keep]
                    buf = buf[len(buf) - keep:]
                    break
                if out:
                    if not sent_any:
                        out = out.lstrip()
                    if out:
                        sent_any = True
                        yield out
            if buf and not in_think:
                yield buf
    except httpx.HTTPError as e:
        if sent_any:
            raise LLMError(f"Modèle indisponible : {_detail(e)}") from e
        print("Streaming LLM impossible, repli sans streaming :", _detail(e))
        yield chat(messages, temperature, timeout)
