export const siteConfig = {
  name: "YG Italy",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  telegram: { handle: "@YG_italy", url: "https://t.me/YG_italy" },
  phone: { display: "0912994117", url: "tel:+251912994117" },
} as const;
