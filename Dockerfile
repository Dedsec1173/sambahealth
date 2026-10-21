# Samba Health on Railway: API + patient web + provider portal
# Build Flutter web + Vite provider, then serve both from the Node API.

FROM ghcr.io/cirruslabs/flutter:3.35.5 AS web
WORKDIR /src
COPY apps/patient ./apps/patient
WORKDIR /src/apps/patient
RUN flutter config --no-analytics \
  && flutter pub get \
  && flutter build web --release --no-web-resources-cdn --pwa-strategy=none \
  && cp web/_redirects build/web/_redirects \
  && cp web/_headers build/web/_headers \
  && test -f build/web/main.dart.js \
  && test -f build/web/flutter_bootstrap.js \
  && test -f build/web/index.html \
  && test -d build/web/assets \
  && echo "Flutter web bundle OK: $(du -sh build/web | cut -f1)"

FROM node:22-bookworm-slim AS provider
WORKDIR /src
COPY apps/provider-web/package.json apps/provider-web/package-lock.json ./
RUN npm ci
COPY apps/provider-web ./
# Bump when the hosted /provider bundle must rebuild (inbox blank, SPA crashes).
# 2026-10-21: force Railway rebuild — production still served index-CGaWdOVG.js
# with unbound useTranslation that blanked /provider/messages.
ARG PROVIDER_BUILD_STAMP=2026-10-21-messages-live
ENV VITE_BASE=/provider/
ENV VITE_PROVIDER_BUILD_STAMP=$PROVIDER_BUILD_STAMP
RUN npm run build \
  && test -f dist/index.html \
  && test -d dist/assets \
  && echo "$PROVIDER_BUILD_STAMP" > dist/build-stamp.txt \
  && echo "Provider portal OK: stamp=$PROVIDER_BUILD_STAMP size=$(du -sh dist | cut -f1)"

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV SAMBA_WEB_ROOT=/app/apps/patient/build/web
ENV SAMBA_PROVIDER_WEB_ROOT=/app/apps/provider-web/dist
ENV STORE_PATH=/data/store.json
ENV SEED_DEMO=false

COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --omit=dev --no-audit --no-fund
COPY backend/server.mjs backend/store.mjs backend/notify.mjs backend/otp-guards.mjs \
  backend/availability.mjs backend/ai.mjs ./backend/
COPY --from=web /src/apps/patient/build/web ./apps/patient/build/web
COPY --from=provider /src/dist ./apps/provider-web/dist

RUN mkdir -p /data \
  && test -f apps/patient/build/web/main.dart.js \
  && test -f apps/patient/build/web/index.html \
  && test -d apps/provider-web/dist \
  && test -f apps/provider-web/dist/index.html \
  && test -f apps/provider-web/dist/build-stamp.txt \
  && test -f backend/notify.mjs \
  && test -f backend/otp-guards.mjs \
  && test -f backend/store.mjs \
  && test -f backend/availability.mjs \
  && test -f backend/ai.mjs \
  && test -d backend/node_modules/mongodb \
  && node --check backend/server.mjs \
  && node --check backend/store.mjs \
  && node --check backend/availability.mjs \
  && node --check backend/ai.mjs \
  && echo "Runtime web bundle OK"
EXPOSE 8080
CMD ["node", "backend/server.mjs"]
