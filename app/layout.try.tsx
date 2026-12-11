// Root layout of the static Playground build only (blueprint section 22, item 44). Unlike app/layout.tsx it reads no
// cookie or header: the page is plain files on a static host, and the language and theme are picked in the browser.
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./theme.css";
import "./globals.css";
import { translate } from "@/lib/i18n/core";

const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = { title: translate("en", "demo.meta.title"), description: translate("en", "demo.meta.description") };

export default function PlaygroundLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={inter.variable}><body>{children}</body></html>;
}
