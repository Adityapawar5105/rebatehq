import type { Metadata } from "next";
import { Instrument_Sans, Newsreader } from "next/font/google";
import { cookies } from "next/headers";
import "./theme.css";
import "./globals.css";
import { serverT } from "@/lib/i18n/server";
import { HistoryBridge } from "@/components/HistoryBridge";
import { ACCENT_COOKIE, THEME_COOKIE, isAccent, isTheme } from "@/lib/ui/theme";

// The product typeface (UI audit visual pass, 4 Dec 2026). next/font serves it from this origin, so no request leaves
// the app at run time and the CSP's font-src 'self' holds.
// 11 Dec 2026 QA: the app wears the public site's type, Instrument Sans for text and Newsreader for page titles and
// headline figures, so the step from rebatehq.app into the product feels like one brand.
const sans = Instrument_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-body", display: "swap" });
const serif = Newsreader({ subsets: ["latin", "latin-ext"], variable: "--font-serif", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("app.name"), description: t("app.description") };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const t = await serverT(), jar = await cookies(), theme = jar.get(THEME_COOKIE)?.value, accent = jar.get(ACCENT_COOKIE)?.value;
  // "system" (no attribute) follows the operating system's light or dark setting; "rust" (no attribute) is the brand accent.
  return <html lang={t.lang} className={`${sans.variable} ${serif.variable}`} data-theme={isTheme(theme) && theme !== "system" ? theme : undefined}
    data-accent={isAccent(accent) && accent !== "rust" ? accent : undefined}><body><HistoryBridge/>{children}</body></html>;
}
