"use client";
// The open Playground's own pieces (blueprint section 22, item 44): the bar every screen shows, the plan badge on
// Professional and Scale pages, and the five-step tour on Home. Nothing here is stored: the tour's state lives in memory,
// so closing the tab forgets it with everything else.
import { useEffect, useState } from "react";
import { fmt, say, t } from "@/lib/i18n";
import { ROLES, type RoleId } from "@/lib/roles/access";
import { LIST_PRICE_MONTHLY_USD } from "@/lib/plans";
import { Badge, Button, ButtonLink } from "@/components/ui/ui";
import styles from "./vault.module.css";
import { anchorDone, expectAnchor } from "./scroll";

/** The pilot request form lives on the app's public walkthrough; the Playground never posts to it. */
export const PILOT_URL = "https://app.rebatehq.app/walkthrough#pilot-request";
/** A whole-dollar list price in the reader's language ($1,999 / 1 999 $US), from the shared currency formatter. */
const price = (n: number) => fmt.currency(String(n * 100), "USD").replace(/[.,]00(?=\D*$)/, "");

/** "Sample data · shown on Scale at its list price · closing the tab clears everything", with Request a pilot.
 *  11 Dec 2026 QA: one slim strip above the page instead of a full notice card, so the page's own number leads. */
export function DemoBar({ own = false, viewAs = null, busy = false, onView }: { own?: boolean; viewAs?: RoleId | null; busy?: boolean; onView?: (role: RoleId | null) => void }) {
  return <div role="note" className={styles.demoBar} data-testid="demo-bar">
    <span className={styles.demoBarText}><strong>{t(own ? "demo.bar.ownTitle" : "demo.bar.title")}</strong>{" "}
      <span className={styles.demoBarMuted}>{!own && <>{t("demo.bar.body", { price: price(LIST_PRICE_MONTHLY_USD.scale) })}{" "}</>}<span data-testid="demo-clears">{t("demo.bar.clears")}</span></span></span>
    {/* Stress test S18 (17 Dec 2026): see the sample as another role (a Sales Rep sees no cost). The worker's role
        preview only ever removes capabilities from the Owner's, so what each role sees here is what the app enforces. */}
    {onView && <label className={styles.demoBarRole}>{t("demo.bar.viewAs")}
      <select data-testid="demo-view-as" value={viewAs ?? ""} disabled={busy} onChange={e => onView((e.target.value || null) as RoleId | null)}>
        <option value="">{t("demo.bar.viewOwner")}</option>
        {ROLES.filter(r => r.id !== "owner").map(r => <option key={r.id} value={r.id}>{say(r.label)}</option>)}
      </select></label>}
    {!own && <ButtonLink size="sm" variant="ghost" icon="upload" href="#data-hub-import" data-testid="demo-own" onClick={viewAs && onView ? () => onView(null) : undefined}>{t("demo.bar.own")}</ButtonLink>}
    <ButtonLink size="sm" variant="primary" href={PILOT_URL} target="_blank" rel="noopener noreferrer" data-testid="demo-pilot">{t("demo.bar.pilot")}</ButtonLink>
  </div>;
}

/** 11 Dec 2026 QA: the first screen of the Playground, while the worker builds the sample, carries the brand and says
 *  what is happening, instead of one plain sentence in an empty card. */
/** The one loading screen while the sample is built: the worker's progress shows here, not in a second toast. */
export function DemoLoading({ progress }: { progress?: { done: string; total: string } | null }) {
  return <section className={styles.demoLoading} aria-busy="true" data-testid="demo-loading">
    <p className={styles.demoLoadingBrand}><span aria-hidden="true">{t("shell.brandMark")}</span>{t("app.name")}</p>
    <h1>{t("demo.loading.title")}</h1>
    <p>{progress ? t("demo.building") : t("demo.loading")}</p>
    {progress ? <progress className={styles.demoLoadingProgress} aria-label={t("demo.loading.title")} value={Number(progress.done)} max={Math.max(1, Number(progress.total))}/>
      : <div className={styles.demoLoadingBar} aria-hidden="true"><span/></div>}
  </section>;
}

/** Which plan a Playground page needs; nothing on pages every plan has. */
export function PlanBadge({ plan }: { plan: "professional" | "scale" | null }) {
  if (!plan) return null;
  return <Badge tone="info" data-testid="plan-badge" data-plan={plan}>{t(plan === "scale" ? "demo.plan.scale" : "demo.plan.professional", { pro: price(LIST_PRICE_MONTHLY_USD.professional), scale: price(LIST_PRICE_MONTHLY_USD.scale) })}</Badge>;
}

type Step = { href: string; target: string; title: Parameters<typeof t>[0]; body: Parameters<typeof t>[0]; plan: "professional" | "scale" | null };
/** 11 Dec 2026 QA: each step opens its page and outlines the exact thing to look at (a card, the top leak, the claim). */
const STEPS: Step[] = [
  { href: "#home", target: '[data-testid="cash-leak"]', title: "demo.tour.leak.title", body: "demo.tour.leak.body", plan: null },
  { href: "#margin", target: '[data-testid="leak-findings"] tbody tr', title: "demo.tour.finding.title", body: "demo.tour.finding.body", plan: null },
  { href: "#margin", target: '[data-testid="leak-findings"] tbody tr [data-testid="leak-amount"]', title: "demo.tour.lines.title", body: "demo.tour.lines.body", plan: null },
  { href: "#rebates-claims", target: '[data-testid="supplier-guide"]', title: "demo.tour.claim.title", body: "demo.tour.claim.body", plan: "professional" },
  { href: "#pricing-simulator", target: '[data-testid="sim"]', title: "demo.tour.sim.title", body: "demo.tour.sim.body", plan: "scale" },
];
// The tour's place lives in memory only, like everything in the Playground: a reload or a closed tab starts it again.
const tour = { step: 0, open: true, small: false };
/** QA retest N7 (16 Dec 2026): once the person picks their own file the tour is closed for the rest of the tab, so a
 *  refused check that puts the sample back does not bring the tour back over the import page. */
