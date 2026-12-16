# ---- build the frontend ----
FROM node:22-alpine AS web-build
WORKDIR /build
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/editor/package.json packages/editor/package.json
COPY scripts/patch-blocksuite-dist.mjs scripts/patch-blocksuite-dist.mjs
COPY apps/web/vite-plugins apps/web/vite-plugins
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
COPY packages packages
RUN pnpm --filter @custom-notes/web build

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

COPY --from=web-build /build/apps/web/dist ./apps/web/dist

EXPOSE 9777
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:9777/api/health')"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "9777"]
