# App and data design

## Screens

| Screen | Design |
| --- | --- |
| Sign-in | VS Enterprises branding, username, password and a clear sign-in action. An unconfigured build opens a device-local preview instead. |
| Dashboard | Today’s attendance, work logs and advances in a dark green header. Camera, hard hat and rupee icons identify the three actions. Recent records follow below. |
| Attendance | Labour name, camera action, photo preview, location accuracy and save. Show the photo time and keep the photo available when retrying location. |
| Site work | One group per site. Add or remove up to two extra sites. Labour names accept commas or newlines. |
| Advance | Labour name, INR amount and optional notes. |
| Records | Newest saved entries first. Filter by workflow and open each entry to inspect its details. |

Use burnt orange for the lightning logo, primary actions and selected controls. The ivory app frame and forms use warm brown text, with a peach dashboard header. The mobile layout stacks actions and keeps navigation at the bottom. Fields use visible labels and the workflow icons are paired with text.

## Architecture

```mermaid
flowchart LR
  UI[React screens] --> device[Camera and foreground location]
  UI --> data[Record and session module]
  device --> Android[Capacitor Android plugins]
  device --> browser[Browser camera and location]
  data --> preview[IndexedDB preview]
  data --> auth[Supabase Auth]
  data --> rows[Supabase Postgres]
  data --> photos[Private Supabase Storage]
```

The Capacitor wrapper bundles the interface. The browser preview and Android share validation and screens. Device capture and record storage have separate modules so form logic remains independent of the platform.

The Manager APK and Vercel build use the manager and Super Admin sign-in. The Employee APK has a separate Android package and opens directly to check-in after employee sign-in. It reuses the attendance form, device queue, and record details. Supabase assigns each employee to a manager and supplies the employee's name. Manager navigation moves from the bottom on phones to the header on laptops.

The monthly view uses an employee list and calendar. A day with attendance counts once even when there are several check-ins or several sites. Work sites are combined with the site entered at check-in when a labour name matches a single employee. Work-only days are marked separately.

## Records

Each record has a client-generated UUID, manager ID, workflow type, activity timestamp, server save timestamp, and structured payload. The activity timestamp preserves the entry time when a record syncs later. Attendance also stores the camera’s creation time, falling back to the device time at photo handoff, and the geolocation measurement time. Coordinates are stored with device-reported accuracy. An advance amount is stored as integer paise.

Authentication uses an internal email alias derived from the manager’s username. The manager role lives in Auth app metadata. Row-level security scopes records to that role and the authenticated user ID. A private photo lives at `<manager-id>/<record-id>.jpg`. History opens it using a short-lived URL.

The app commits entries and pending photos to the manager’s device before attempting cloud sync. Uploads retry with increasing delays while the app is open. Photo upload precedes row insertion, and retries reuse the record ID and photo path. The database verifies that the photo exists in the manager’s private folder and validates each workflow.

Cloud history loads in 30-record pages from a manager-scoped index. The device caches the latest page and the latest dashboard totals. The server counts the full day in India time even when more records exist than the history page contains. Pending photos can be viewed from the device. After sync, opening a photo requires access to the private bucket.
