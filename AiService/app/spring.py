"""Appels au backend Spring Boot avec le JWT du patient connecté."""
from datetime import date

import httpx

from . import config


class SpringError(RuntimeError):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def _request(method: str, path: str, token: str, **kw):
    try:
        r = httpx.request(method, f"{config.SPRING_URL}{path}",
                          headers={"Authorization": f"Bearer {token}"}, timeout=20, **kw)
    except httpx.HTTPError as e:
        raise SpringError(503, f"Backend injoignable : {e}") from e
    if r.status_code >= 400:
        try:
            msg = r.json().get("message") or r.text
        except ValueError:
            msg = r.text
        raise SpringError(r.status_code, msg or f"HTTP {r.status_code}")
    return r.json() if r.content else None


def me(token: str) -> dict:
    return _request("GET", "/patient/me", token)


def doctors(token: str, speciality: str) -> list[dict]:
    return _request("GET", "/patient/doctors", token, params={"speciality": speciality})


def free_slots(token: str, doctor_id: str, days: int = 14, limit: int = 12) -> list[dict]:
    return _request("GET", f"/patient/doctors/{doctor_id}/disponibilites", token,
                    params={"from": date.today().isoformat(), "days": days, "limit": limit})


def book(token: str, doctor_id: str, day: str, heure: str, motif: str, urgence: str) -> dict:
    return _request("POST", "/patient/rendez-vous", token,
                    json={"doctorId": doctor_id, "date": day, "heureDebut": heure,
                          "motif": motif, "urgence": urgence})


def my_rendez_vous(token: str) -> list[dict]:
    return _request("GET", "/patient/rendez-vous", token)


def historique(token: str) -> list[dict]:
    """Maladies confirmées par les médecins (rapports validés) du patient connecté."""
    try:
        return _request("GET", "/patient/historique", token) or []
    except SpringError as e:
        if e.status in (404, 405):   # endpoint pas encore déployé côté Spring
            return []
        raise


def save_rapport(payload: dict) -> dict:
    """Enregistre le rapport du sous-agent (endpoint interne protégé par X-Internal-Key)."""
    try:
        r = httpx.post(f"{config.SPRING_URL}/internal/rapports", json=payload,
                       headers={"X-Internal-Key": config.INTERNAL_KEY}, timeout=20)
    except httpx.HTTPError as e:
        raise SpringError(503, f"Backend injoignable : {e}") from e
    if r.status_code >= 400:
        raise SpringError(r.status_code, r.text or f"HTTP {r.status_code}")
    return r.json() if r.content else {}
