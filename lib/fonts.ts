import { Manrope, Noto_Sans_Ethiopic } from "next/font/google";

// next/font downloads these at build time and serves them from our own domain.
const manrope = Manrope({ subsets: ["latin"], variable: "--font-manrope", display: "swap" });

// Manrope has no Ethiopic letters. Not preloaded, so English visitors skip it.
const ethiopic = Noto_Sans_Ethiopic({
  subsets: ["ethiopic"],
  variable: "--font-ethiopic",
  display: "swap",
  preload: false,
});

export const fontVariables = `${manrope.variable} ${ethiopic.variable}`;
