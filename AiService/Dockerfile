# Service IA (FastAPI, port 8000) : agent LangGraph, rapport Gemini, appel vocal, OCR de la CIN.
#   docker build -t hospital-ai .                         -> avec OCR (YOLO + PaddleOCR, image lourde)
#   docker build -t hospital-ai --build-arg WITH_OCR=false .  -> sans OCR (chat, voix, rapport uniquement)
FROM python:3.12-slim

ARG WITH_OCR=true
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HOME=/home/app \
    OCR_DIR=/app/ocr \
    PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True

# Bibliothèques système utilisées par OpenCV / Paddle.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 curl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt requirements-ocr.txt ./
RUN pip install -r requirements.txt
# torch CPU (évite ~2 Go de bibliothèques CUDA inutiles), puis YOLO + PaddleOCR.
RUN if [ "$WITH_OCR" = "true" ]; then \
      pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu \
   && pip install -r requirements-ocr.txt ; \
    fi

COPY app ./app
COPY ocr ./ocr

# Utilisateur non root ; ~/.paddlex reçoit les modèles PaddleOCR téléchargés au premier lancement (volume).
RUN useradd --system --uid 1001 --create-home --home-dir /home/app app \
 && mkdir -p /home/app/.paddlex /home/app/.config \
 && chown -R app:app /home/app /app
USER app

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD curl -fsS http://localhost:8000/health || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
