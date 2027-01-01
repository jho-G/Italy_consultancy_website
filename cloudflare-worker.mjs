// The Worker's entry point: the website built by OpenNext, plus the daily jobs.
import site from "./.open-next/worker.js";

export * from "./.open-next/worker.js";

const worker = {
  fetch: site.fetch,

  /** Runs on the cron schedule in wrangler.jsonc, through the same protected route as a manual run. */
  async scheduled(_event, env, ctx) {
    const request = new Request(new URL("/api/jobs/daily", env.NEXTAUTH_URL), {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
    });
    const response = await site.fetch(request, env, ctx);
    const body = await response.text();
    // Throwing marks the run as failed in the Cloudflare dashboard.
    if (!response.ok) throw new Error(`Daily jobs answered ${response.status}`);
    console.log("[jobs]", body);
  },
};

export default worker;
