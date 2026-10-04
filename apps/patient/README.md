# Samba Health patient wallet

Flutter app for Android, iOS and **web**. One codebase, one shared API.

## Run web

```bash
flutter pub get
flutter run -d chrome --web-port 5174 --no-web-resources-cdn
```

Build for production (then served by `backend/server.mjs`):

```bash
flutter build web --release --no-web-resources-cdn
```

## Run mobile

```bash
flutter run
flutter build apk --release
```

## Connect to the same backend as the phone

Open **Profile → Shared API** and set your machine URL, for example `http://192.168.1.20:8080`.

Demo PIN: `123456`
