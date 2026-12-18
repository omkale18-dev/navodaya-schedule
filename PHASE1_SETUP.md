# Phase 1: database and staff access

Status (2026-11-02): live schema and permissions configured in project
`kwgrfnouegrcvyeafyzt`. Administrator: `omkale422@gmail.com`.
Email confirmation and browser/cross-device persistence checks remain pending.

Eight timetable/access tables were created without sample records. The existing
`school_data` table was preserved. Public signup is disabled; email confirmation
remains required. Admin CRUD and staff read-only SQL tests passed inside rolled-back
transactions. Anonymous API reads were denied on all eight new tables.

The schema was bootstrapped through the dashboard using the equivalent of
`supabase/setup/fresh-school.sql`, not recorded by the migration CLI. Do NOT rerun
the original migrations on this initialized project. Reconcile migration history
before any future CLI push. The steps below are for a different, fresh project.
The app no longer reads or writes demo data when Supabase fails. Existing browser
demo records are not automatically copied into the real database.

## 1. Configuration

Set the four values shown in `.env.example` in `.env`, using the project's URL and
publishable (or legacy anon) key. Never put a service-role/secret key in a VITE variable.
Restart the dev server after changing these values.

## 2. Apply migrations

In the Supabase SQL editor, run these files in order on a new project:

1. `supabase/migrations/20260514033655_0a1a0d5c-8405-4212-a9ad-042c0661aff2.sql`
2. `supabase/migrations/20261102000000_staff_access.sql`

If the first migration is already applied, do not run it again. Apply only the new
access migration. Back up any existing database before schema changes.
The original migration includes old school seed records; these are NOT verified
current school data. Review them before real use. Do not launch the app between
the first migration and the access migration: the original policies allow public writes.

## 3. Provision accounts

Create accounts through Supabase Authentication > Users using Add user. Set a
strong initial password and distribute it privately. Disable public signups.
This version has no self-registration or in-app account administration; account
creation, password recovery and role changes are managed by the project owner.

Run in the SQL editor, replacing the email with the real account email:

```sql
insert into public.school_members (user_id, role)
select id, 'admin' from auth.users where email = 'administrator@school.example'
on conflict (user_id) do update set role = excluded.role;
```

Use `'staff'` instead of `'admin'` for a read-only account. Confirm one row was
affected. Accounts without membership have no school-data access. Membership
cannot be granted by the browser or by changing user metadata.

- Admin: manage records, import and generate; read all reports.
- Staff: dashboard, workload, timetables and export only.
- Anonymous/unassigned accounts: no school-data access.

To revoke access, delete the user's row from `public.school_members`. Database
policies check current membership on requests. Previously downloaded/exported
data cannot be revoked. Sign out on shared devices.

## 4. Run and verify

### Password recovery

Add `http://127.0.0.1:8081/reset-password` to Authentication > URL Configuration >
Redirect URLs. For a deployed app, add its exact HTTPS reset-page URL instead.
The app requests recovery links using its current origin; use the same host and
port as the allowed URL. No wildcard redirect is needed.

Open `/login` > Forgot password? to request a new recovery email. The email opens
`/reset-password`, where a verified Supabase session allows the account owner to
choose and confirm a password of at least 12 characters. After saving, the app
signs out locally. Expired links offer a new email request. Recovery links that
land on `/login` are also forwarded to the reset form.

Build, typecheck and signed-out/expired-link browser checks pass. A real email-link
password change must be completed privately by the account owner; it has not been
performed by the agent. Do not share passwords or recovery links in chat.

```powershell
npm run dev -- --host 127.0.0.1 --port 8081
```

1. Open `/login` and sign in as administrator.
2. Add a uniquely named test teacher, edit it, then refresh.
3. Confirm that same record exists in Supabase Table Editor.
4. Sign in on another browser/device and confirm the updated record appears.
5. Delete the test record and confirm deletion in Table Editor.
6. Sign in as staff: editing routes must redirect and direct API writes must fail.
7. Signed out/unassigned accounts must not read school records through the API.
8. Disconnect the network: a save must fail, never report a local/demo success.
9. Sign out: school views and cached records must no longer be visible.

Do not mark Phase 1 complete until these live checks pass. A build/typecheck does
not validate deployed SQL permissions or cross-device persistence.

Reference: https://supabase.com/docs/guides/database/postgres/row-level-security
