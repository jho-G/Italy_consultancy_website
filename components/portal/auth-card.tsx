import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";

export function AuthCard({ locale, title, body, children }: { locale: string; title: string; body?: string; children: ReactNode }) {
  return (
    <main id="content" className="flex min-h-dvh items-center justify-center bg-mist p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 md:p-8">
        <Link href={`/${locale}`}><Logo /></Link>
        <h1 className="pt-6 heading-5">{title}</h1>
        {body && <p className="pt-2 text-muted">{body}</p>}
        <div className="pt-6 [&_.sm\:grid-cols-2]:grid-cols-1">{children}</div>
      </div>
    </main>
  );
}
