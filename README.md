# YG Italy website

Landing page and staff/student portals for YG Italy, built with Next.js, TypeScript, Tailwind CSS and next-intl.
Product requirements are in `student_consultancy_platform_srs_v2_0.md`.

## Run it

```bash
npm install
cp .env.example .env.local
npm run local:start          # PostgreSQL and private file storage via Docker
npm run storage:key          # copy the result into SUPABASE_SECRET_KEY
npm run dev                  # http://localhost:3000
```

Fill in `NEXTAUTH_SECRET`, `MFA_ENCRYPTION_KEY` and `CRON_SECRET` in `.env.local` with `openssl rand -base64 32`.
Then create the first Super Admin. The command prints a link for setting a password:

```bash
node --env-file=.env.local scripts/create-super-admin.mjs you@example.com "Your Name"
```

Log in at `/en/login`. Without `RESEND_API_KEY`, development prints emails in the terminal instead of sending them.

## Checks

| Command | What it checks |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm run build` | Code quality and the production build |
| `npm test` | Unit tests, no services needed |
| `npm run db:test` | Database rules and row-level security (pgTAP) |
| `npm run test:db` | Login, links, two-step login and limits against real PostgreSQL |
| `npm run test:e2e` | A whole student case in the browser, English and Amharic, 360 px and desktop |

The last two build their own `yg_test_*` databases and never touch your local data.
`npm run db:reset` does erase your local data. For browser tests, run `npx playwright install --only-shell chromium` once.

## How the portals work

- `app/[locale]/(portal)` holds the pages: `/staff` (admins and employees, by permission) and `/student`.
- `actions/` changes data. Every action goes through `lib/actions.ts`, which checks login, two-step login, permission and input.
- `lib/queries/` reads data. `lib/db.ts` runs each request as a restricted PostgreSQL role, so row-level security has the last word.
- `/api/files/...` checks access, then redirects to a file link that works for 5 minutes.
- `POST /api/jobs/daily` with `Authorization: Bearer $CRON_SECRET` runs the daily jobs. It is safe to repeat.

Health check: `/api/health` returns `200 {"status":"ok","db":"ok"}` when PostgreSQL is reachable.
Cloudflare Workers: `npm run cf:build`, `npm run cf:preview`, `npm run cf:deploy:staging`.

## Before launch

- Fill in `lib/business-facts.ts`. While any fact is missing, the page shows marked placeholders and asks search engines not to index it.
- When the site gets its own domain, update `liveUrl` in `lib/site-config.ts` and the `NEXTAUTH_URL` secret.
- Confirm the contact details in `lib/site-config.ts`.
- Have the privacy policy and terms reviewed.
- Amharic: have a native speaker review `messages/am.json` and `messages/portal/am.json`, then add `"am"` to `publishedLocales` in `i18n/config.ts`. Until then, preview it at `/am` with `npm run dev`.
- In each environment, enable the restricted database login: `ALTER ROLE app_login LOGIN PASSWORD '...'`, and use it in `DATABASE_URL` or Hyperdrive.
- Schedule `POST /api/jobs/daily` once a day.
