# Samba Health

Patient wallet (Flutter mobile + web) and provider portal, sharing one Railway backend.

## Architecture

| Surface | How it runs |
| --- | --- |
| Patient mobile | Flutter APK / iOS, talks to Railway API |
| Patient web | Same Flutter app, served by Railway at `/` |
| Doctor / clinic portal | React app at `/provider` on the same Railway service |
| Shared API | Node `backend/server.mjs` on Railway |

Real registration + PIN sign-in. No demo login button.

## Deploy on Railway (recommended)

1. Push this repo to GitHub.
2. Railway → **New Project → Deploy from GitHub**.
3. Root Dockerfile builds Flutter web and starts the API.
4. Add a **volume** mounted at `/data` (store path is `/data/store.json`).
5. Set variables:

| Variable | Value |
| --- | --- |
| `SEED_DEMO` | `false` |
| `PIN_PEPPER` | a long random secret |
| `PORT` | `8080` (Railway usually injects this) |

6. After deploy, open the Railway public URL (patient wallet).
7. Doctors open `https://YOUR-APP.up.railway.app/provider` and create a deep clinician profile (or seed login `nkomo` / PIN `123456`).
8. Patient registers a wallet, grants Access to a Doctor, then the clinician links that phone + share code to open a care relationship.

### Point the mobile app at Railway

```bash
cd apps/patient
flutter build apk --release --dart-define=SAMBA_API=https://YOUR-APP.up.railway.app
```

Or after install, open **Profile → Shared API** and paste the Railway URL.

## Local development

```bash
# API
cd backend
SEED_DEMO=false STORE_PATH=./store.json node server.mjs

# Patient web (same codebase)
cd apps/patient
flutter run -d chrome --web-port 5174 --dart-define=SAMBA_API=http://localhost:8080
```

## Auth flow

1. Register: full name + phone + PIN → server stores hashed PIN + wallet
2. Sign in: phone + PIN → bearer token
3. Wallet / consent / companion require that token
4. Mobile and web stay in sync through the same Railway store

## Provider portal

Live on Railway at `/provider`.

Local:

```bash
cd apps/provider-web
npm install
npm run dev
```

Clinic demo logins: `nkomo` / `deido` / `bonanjo` / `admin`, PIN `123456`.
