import type { Metadata } from "next";
import { Logo } from "@/components/ui/logo";
import { defaultLocale } from "@/i18n/config";
import { fontVariables } from "@/lib/fonts";
import "./globals.css";

export const metadata: Metadata = { title: "Page not found | YG Italy" };

// Unknown addresses have no language segment, so this page is English only.
export default function GlobalNotFound() {
  return (
    <html lang="en" className={fontVariables}>
      <body>
        <main className="container-page flex min-h-dvh flex-col items-start justify-center gap-6 py-16">
          <Logo />
          <h1 className="heading-3 md:heading-2">This page does not exist</h1>
          <p className="max-w-170 text-muted">The link may be old or mistyped. You can start again from the home page.</p>
          {/* A full page load is needed to move from here into the main layout. */}
          <a href={`/${defaultLocale}`} className="inline-flex min-h-11 items-center rounded-lg bg-brand px-3 py-2 button-md text-white transition hover:bg-brand-deep active:scale-[0.98]">
            Back to home
          </a>
        </main>
      </body>
    </html>
  );
}