export function closeTour() { tour.open = false; }
/** Open the step's page, wait for its target to mount (up to five seconds), bring it to the middle of the screen and
 *  outline it until the next step. */
function show(step: Step, navigate = true) {
  const centre = (el: HTMLElement) => el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  if (navigate) expectAnchor(() => { const el = document.querySelector<HTMLElement>(step.target); if (el) centre(el); return !!el; }, 5500);
  if (navigate && location.hash !== step.href) location.hash = step.href;
  document.querySelectorAll("[data-tour-target]").forEach(el => el.removeAttribute("data-tour-target"));
  let tries = 50;
  const find = () => {
    if (!tour.open || STEPS[tour.step] !== step) return;
    const el = document.querySelector<HTMLElement>(step.target);
    if (el) { el.setAttribute("data-tour-target", ""); if (navigate) { anchorDone(); centre(el); } }
    else if (tries-- > 0) setTimeout(find, 100);
  };
  find();
}

/** Five steps through the sample, each naming the plan it needs: a panel above the page content,
 *  with Back and Next. The numbered list stays, so any step can be opened directly. Hidden for this tab once closed. */
export function DemoTour() {
  const [step, setStep] = useState(tour.step), [open, setOpen] = useState(tour.open), [small, setSmall] = useState(tour.small);
  // Outline the first target without scrolling past the instructions.
  useEffect(() => {
    if (!open) return;
    if (location.hash === STEPS[tour.step].href || (!location.hash && tour.step === 0)) show(STEPS[tour.step], false);
    return () => document.querySelectorAll("[data-tour-target]").forEach(el => el.removeAttribute("data-tour-target"));
  }, [open]);
  if (!open) return null;
  const go = (i: number) => { tour.step = i; setStep(i); show(STEPS[i]); };
  const hide = () => { tour.open = false; setOpen(false); document.querySelectorAll("[data-tour-target]").forEach(el => el.removeAttribute("data-tour-target")); };
  const s = STEPS[step], last = step === STEPS.length - 1;
  // 11 Dec preview check: the open panel covered the right-hand columns of wide tables (a leak's amount column), so it
  // can shrink to one line and grow back, in memory like the rest of the tour.
  const shrink = (value: boolean) => { tour.small = value; setSmall(value); };
  if (small) return <aside className={`${styles.tourPanel} ${styles.tourSmall}`} aria-labelledby="demo-tour-heading" data-testid="demo-tour" data-small="">
    <h2 id="demo-tour-heading">{t("demo.tour.heading")}</h2>
    <span className={styles.tourCount}>{t("demo.tour.count", { step: step + 1, total: STEPS.length })}</span>
    <Button size="sm" variant="ghost" data-testid="demo-tour-expand" onClick={() => shrink(false)}>{t("demo.tour.expand")}</Button>
  </aside>;
  return <aside className={styles.tourPanel} aria-labelledby="demo-tour-heading" data-testid="demo-tour">
    <div className={styles.tourHead}>
      <h2 id="demo-tour-heading">{t("demo.tour.heading")}</h2>
      <span className={styles.tourActions}>
        <Button size="sm" variant="ghost" data-testid="demo-tour-shrink" onClick={() => shrink(true)}>{t("demo.tour.shrink")}</Button>
        <Button size="sm" variant="ghost" onClick={hide}>{t("demo.tour.hide")}</Button>
      </span>
    </div>
    <p className={styles.tourCount} aria-live="polite">{t("demo.tour.count", { step: step + 1, total: STEPS.length })}</p>
    <h3 className={styles.tourTitle} aria-live="polite">{t(s.title)} <PlanBadge plan={s.plan}/></h3>
    <p className={styles.tourBody}>{t(s.body)}</p>
    <div className={styles.tourNav}>
      <Button size="sm" variant="ghost" disabled={step === 0} onClick={() => go(step - 1)}>{t("demo.tour.back")}</Button>
      {last ? <Button size="sm" variant="primary" onClick={hide}>{t("demo.tour.done")}</Button>
        : <Button size="sm" variant="primary" data-testid="demo-tour-next" onClick={() => go(step + 1)}>{t("demo.tour.next")}</Button>}
    </div>
    <ol className={styles.tourSteps} aria-label={t("demo.tour.all")}>
      {STEPS.map((x, i) => <li key={i} data-testid={`demo-step-${i + 1}`} data-current={i === step || undefined}>
        <a href={x.href} aria-current={i === step ? "step" : undefined} onClick={event => { event.preventDefault(); go(i); }}>
          <span>{i + 1}</span><span className={styles.tourStepName}>{t(x.title)}</span></a>
      </li>)}
    </ol>
  </aside>;
}
