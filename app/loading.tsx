"use client";
import { t } from "@/lib/i18n";

export default function Loading() {
  return <main className="app-content">
    <p role="status">{t("audit.loading")}</p>
    <div className="loading-card"/><div className="loading-card"/>
  </main>;
}
