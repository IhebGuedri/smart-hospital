"""Scan de la CIN tunisienne (recto) : réutilise extract.py du TP (YOLO + PaddleOCR)."""
import os
import re
import sys
import tempfile
import threading
from datetime import date

from . import config

_lock = threading.Lock()   # PaddleOCR n'est pas thread-safe
_extract = None
_load_error = None


def load():
    """Importe extract.py (charge YOLO + PaddleOCR, ~7 s). Appelé au démarrage ou au premier scan."""
    global _extract, _load_error
    with _lock:
        if _extract is not None:
            return
        try:
            if config.OCR_DIR not in sys.path:
                sys.path.insert(0, config.OCR_DIR)
            import extract as cin_extract  # noqa: E402  (extract.py du dossier OCR)
            _extract = cin_extract.extract
            _load_error = None
        except Exception as e:  # le service reste utilisable pour le chat
            _load_error = f"{type(e).__name__}: {e}"
            raise


def status():
    return {"loaded": _extract is not None, "error": _load_error}


def _prepare(image_bytes: bytes, path: str):
    """Photo mobile : applique l'orientation EXIF et réduit la taille avant la détection."""
    from PIL import Image, ImageOps
    import io

    img = Image.open(io.BytesIO(image_bytes))
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((1600, 1600))
    img.save(path, "JPEG", quality=92)


def _parse_date(raw: str):
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", (raw or "").strip())
    if not m:
        return None
    d, mo, y = map(int, m.groups())
    try:
        value = date(y, mo, d)
    except ValueError:
        return None
    return value if value <= date.today() else None


def scan(image_bytes: bytes) -> dict:
    if _extract is None:
        load()
    fd, path = tempfile.mkstemp(suffix=".jpg")
    os.close(fd)
    try:
        _prepare(image_bytes, path)
        with _lock:
            raw = _extract(path)
    finally:
        os.remove(path)

    cin = re.sub(r"\D", "", raw.get("num", ""))
    birth = _parse_date(raw.get("date", ""))
    fields = {
        "cin": cin,
        "nom": raw.get("nom", "").strip(),
        "prenom": raw.get("prenom", "").strip(),
        "filiation": raw.get("parent", "").strip(),
        "lieuNaissance": raw.get("lieu", "").strip(),
        "dateNaissance": birth.isoformat() if birth else None,
    }
    # Ce que le patient doit vérifier / corriger avant de valider.
    warnings = []
    if len(cin) != 8:
        warnings.append("cin")
    if not birth:
        warnings.append("dateNaissance")
    for key in ("nom", "prenom"):
        if not fields[key]:
            warnings.append(key)
    detected = [k for k in ("num", "nom", "prenom", "parent", "lieu", "date") if raw.get(k)]
    return {
        "fields": fields,
        "raw": raw,
        "warnings": warnings,
        "isCin": len(detected) >= 3,
    }
