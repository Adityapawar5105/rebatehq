"use client";
import { useEffect, useState } from "react";
import { fmt, t } from "@/lib/i18n";
import { Button, ButtonLink, Card } from "@/components/ui/ui";
import { GUIDE_STORAGE_KEY, exampleFigures } from "@/lib/rebate/sample-guide";

/** Pre-pilot readiness, phase 2 (8 Dec 2026): after the Playground loads, Home points at the supplier example. */
export function SupplierExampleCard() {
  const f = exampleFigures();
  return <Card title={t("home.example.title")} description={t("home.example.body", { owed: fmt.currency(f.owed) })} data-testid="home-supplier-example"
    actions={<ButtonLink variant="primary" icon="chevronRight" href="#rebates-claims">{t("home.example.open")}</ButtonLink>}>{null}</Card>;
}

/** The three-step guide on Supplier claims while the Playground's claims are in the list. Hiding it is remembered on this device only. */
export function SupplierGuide({demo=false}:{demo?:boolean}) {
  const [compact, setCompact] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!demo) return;
    const query = window.matchMedia("(max-width: 600px)");
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [demo]);
  const [hidden, setHidden] = useState(true);
  useEffect(() => { if(demo){setHidden(false);return;} try { setHidden(localStorage.getItem(GUIDE_STORAGE_KEY) === "hidden"); } catch { setHidden(false); } }, [demo]);
  if (hidden) return null;
  const f = exampleFigures();
  if (compact && !expanded) return <Button size="sm" onClick={() => setExpanded(true)}>{t("supplier.guide.title")}</Button>;
  return <Card title={t("supplier.guide.title")} description={t(demo ? "supplier.guide.demoIntro" : "supplier.guide.intro")} data-testid="supplier-guide"
    actions={<Button size="sm" variant="ghost" onClick={() => { setHidden(true); if(demo)return; try { localStorage.setItem(GUIDE_STORAGE_KEY, "hidden"); } catch { /* storage blocked: it comes back next time */ } }}>{t("supplier.guide.hide")}</Button>}>
    <ol>
      <li>{t("supplier.guide.step1", { reference: f.reference, claimed: fmt.currency(f.claimed), received: fmt.currency(f.received), credit: f.credit, owed: fmt.currency(f.owed) })}</li>
      <li>{t("supplier.guide.step2", { settle: t("payment.adjustHeading") })}</li>
      <li>{demo ? t("supplier.guide.demoReset") : t("supplier.guide.step3", { remove: t("shell.sample.remove") })}</li>
    </ol>
  </Card>;
}
