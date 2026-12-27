# Samba Health on Railway: API + patient web + provider portal
# Build Flutter web + Vite provider, then serve both from the Node API.

FROM ghcr.io/cirruslabs/flutter:3.35.5 AS web
WORKDIR /src
COPY apps/patient ./apps/patient
WORKDIR /src/apps/patient
# Print source fingerprint so build logs prove whether source changed.
RUN echo "SOURCE HASH: $(find lib -type f -name '*.dart' | sort | xargs cat | md5sum)" \
  && echo "BUILD_VERSION: $(cat .build-version)" \
  && echo "BUILD_TIME: $(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  && flutter config --no-analytics \
  && flutter pub get \
  && echo "=== FLUTTER ANALYZE ===" \
  && flutter analyze --no-fatal-infos --no-fatal-warnings 2>&1 | tail -60 || true \
  && echo "=== FLUTTER BUILD WEB ===" \
  && flutter build web --release --no-web-resources-cdn --pwa-strategy=none \
  && cp web/_redirects build/web/_redirects \
  && cp web/_headers build/web/_headers \
  && echo "{\"builtAt\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"version\":\"$(cat .build-version)\"}" > build/web/build-info.json \
  && test -f build/web/main.dart.js \
  && test -f build/web/flutter_bootstrap.js \
  && test -f build/web/sw.js \
  && test -f build/web/boot.js \
  && test -f build/web/index.html \
  && test -d build/web/assets \
  && echo "Flutter web bundle OK: $(du -sh build/web | cut -f1)"

# The Flutter SDK image has no Node. Stamp the service worker in a Node stage
# instead of adding a second runtime to the SDK image.
FROM node:22-bookworm-slim AS web-stamp
WORKDIR /src
COPY --from=web /src/apps/patient/build/web ./build/web
COPY scripts/stamp-pwa.mjs ./scripts/stamp-pwa.mjs
RUN node scripts/stamp-pwa.mjs build/web \
  && test -f build/web/main.dart.js \
  && test -f build/web/sw.js \
  && ! grep -q '__CACHE_VERSION__' build/web/sw.js \
  && echo "PWA cache stamped"

FROM node:22-bookworm-slim AS provider
WORKDIR /src
COPY apps/provider-web/package.json apps/provider-web/package-lock.json ./
RUN npm ci
COPY apps/provider-web ./
# Bump when the hosted /provider bundle must rebuild (inbox blank, SPA crashes).
# 2026-10-21: force Railway rebuild — production still served index-CGaWdOVG.js
# with unbound useTranslation that blanked /provider/messages.
ARG PROVIDER_BUILD_STAMP=2026-12-27-photos-consent
ENV VITE_BASE=/provider/
ENV VITE_PROVIDER_BUILD_STAMP=$PROVIDER_BUILD_STAMP
RUN npm run build \
  && test -f dist/index.html \
  && test -d dist/assets \
  && echo "$PROVIDER_BUILD_STAMP" > dist/build-stamp.txt \
  && echo "Provider portal OK: stamp=$PROVIDER_BUILD_STAMP size=$(du -sh dist | cut -f1)"

FROM node:22-bookworm-slim
RUN groupadd -r samba && useradd -r -g samba -m samba
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV SAMBA_WEB_ROOT=/app/apps/patient/build/web
ENV SAMBA_PROVIDER_WEB_ROOT=/app/apps/provider-web/dist
ENV STORE_PATH=/data/store.json
ENV SEED_DEMO=false
ENV DEMO_CLINICIANS=false
ENV REQUIRE_VERIFIED=true

COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --omit=dev --no-audit --no-fund
# Copy every runtime module. The previous explicit list missed six imports
# (ai, access-reminders, availability, consent-liveness, lab-orders, referrals),
# so the image crashed at boot with ERR_MODULE_NOT_FOUND.
COPY backend/*.mjs ./backend/
RUN rm -f backend/*.test.mjs
COPY --from=web-stamp /src/build/web ./apps/patient/build/web
COPY --from=provider /src/dist ./apps/provider-web/dist

RUN mkdir -p /data && chown samba:samba /data \
  && test -f apps/patient/build/web/main.dart.js \
  && test -f apps/patient/build/web/index.html \
  && test -d apps/provider-web/dist \
  && test -f apps/provider-web/dist/index.html \
  && test -f apps/provider-web/dist/build-stamp.txt \
  && test -f backend/notify.mjs \
  && test -f backend/otp-guards.mjs \
  && test -f backend/store.mjs \
  && test -f backend/ai.mjs \
  && test -f backend/access-reminders.mjs \
  && test -f backend/availability.mjs \
  && test -f backend/consent-liveness.mjs \
  && test -f backend/lab-orders.mjs \
  && test -f backend/referrals.mjs \
  && test -f backend/config.mjs \
  && test -f backend/auth.mjs \
  && test -f backend/login-guard.mjs \
  && test -f backend/http-hardening.mjs \
  && test -f backend/idempotency.mjs \
  && test -f backend/mutation-tracker.mjs \
  && test -f backend/outbox.mjs \
  && test -f backend/pagination.mjs \
  && test -f backend/s3-media.mjs \
  && test -f backend/backup.mjs \
  && test -f backend/restore-store.mjs \
  && test -d backend/node_modules/mongodb \
  && for f in backend/*.mjs; do node --check "$f" || exit 1; done \
  && echo "Runtime modules and web bundle OK"
USER samba
EXPOSE 8080
CMD ["node", "backend/server.mjs"]
