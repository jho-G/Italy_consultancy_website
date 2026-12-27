import { ImageResponse } from "next/og";
import { routableLocales } from "@/i18n/config";
import { siteConfig } from "@/lib/site-config";

export const alt = "YG Italy. Study in Italy with a scholarship plan built for you";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export const dynamic = "force-static";

export function generateStaticParams() {
  return routableLocales.map((locale) => ({ locale }));
}

const arches = ["#a9c9f5", "#ffffff", "#14804a", "#ffffff", "#cf2031"];

// English in every language: the image renderer has no Ethiopic font.
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#0b4fae", color: "#fff", padding: "64px 64px 0" }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 36 }}>{siteConfig.name}</div>
          <div style={{ fontSize: 56, lineHeight: 1.1, marginTop: 24, display: "flex", flexDirection: "column" }}>
            <span>Study in Italy</span>
            <span>with a scholarship plan built for you</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 24 }}>
          {arches.map((background, index) => (
            <div key={index} style={{ width: 195, height: 190, background, borderRadius: "98px 98px 0 0" }} />
          ))}
        </div>
      </div>
    ),
    size,
  );
}
