# Samba Health on Railway: API + patient web
# Build Flutter web, then serve it from the Node API.

FROM ghcr.io/cirruslabs/flutter:3.35.5 AS web
WORKDIR /src
COPY apps/patient ./apps/patient
WORKDIR /src/apps/patient
RUN flutter config --no-analytics \
  && flutter pub get \
  && flutter build web --release --no-web-resources-cdn \
  && cp web/_redirects build/web/_redirects \
  && cp web/_headers build/web/_headers || true

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV SAMBA_WEB_ROOT=/app/apps/patient/build/web
ENV STORE_PATH=/data/store.json
ENV SEED_DEMO=false

COPY backend/package.json ./backend/package.json
COPY backend/server.mjs ./backend/server.mjs
COPY --from=web /src/apps/patient/build/web ./apps/patient/build/web

RUN mkdir -p /data

EXPOSE 8080
CMD ["node", "backend/server.mjs"]
