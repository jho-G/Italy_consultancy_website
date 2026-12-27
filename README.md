# YG Italy website

Landing page for YG Italy, built with Next.js, TypeScript, Tailwind CSS and next-intl.
Product requirements are in `student_consultancy_platform_srs_v2_0.md`.

## Run it

```bash
npm install
cp .env.example .env.local   # local DB defaults to port 54332
npm run db:start             # starts local PostgreSQL via Docker (database only)
npm run dev                  # http://localhost:3000
```

Health check: `http://localhost:3000/api/health` returns `200 {"status":"ok","db":"ok"}` when PostgreSQL is reachable.

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run cf:build`.
Database: `npm run db:start`, `npm run db:stop`, `npm run db:reset`, `npm run db:test` (pgTAP).
Cloudflare Workers: `npm run cf:preview` (local Worker preview), `npm run cf:deploy:staging` (after Part 2 cloud setup).

## Before launch

- Fill in `lib/business-facts.ts`. While any fact is missing, the page shows marked placeholders and asks search engines not to index it.
- Set `NEXT_PUBLIC_SITE_URL` to the public address when building.
- Confirm the contact details in `lib/site-config.ts`.
- Have the privacy policy and terms reviewed.
- Amharic: have a native speaker review `messages/am.json`, then add `"am"` to `publishedLocales` in `i18n/config.ts`. Until then, preview it at `/am` with `npm run dev`.
