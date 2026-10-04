# Samba Health patient wallet

Flutter app for Android, iOS and **web**. One codebase, one shared Railway API.

## Run web

```bash
flutter pub get
flutter run -d chrome --web-port 5174 --no-web-resources-cdn --dart-define=SAMBA_API=http://localhost:8080
```

Build for production (then served by Railway / `backend/server.mjs`):

```bash
flutter build web --release --no-web-resources-cdn
```

## Run mobile

```bash
flutter run --dart-define=SAMBA_API=https://YOUR-APP.up.railway.app
flutter build apk --release --dart-define=SAMBA_API=https://YOUR-APP.up.railway.app
```

## Connect phone and web to the same wallet

1. Deploy the repo on Railway (root Dockerfile).
2. Register once (web or phone) with phone + 6-digit PIN.
3. Sign in on the other device with the same credentials.

Or after install, open **Profile → Shared API** and paste the Railway URL (`https://YOUR-APP.up.railway.app`).

No demo login. Every wallet starts empty until you register.
