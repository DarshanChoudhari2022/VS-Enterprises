# VS Enterprises field operations

VS Enterprises provides new home electricity connections. This internal Android app lets managers record field attendance, crew work by site and cash advances.

## Run the preview

1. Use Node.js 22 or later. Run `npm ci` and `npm run dev`.
2. Open the Vite URL and select **Open preview**. Camera and location require browser permissions.
3. Review saved entries under **Records**. Preview entries remain in this device’s app or browser storage.

## Build Android

Install JDK 21 and Android SDK 36. Set `JAVA_HOME` and `ANDROID_HOME` to their installation paths.

```powershell
npm run android:sync
Push-Location android
.\gradlew.bat assembleDebug
Pop-Location
```

The APK builds to `android/app/build/outputs/apk/debug/app-debug.apk`. Android 7 and later can install the debug build. The release setup is in the [implementation guide](docs/implementation.md).

## Documentation

- [Product requirements](docs/prd.md)
- [App and data design](docs/design.md)
- [Implementation and rollout](docs/implementation.md)
