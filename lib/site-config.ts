/** Used for canonical links and social previews. Change it here when the site gets its own domain. */
const liveUrl = "https://italy-consultancy-website.yohanneshailegiorgis0.workers.dev";

export const siteConfig = {
  name: "YG Italy",
  url: process.env.NEXT_PUBLIC_SITE_URL || (process.env.NODE_ENV === "production" ? liveUrl : "http://localhost:3000"),
  telegram: { handle: "@YG_italy", url: "https://t.me/YG_italy" },
  phone: { display: "0912994117", url: "tel:+251912994117" },
} as const;
