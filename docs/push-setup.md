# Patient app push notifications

The patient app registers a device push token after sign-in. The backend stores
the token at `POST /v1/patient/push-tokens` and removes it on sign-out. A token
refresh replaces the old token. Reminders and new-message notices can then use
the push gateway configured by `PUSH_GATEWAY_URL`.

Real delivery still needs a Firebase project, APNs/FCM credentials, and a
gateway outside this repository. The Dart registration flow is tested with a
fake registrar in `apps/patient/test/push_registration_test.dart`.

## 1. Create the Firebase apps

1. Create (or open) a Firebase project.
2. Add an Android app with package name `com.sambahealth.samba_health`.
3. Add an iOS app with bundle ID `com.sambahealth.sambaHealth`.
4. If web push is needed, add a Web app and create a Web Push certificate
   (VAPID key pair) in Firebase project settings.

The app initializes Firebase with explicit compile-time values, so you do not
need to commit `google-services.json` or `GoogleService-Info.plist`.

## 2. Build with the Firebase values

Pass these `--dart-define` values to `flutter run` or `flutter build`:

| Define | Where to find it |
| --- | --- |
| `FIREBASE_API_KEY` | Firebase app settings (`apiKey`) |
| `FIREBASE_APP_ID` | Firebase app settings (`appId`, for example `1:123:android:abc`) |
| `FIREBASE_MESSAGING_SENDER_ID` | Firebase Cloud Messaging settings (`senderId`) |
| `FIREBASE_PROJECT_ID` | Firebase project settings (`projectId`) |
| `FIREBASE_AUTH_DOMAIN` | Web only; optional for mobile |
| `FIREBASE_STORAGE_BUCKET` | Optional |
| `FIREBASE_IOS_BUNDLE_ID` | Defaults to `com.sambahealth.sambaHealth` |
| `FIREBASE_WEB_VAPID_KEY` | Web only; web push stays off when empty |

Example Android build:

```bash
cd apps/patient
flutter build apk --release \
  --dart-define=FIREBASE_API_KEY=... \
  --dart-define=FIREBASE_APP_ID=... \
  --dart-define=FIREBASE_MESSAGING_SENDER_ID=... \
  --dart-define=FIREBASE_PROJECT_ID=...
```

If the defines are missing, push stays disabled and sign-in still works.

## 3. Android

- `POST_NOTIFICATIONS` is declared in
  `apps/patient/android/app/src/main/AndroidManifest.xml`.
- Android 13 and newer asks the patient for notification permission when the
  app first requests a token.
- Set the API base URL on the Profile screen or in the build if needed.

## 4. iOS

- Open `apps/patient/ios/Runner.xcworkspace` in Xcode.
- Add the **Push Notifications** capability to the Runner target.
- Confirm **Background Modes > Remote notifications** is enabled. The
  `UIBackgroundModes` key is already in `Info.plist`.
- Upload an APNs authentication key (`.p8`) in Firebase project settings for
  the iOS app. The key needs the APNs environment that matches your build
  (sandbox for debug, production for release).

## 5. Backend gateway

Set these environment variables on the API server:

| Variable | Meaning |
| --- | --- |
| `PUSH_GATEWAY_URL` | URL that accepts `POST {token,title,body,data}` and sends the message through FCM/APNs |
| `PUSH_GATEWAY_TOKEN` | Optional bearer token sent to the gateway |

Without `PUSH_GATEWAY_URL`, reminders still fall back to SMS/email and no
device push is sent. The app stores tokens either way.

## 6. Verify on a real device

1. Build and install the app with the Firebase defines.
2. Sign in as a patient. Accept the notification permission prompt.
3. Check the token was stored:

   ```bash
   curl -s http://<api-host>/v1/patient/push-tokens \
     -H "Authorization: Bearer <patient-token>"
   ```

4. Create a confirmed appointment inside one of the doctor's enabled reminder
   stages, then run the reminder sweep (or wait for the 15-minute sweep).
5. Check the notification outbox/log shows a push delivery or gateway error.

Sign-out removes the token from the backend. Tests in this repository cover the
client lifecycle and backend token storage, not delivery on a real device.
