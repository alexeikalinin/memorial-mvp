FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y \
    gcc \
    age \
    postgresql-client \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .

RUN mkdir -p uploads

# См. backend/Dockerfile — встроенный Qdrant для RAG в одном контейнере
ENV QDRANT_LOCAL_PATH=/data/qdrant_storage
RUN mkdir -p /data/qdrant_storage

EXPOSE 8000
ENV PORT=8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
