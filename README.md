# Elkheta Teachers Plans Dashboard

Standalone dashboard for tracking teachers' annual plans. It lives in its own GitHub repository and shares the existing Supabase project used by the Employee Exceptions dashboard. The applications use separate tables and separate access allowlists; employee-exception records are not queried or displayed here.

## Source data

The first four source fields are shown in the exact order below and are read-only in this dashboard:

1. `YEAR`
2. `Content`
3. `Branch`
4. `Name`

The subject card/filter is derived from the teacher code at the beginning of `Name`. `Content` is the plan status (`Old`, `New`, `Reshoot`, `Old + Re - Exp`). Year-only separator rows from the source are represented as section headers, not teacher records. The current seed contains 134 teacher records.

## Follow-up fields

- `lesson_number`: whole number only (the lesson reached on the system).
- `data_available`: Yes / No / not entered yet.
- `teacher_approved`: Yes / No / not entered yet.

Changes are saved directly in Supabase and broadcast to signed-in staff browsers through Realtime.

## Supabase separation

This dashboard reuses the same Supabase project as the Employee Exceptions application, but it has a separate data boundary:

- This dashboard reads and updates only `public.teachers_plans`.
- Its access allowlist is `public.teachers_plans_staff`.
- Employee Exceptions continues to use its existing tables and `public.employee_app_members` access list.
- RLS policies on `teachers_plans` require an authenticated email in `teachers_plans_staff`; the four source columns are read-only and only the three follow-up columns can be updated.
- Anonymous access is revoked on the teachers-plans data. No policy on this table grants access to employee exception records, and this dashboard does not query those tables.

The shared Auth service means staff may use their existing Supabase Auth email/password, but this dashboard deliberately uses an in-memory, non-persistent session with a unique auth storage key. It never restores the Employee Exceptions dashboard's saved browser session and asks staff to sign in again when this page is reloaded. They cannot see this dashboard's data until their email is independently added to `teachers_plans_staff`.

## Setup / staff access

The live Supabase database and all 134 teacher rows have already been prepared. The browser configuration is in `config.js` and contains only the project's public publishable key (never a secret/service-role key).

After creating or confirming a staff account under Supabase Authentication → Users, add its work email to the teacher-dashboard allowlist in SQL Editor:

```sql
insert into public.teachers_plans_staff (email) values ('staff@example.com')
on conflict (email) do update set active = true;
```

To revoke access, set `active = false` for that email. This does not affect access to the Employee Exceptions dashboard.

## GitHub Pages

The included `.github/workflows/pages.yml` deploys the repository to GitHub Pages on every push to `main`. In repository Settings → Pages, select GitHub Actions as the deployment source if it is not already selected.
