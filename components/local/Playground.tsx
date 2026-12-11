"use client";
// The open Playground's own pieces (blueprint section 22, item 44): the bar every screen shows, the plan badge on
// Professional and Scale pages, and the five-step tour on Home. Nothing here is stored: the tour's state lives in memory,
// so closing the tab forgets it with everything else.
import { useState } from "react";
import { fmt, t } from "@/lib/i18n";
import { LIST_PRICE_MONTHLY_USD } from "@/lib/plans";
import { Badge, Button, ButtonLink, Card } from "@/components/ui/ui";
import { scrollToHeading } from "./scroll";
import styles from "./vault.module.css";

/** The pilot request form lives on the app's public walkthrough; the Playground never posts to it. */
export const PILOT_URL = "https://app.rebatehq.app/walkthrough#pilot-request";
/** A whole-dollar list price in the reader's language ($1,999 / 1 999 $US), from the shared currency formatter. */
const price = (n: number) => fmt.currency(String(n * 100), "USD").replace(/[.,]00(?=\D*$)/, "");

/** "Sample data · shown on Scale at its list price · closing the tab clears everything", with Request a pilot.
 *  11 Dec 2026 QA: one slim strip above the page instead of a full notice card, so the page's own number leads. */
export function DemoBar() {
  return <div role="note" className={styles.demoBar} data-testid="demo-bar">
    <span className={styles.demoBarText}><strong>{t("demo.bar.title")}</strong>{" "}
      <span className={styles.demoBarMuted}>{t("demo.bar.body", { price: price(LIST_PRICE_MONTHLY_USD.scale) })}{" "}<span data-testid="demo-clears">{t("demo.bar.clears")}</span></span></span>
    <ButtonLink size="sm" variant="primary" href={PILOT_URL} target="_blank" rel="noopener noreferrer" data-testid="demo-pilot">{t("demo.bar.pilot")}</ButtonLink>
  </div>;
}

/** 11 Dec 2026 QA: the first screen of the Playground, while the worker builds the sample, carries the brand and says
 *  what is happening, instead of one plain sentence in an empty card. */
export function DemoLoading() {
  return <section className={styles.demoLoading} aria-busy="true" data-testid="demo-loading">
    <p className={styles.demoLoadingBrand}><span aria-hidden="true">{t("shell.brandMark")}</span>{t("app.name")}</p>
    <h1>{t("demo.loading.title")}</h1>
    <p>{t("demo.loading")}</p>
    <div className={styles.demoLoadingBar} aria-hidden="true"><span/></div>
  </section>;
}

/** Which plan a Playground page needs; nothing on pages every plan has. */
export function PlanBadge({ plan }: { plan: "professional" | "scale" | null }) {
  if (!plan) return null;
  return <Badge tone="info" data-testid="plan-badge" data-plan={plan}>{t(plan === "scale" ? "demo.plan.scale" : "demo.plan.professional", { pro: price(LIST_PRICE_MONTHLY_USD.professional), scale: price(LIST_PRICE_MONTHLY_USD.scale) })}</Badge>;
}

const STEPS: { href: string; anchor?: string; title: Parameters<typeof t>[0]; body: Parameters<typeof t>[0]; plan: "professional" | "scale" | null }[] = [
  { href: "#home", anchor: "cash-leak-heading", title: "demo.tour.leak.title", body: "demo.tour.leak.body", plan: null },
  { href: "#margin", title: "demo.tour.finding.title", body: "demo.tour.finding.body", plan: null },
  { href: "#margin", title: "demo.tour.lines.title", body: "demo.tour.lines.body", plan: null },
  { href: "#rebates-claims", title: "demo.tour.claim.title", body: "demo.tour.claim.body", plan: "professional" },
  { href: "#pricing-simulator", title: "demo.tour.sim.title", body: "demo.tour.sim.body", plan: "scale" },
];

/** Five steps through the sample, each naming the plan it needs. Hidden for the rest of this tab once closed.
 *  Step 1 scrolls to the cash leak card on Home itself (11 Dec 2026 QA: it used to link to the page already open). */
export function DemoTour() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return <Card headingId="demo-tour-heading" title={t("demo.tour.heading")} description={t("demo.tour.intro")} data-testid="demo-tour"
    actions={<Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{t("demo.tour.hide")}</Button>}>
    <ol className={styles.tour}>
      {STEPS.map((s, i) => <li key={i} data-testid={`demo-step-${i + 1}`}>
        <a href={s.href} onClick={s.anchor ? event => { event.preventDefault(); if (location.hash !== s.href) location.hash = s.href; scrollToHeading(s.anchor!); } : undefined}><strong>{t(s.title)}</strong></a> <PlanBadge plan={s.plan}/>
        <p className={styles.small}>{t(s.body)}</p>
      </li>)}
    </ol>
  </Card>;
}
