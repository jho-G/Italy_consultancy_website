import { siteConfig } from "@/lib/site-config";

/** Text wordmark, standing in until the business supplies a logo. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap heading-6">
      <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
        <path d="M4 30V14a12 12 0 0 1 24 0v16h-8V14a4 4 0 0 0-8 0v16z" className="fill-brand" />
      </svg>
      {siteConfig.name}
    </span>
  );
}
