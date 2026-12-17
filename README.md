# VS Enterprises field operations

VS Enterprises provides new home electricity connections. This internal Android app lets managers record field attendance, crew work by site and cash advances.

## Run the preview

1. Use Node.js 22 or later. Run `npm ci` and `npm run dev:demo`.
2. Open the Vite URL and select **Open preview**. Camera and location require browser permissions.
3. Review saved entries under **Records**. Preview entries remain in this device’s app or browser storage.

## Deploy the web app to Vercel

1. Import this GitHub repository into Vercel and use `main` for production.
2. Use the Vite framework preset, the repository root, `npm run build`, and the `dist` output directory. [Vercel’s Vite guide](https://vercel.com/docs/frameworks/frontend/vite)
3. Set `VITE_SUPABASE_URL` to the Supabase project URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to its publishable client key. Select Production and include Preview if you want preview deployments connected to Supabase. Keep database passwords and server keys in your private operator environment. [Vercel’s environment variable guide](https://vercel.com/docs/environment-variables)
4. Deploy, then open the generated URL and sign in with a manager account. Redeploy after changing either build variable.

## Build Android

Install JDK 21 and Android SDK 36. Set `JAVA_HOME` and `ANDROID_HOME` to their installation paths.

```powershell
npm run android:sync
Push-Location android
.\gradlew.bat assembleDebug
Pop-Location
```

The APK builds to `android/app/build/outputs/apk/debug/app-debug.apk`. Android 7 and later can install the debug build. The release setup is in the [implementation guide](docs/implementation.md).

The default build installs as **VS Enterprises Manager**. To build **VS Enterprises Employee**, run `npm run android:sync:employee` and then `.\gradlew.bat assembleDebug -PvsEmployee` from the `android` directory. Copy each APK before building the next edition because both builds use the same output path.

To build the device-local demo, run `npm run android:sync:demo` and then run `.\gradlew.bat assembleDebug -PvsDemo` from the `android` directory. The output uses the same APK path. It installs as **VS Enterprises Demo**, with a separate app identifier and local records.

## Employee check-in

Employees sign in with their individual account, open **Check in**, enter their site, take a live photo, allow location access, then tap **Save attendance**. The app fills in their name and records photo time and GPS. A pending check-in stays on their device and syncs when the connection returns while the app is open.

Managers open **Records → Attendance** for the team’s synced check-ins or **Monthly** for an employee’s calendar, present days, and sites. Work logs and advances are entered through the manager workspace. The Super Admin uses the manager app or website to add accounts and reset their sign-in details.

## Documentation

- [Product requirements](docs/prd.md)
- [App and data design](docs/design.md)
- [Implementation and rollout](docs/implementation.md)
