# Product requirements

## Purpose

Give five VS Enterprises managers an Android app to document crews performing new home electricity connection work. Each manager uses their own username and password and can review the entries saved from their account.

## First release

| Workflow | Requirements |
| --- | --- |
| Manager sign-in | Five named accounts with unique usernames and passwords. A manager can sign in and out. The app restores an authenticated session. |
| Attendance | Enter one labour name and take a live photo. Use the camera’s creation time when available or the device time when the camera returns. Request a fresh foreground location and show coordinates with accuracy. Require the photo and location before saving. |
| Site work | Capture labour names, lineman, site, work and description. The first site is required. Up to two optional sites can be added or removed. A blank extra site can be skipped. A partially filled site requires completion or removal. |
| Advances | Record one labour name, the amount paid in Indian rupees and optional notes. Require a positive amount and allow up to two decimal places. |
| Records | Show today's totals, recent entries, and filterable history. Managers can open each entry and view its details, including attendance evidence. Display times in IST. |

## Product decisions for review

- An employee signs in to the employee APK with an individual account and checks in under their assigned name. Managers can still record attendance on behalf of a labourer using the manager APK.
- Managers can see all employee and manager-marked attendance. Their individual work logs and advances are private to their manager account. Monthly attendance combines check-in sites with work sites for an unambiguously named employee.
- Monthly totals count each IST date with at least one check-in as one present day. Dates with site work alone are marked separately. Employees see only their own check-ins.
- Super Admins create manager and employee accounts and reset sign-in details. Signed-in users can also change their own username and password.
- Labour, lineman and site names are entered as text. Labour names in a work entry can be split by commas or newlines.
- Advances represent cash already paid and are recorded at face value. Entries are available for review after saving.
- A second or third site belongs to the same work log, so the dashboard counts that work log once. Attendance counts saved check-ins, including repeat check-ins.
- A signed-in manager can save on the device when the connection drops. The app syncs while open when a connection becomes available. First sign-in and fetching uncached history require a connection.

## Acceptance criteria

1. Each manager signs in with their own username and password. Authenticated users without manager access cannot read or write field records.
2. An attendance record remains unsaved until it has a labour name, a fresh camera photo and a location. Denied location access shows a retry. The record displays the photo capture time and coordinates when opened again.
3. A work log saves with one, two or three complete sites. Empty extra sites may be skipped, and incomplete started sites show which site needs attention.
4. An advance records a positive INR amount and displays the same amount in history. A zero value or excess decimal places produces a validation message.
5. History survives an app restart. One manager cannot open another manager’s records or photos.
