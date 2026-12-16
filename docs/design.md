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

Use forest green for the app frame, light green for selected controls and light neutral surfaces for forms. The mobile layout stacks actions and keeps navigation at the bottom. Fields use visible labels and the workflow icons are paired with text.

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

## Records

Each record has a client-generated UUID, manager ID, workflow type, saved timestamp and structured payload. The timestamp on cloud records comes from Postgres. Attendance also stores the camera’s creation time, falling back to the device time at photo handoff, and the geolocation measurement time. Coordinates are stored with device-reported accuracy. An advance amount is stored as integer paise.

Authentication uses an internal email alias derived from the manager’s username. The manager role lives in Auth app metadata. Row-level security scopes records to that role and the authenticated user ID. A private photo lives at `<manager-id>/<record-id>.jpg`. History opens it using a short-lived URL.

Photo upload precedes attendance row insertion. The database checks that the photo exists in the manager’s private folder and validates the fields for each workflow. If a save fails, the form keeps the submitted values and photo together for retry. A retry uses the same record ID so an interrupted response does not create duplicates. If a manager abandons the form after a photo upload and before its row saves, the private project bucket can contain an unreferenced photo. Review those objects as part of backend maintenance.
