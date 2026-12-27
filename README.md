# YG Italy website

Landing page for YG Italy, built with Next.js, TypeScript, Tailwind CSS and next-intl.
Product requirements are in `student_consultancy_platform_srs_v2_0.md`.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Before launch

- Fill in `lib/business-facts.ts`. While any fact is missing, the page shows marked placeholders and asks search engines not to index it.
- Set `NEXT_PUBLIC_SITE_URL` to the public address when building.
- Confirm the contact details in `lib/site-config.ts`.
- Have the privacy policy and terms reviewed.
- Amharic: have a native speaker review `messages/am.json`, then add `"am"` to `publishedLocales` in `i18n/config.ts`. Until then, preview it at `/am` with `npm run dev`.
