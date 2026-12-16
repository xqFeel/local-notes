# ---- build the frontend ----
FROM node:22-alpine AS web-build
WORKDIR /build/web
COPY web/package.json web/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm run build

# ---- runtime ----
FROM python:3.12-slim
WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    NOTES_HOST=0.0.0.0 \
    NOTES_PORT=9777 \
    NOTES_VAULT=/data/vault \
    NOTES_APP_DIR=/data/.notes \
    NOTES_INDEX_DB=/data/.notes/index/notes.db \
    NOTES_THEMES_DIR=/data/.notes/themes

COPY server/ ./server/
RUN pip install --no-cache-dir ./server

COPY --from=web-build /build/web/dist ./web/dist

EXPOSE 9777
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:9777/api/health')"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "9777"]
