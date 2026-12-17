# Implementation and rollout

## Current build

The React interface, Android wrapper, device-local preview, Supabase record module, database migrations and manager provisioning script are in this repository. The VS Enterprises project is configured in the local build, its migrations have been applied, and the five manager accounts have been provisioned. The steps below cover setup in a new project.

## Connect Supabase

1. Apply the migrations in numerical order. The [migration folder](../supabase/migrations/) contains the records and photo setup, workflow validation, history indexing, employee attendance, and assigned-manager photo access.
2. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` using the project URL and publishable client key. Vite embeds client configuration in the build.
3. Run `npm run managers:prepare` to create the initial credential sheet at `.local/manager-credentials.json`. Repeating this command preserves the generated passwords. Usernames are `manager01` through `manager05`.
4. In an operator terminal with `SUPABASE_URL` and `SUPABASE_SERVER_KEY` set, run `npm run managers:provision`. The server key belongs in the operator environment. Each provisioned account receives the manager role. The command keeps existing manager passwords intact and rejects non-manager accounts occupying the intended usernames.
5. Rebuild the app with `npm run android:sync`, then run the Android build command in the README. For distribution, sign the release with the company’s Android signing key. Share each manager’s password directly with that manager.

Keep the local credential sheet private and preserve an authorized copy. The internal email aliases support username-based sign-in. Password resets are handled by an operator through Supabase.

## Add an employee

In the operator terminal with `SUPABASE_URL` and `SUPABASE_SERVER_KEY` set, run `npm run employees:provision -- employee02 "Employee Full Name" manager01`. The command creates an account assigned to the named manager and writes its initial credentials to `.local/employees/employee02.json`. Share the username, password and employee APK privately with that employee.

Supabase uses the employee's assigned manager and name from Auth app metadata. Employees can submit and read their own attendance. Managers can view all synced attendance and its photos. Work-log details and advances stay with the manager who recorded them. The monthly calendar can also show site names from work logs when the labour name matches a unique employee account.

## Manage accounts

Sign in on the manager website or APK using a Super Admin account. **Accounts** lets you add a manager, add an employee assigned to a manager, or change an existing username or password. Account changes require current Super Admin password confirmation. Anyone signed in can change their own sign-in details in **Account settings**. The username changes independently of the account ID and therefore keeps that account's records and assignments.

In a new Supabase project, bootstrap the first Super Admin using the Auth Admin API in an operator environment. Create a confirmed account with an alias in the `@managers.vsenterprises.invalid` domain and trusted app metadata `{"vs_admin": true}`. Set a private initial password. Admin resets end the target account's refresh sessions. Existing access tokens expire on the project's Auth token schedule.

## Device and backend checks before rollout

- Install the APK on a phone. Take a photo, approve precise location, save attendance, close and reopen the app, and view the evidence. Repeat with denied location access and then retry.
- Try one, two and three sites, including a partially filled optional site. Record an INR advance and verify the amount in history.
- Sign in with two managers. Confirm that each account sees its own entries and that a photo link expires. Test an unauthenticated read and an authenticated account without the manager role.
- While signed in, disconnect the device, save each type of record and reopen it. Reconnect and verify that each queued record syncs once. Preview data stays on the preview device.
- Confirm the company’s retention and deletion procedures for photos, locations and wage advance records before live use.

## References

- [Capacitor Android environment setup](https://capacitorjs.com/docs/v8/getting-started/environment-setup)
- [Capacitor camera](https://capacitorjs.com/docs/v8/apis/camera)
- [Capacitor geolocation](https://capacitorjs.com/docs/v8/apis/geolocation)
- [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)
