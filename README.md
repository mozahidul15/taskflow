# TaskFlow — Employee Task Management System

A responsive task management web app built with HTML, CSS, Vanilla JavaScript and Supabase.

## Included features

### Admin
- Overview dashboard and task statistics
- Create tasks and assign one task to multiple employees
- Set start date, deadline and priority
- View team directory and approve pending employee accounts
- Review employee submissions and approve/request revision
- View uploaded proof through short-lived signed URLs

### Employee
- Register and wait for admin approval
- View only assigned tasks
- Submit work notes, upload proof files, or both
- Submission enters review; task is completed only after admin approval

## Tech stack
- HTML5, CSS3, Vanilla JavaScript
- Supabase Auth
- Supabase PostgreSQL + Row Level Security
- Supabase private Storage bucket

## Setup

### 1. Create a Supabase project
Create a project at https://supabase.com.

### 2. Create the database
Open **SQL Editor** in Supabase, paste the full contents of `supabase/schema.sql`, and run it.

### 3. Configure the frontend
Open `assets/app.js` and replace:

```js
const CONFIG = {
  SUPABASE_URL: "YOUR_SUPABASE_PROJECT_URL",
  SUPABASE_ANON_KEY: "YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY",
  STORAGE_BUCKET: "task-proofs"
};
```

Use your Project URL and publishable/anon key from Supabase Project Settings → API. These are intended for browser use when RLS is correctly enabled. **Never put a service-role key in frontend code.**

### 4. Configure Auth
In Supabase → Authentication → URL Configuration:
- Set Site URL to your deployed website URL.
- Add local development and production URLs to Redirect URLs if needed.

For the easiest first test, you can disable email confirmation in Authentication → Providers → Email. If email confirmation is enabled, users must confirm their email before signing in.

### 5. Create the first Admin
1. Register your own account in TaskFlow.
2. In Supabase → Authentication → Users, copy your user UUID.
3. Run this in SQL Editor, replacing the UUID:

```sql
update public.profiles
set role = 'admin', status = 'active'
where id = 'YOUR-AUTH-USER-UUID';
```

4. Sign out and sign back in. Your account will open the Admin Dashboard.

All other registrations automatically receive the `employee` role and `pending` status. Admin approves them from Employees.

### 6. Run locally
Because Supabase Auth and browser modules work best over HTTP, use VS Code Live Server or another local static server. Do not open `index.html` directly as a `file://` URL.

### 7. Deploy
Upload the project files to Netlify, Vercel, GitHub Pages (static hosting), or your own web server. Update Supabase Site URL and Redirect URLs to the live domain.

## Workflow
1. Employee registers → profile is created as `employee / pending`.
2. Admin approves employee access.
3. Admin creates a task and selects one or more active employees.
4. Each employee has an individual assignment status for the shared task.
5. Employee submits a text update and/or proof file.
6. Assignment becomes `submitted`.
7. Admin reviews the submission and approves it or requests revision.
8. Approved assignment is marked `approved`.

## Notes and production hardening
- The Storage bucket is private; proof links are generated as 60-second signed URLs.
- RLS policies restrict employees to their own assignments and submissions.
- Admin role must be granted manually for the first account.
- Before production, test RLS with at least one admin and two employee accounts.
- Add email notifications, audit logs, task editing/deletion UI, pagination, and automated backups if required.
- For a public production deployment, consider adding CAPTCHA/rate limits and a custom email confirmation template.
