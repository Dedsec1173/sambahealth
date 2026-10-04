# Samba Health

Patient wallet (Flutter mobile + web) and provider portal, sharing one API.

## Apps

| Surface | Path | How it runs |
| --- | --- | --- |
| Patient mobile | `apps/patient` | Flutter Android / iOS |
| Patient web | `apps/patient` same codebase | Flutter web |
| Provider web | `apps/provider-web` | Vite React |
| Shared API | `backend` | Node on port `8080` |

Mobile and web use the **same** wallet through `backend/store.json`.
Change the API URL in **Profile → Shared API** on either client so both point to the same machine.

## Quick start

### 1. Start the API

```bash
cd backend
node server.mjs
```

API: `http://localhost:8080`

### 2. Patient web (exact same app)

Dev mode (Chrome):

```bash
cd apps/patient
flutter run -d chrome --web-port 5174 --no-web-resources-cdn
```

Or build once and let the API serve the web app:

```bash
cd apps/patient
flutter build web --release --no-web-resources-cdn
cd ../../backend
node server.mjs
```

Then open `http://localhost:8080`

### 3. Patient mobile

```bash
cd apps/patient
flutter run
# or
flutter build apk --release
```

On a physical phone, set **Profile → Shared API** to your PC LAN IP, for example:

`http://192.168.1.20:8080`

Emulator default is `http://10.0.2.2:8080`.

### 4. Provider portal

```bash
cd apps/provider-web
npm install
npm run dev
```

## Connecting mobile and web

1. Keep `backend/server.mjs` running on one machine.
2. Open patient web in Chrome.
3. Install / run the APK on the phone.
4. On both clients, open **Profile → Shared API** and set the same URL.
5. Pull to refresh the wallet: consents, records and logs stay in sync.

## Deploy patient web on Netlify

1. Push this repo to GitHub.
2. In Netlify: **Add new site → Import from Git** → pick `ehealth`.
3. Build settings are already in `netlify.toml`:
   - Build command: `bash scripts/netlify-build.sh`
   - Publish directory: `apps/patient/build/web`
4. In Netlify → **Site settings → Environment variables**, add:

| Key | Value |
| --- | --- |
| `SAMBA_API` | Your public API base URL, e.g. `https://your-api.onrender.com` |

5. Deploy. Open the Netlify URL and sign in with PIN `123456`.
6. If the API URL was not set at build time, open **Profile → Shared API** and paste it.

The Node API is **not** hosted by Netlify static hosting. Run `backend/server.mjs` on a free host (Render, Railway, Fly.io, etc.) and point `SAMBA_API` at it. CORS is already open (`*`).

SPA routing uses `apps/patient/web/_redirects` (`/* → /index.html 200`).

