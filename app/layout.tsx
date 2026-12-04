import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./theme.css";
import "./globals.css";
import { serverT } from "@/lib/i18n/server";
import { THEME_COOKIE, isTheme } from "@/lib/ui/theme";

// The product typeface (UI audit visual pass, 4 Dec 2026). next/font serves it from this origin, so no request leaves
// the app at run time and the CSP's font-src 'self' holds.
const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-inter", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("app.name"), description: t("app.description") };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const t = await serverT(), theme = (await cookies()).get(THEME_COOKIE)?.value;
  // "system" (no attribute) follows the operating system's light or dark setting.
  return <html lang={t.lang} className={inter.variable} data-theme={isTheme(theme) && theme !== "system" ? theme : undefined}><body>{children}</body></html>;
}
