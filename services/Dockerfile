# Ledger Python Backend (`ledger-services`) — Production Container
# Works on Render, Railway, Fly.io, and Google Cloud Run.

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    PORT=8000

# Install host Tesseract OCR binary for ServerScannerAdapter (pytesseract)
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python runtime dependencies first for better layer caching
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r /app/requirements.txt

# Copy only the backend package (no tests or dev artifacts)
COPY ledger_services /app/ledger_services

# Run as a non-root user for container security
RUN useradd --create-home --shell /bin/bash appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

CMD ["sh", "-c", "uvicorn ledger_services.api.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
