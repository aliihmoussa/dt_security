# ── Stage 1: Build React frontend ─────────────────────────────────────────────
FROM node:20-slim AS frontend

WORKDIR /build
COPY src/dashboard/frontend/package*.json ./
RUN npm ci --silent
COPY src/dashboard/frontend/ ./
RUN npm run build

# ── Stage 2: Python application ───────────────────────────────────────────────
FROM python:3.10-slim AS app

WORKDIR /app

# libgomp1 is required by TensorFlow and XGBoost for OpenMP support
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies before copying source so this layer is cached
# unless requirements.txt changes (avoids re-downloading 2 GB on every code edit)
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --default-timeout=120 --retries 10 -r requirements.txt

# Copy project source (models/ and data/raw excluded via .dockerignore)
COPY . .

# Place the React build where Flask expects it
COPY --from=frontend /build/dist/ src/dashboard/frontend/dist/

EXPOSE 5050

CMD ["python", "scripts/start_dashboard.py"]
