// Root layout of the static Playground build only (blueprint section 22, item 44). Unlike app/layout.tsx it reads no
// cookie or header: the page is plain files on a static host, and the language and theme are picked in the browser.
import type { Metadata } from "next";
import { Instrument_Sans, Newsreader } from "next/font/google";
import "./theme.css";
import "./globals.css";
import { translate } from "@/lib/i18n/core";

// 11 Dec 2026 QA: the app wears the public site's type, Instrument Sans for text and Newsreader for page titles and
// headline figures, so the step from rebatehq.app into the product feels like one brand.
const sans = Instrument_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-body", display: "swap" });
const serif = Newsreader({ subsets: ["latin", "latin-ext"], variable: "--font-serif", display: "swap" });

export const metadata: Metadata = { icons: { icon: "/icon.svg" }, title: translate("en", "demo.meta.title"), description: translate("en", "demo.meta.description") };

export default function PlaygroundLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${sans.variable} ${serif.variable}`}><body>{children}</body></html>;
}
