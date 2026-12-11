"use client";
// The open Playground's page (blueprint section 22, item 44): the real app shell in demo mode, with no sign-in. It is built
// only into the static Playground export (app/page.try.tsx, scripts/build-playground.mjs), never into the app.
import { t, useLocale } from "@/lib/i18n";
import { DEMO_SCOPE } from "@/lib/vault/demo";
import { VaultApp } from "./VaultApp";

export function PlaygroundPage() {
  useLocale();
  return <VaultApp demo scope={DEMO_SCOPE} email={t("demo.who")} workspace={t("demo.workspace")}/>;
}
