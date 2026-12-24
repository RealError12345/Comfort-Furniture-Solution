# Building the Android app (Capacitor)

The web app already contains the app-shell support: Back button, PDF/Excel/CSV save + share sheet,
print replaced by share, and native location. Do these steps once on a computer with Android Studio and **Node.js 24 or newer** (required by Capacitor 9; check with `node -v`).

```bash
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android      # opens Android Studio -> Build > Build APK(s)
```

## 1. Location permission (needed for Attendance)
After `npx cap add android`, open `android/app/src/main/AndroidManifest.xml` and add inside `<manifest>`
(next to the existing INTERNET permission):

```xml
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-feature android:name="android.hardware.location.gps" />
```
The app asks the user for permission the first time attendance is used.

## 2. Supabase edge functions (add / delete staff, reset password)
The app's web address inside the APK is `https://localhost`. If `ALLOWED_ORIGIN` is set to only your website,
these calls are blocked. Either remove the restriction (the functions still require an Admin login):

```bash
supabase secrets unset ALLOWED_ORIGIN
```
or allow several addresses (the functions then accept any origin and rely on the Admin login):

```bash
supabase secrets set ALLOWED_ORIGIN="https://your-site.vercel.app,https://localhost,capacitor://localhost"
supabase functions deploy admin-create-staff admin-reset-password admin-delete-staff
```

## 3. After changing the web code
`npm run build && npx cap sync android`, then rebuild the APK.
