import Link from "next/link";
import { currency } from "@/lib/i18n/core";
import { serverT } from "@/lib/i18n/server";
import { sample, spend, expected, credited, gap } from "@/lib/rebate/public-sample.mjs";
import { PILOT_HONEYPOT, PILOT_REF, pilotRef, pilotState } from "@/lib/pilot-request";
import { PLAYGROUND_URL } from "@/lib/vault/demo";
import { LEGAL_URLS } from "@/lib/legal";
import styles from "./public-walkthrough.module.css";

export async function PublicWalkthrough({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await serverT();
  // The request form answers through the address (?pilot=sent), so the page needs no script to show the result.
  const params = await searchParams;
  const state = pilotState(params?.pilot);
  // A pitch link can carry a tag (?ref=pitch-acme, or ?ref=test for a test request); it rides along in the form to support.
  const ref = pilotRef(params?.ref);
  const answers = { sent: t("walk.pilotSent"), invalid: t("walk.pilotInvalid"), busy: t("walk.pilotBusy"), unavailable: t("walk.pilotUnavailable") };
  const usd = (cents: number) => currency(t.locale, BigInt(cents), "USD");
  const stats = [
    { label: t("walk.expected"), value: expected },
    { label: t("walk.credited"), value: credited },
    { label: t("walk.gap"), value: gap },
  ];
  return <div className={styles.site}>
    <header className={styles.header}>
      <a className="brand" href="/"><span className="mark" aria-hidden="true">{t("shell.brandMark")}</span>{t("app.name")}</a>
      <Link className={styles.secondary} href="/login" prefetch={false}>{t("walk.signIn")}</Link>
    </header>
    <main className={styles.main}>
      <section className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>{t("walk.eyebrow")}</p>
          <h1>{t("walk.title")}</h1>
          <p className={styles.lede}>{t("walk.lede")}</p>
          <div className={styles.actions}>
            {/* The pitch's one path: the supplier claim checked first, then a guided pilot. */}
            <a className={styles.primary} href="#sample-review">{t("walk.start")}</a>
            <a className={styles.secondary} href={PLAYGROUND_URL}>{t("walk.quickDemo")}</a>
            <Link className={styles.secondary} href="/pricing" prefetch={false}>{t("plans.heading")}</Link>
            <a className={styles.secondary} href="#pilot-request">{t("walk.pilotCta")}</a>
            <a className={styles.secondary} href="/samples/rebatehq-sample-review.xlsx" download>{t("walk.download")}</a>
          </div>
          <p className={styles.note}>{t("walk.noAccount")}</p>
        </div>
        <aside className={styles.summary}>
          <p className={styles.eyebrow}>{t("walk.sample")}</p>
          <h2>{t("walk.summaryTitle")}</h2>
          <dl>{stats.map((stat, i) => <div key={stat.label} className={i === 2 ? styles.gap : undefined}><dt>{stat.label}</dt><dd>{usd(stat.value)}</dd></div>)}</dl>
          <p className={styles.note}>{t("walk.disclaimer")}</p>
        </aside>
      </section>
      <section className={styles.review} id="sample-review" aria-labelledby="sample-heading">
        <p className={styles.eyebrow}>{t("walk.time")}</p>
        <h2 id="sample-heading">{t("walk.review")}</h2>
        <details open>
          <summary><span>01</span>{t("walk.step1")}</summary>
          <p>{t("walk.terms", { rate: sample.ratePct, spend: usd(spend) })}</p>
          <ul className={styles.evidence}>{sample.purchases.map(row => <li key={row.receipt}><code>{row.receipt}</code><time dateTime={row.date}>{row.date}</time><strong>{usd(row.cents)}</strong></li>)}</ul>
        </details>
        <details>
          <summary><span>02</span>{t("walk.step2")}</summary>
          <p>{t("walk.statement", { amount: usd(credited), ref: sample.credits[0].reference, date: sample.credits[0].date })}</p>
        </details>
        <details>
          <summary><span>03</span>{t("walk.step3")}</summary>
          <p>{t("walk.math", { spend: usd(spend), rate: sample.ratePct, expected: usd(expected), paid: usd(credited), gap: usd(gap) })}</p>
          <p>{t("walk.next")}</p>
        </details>
        <div className={styles.reviewNext} data-testid="walk-review-next">
          <p>{t("walk.reviewNext")}</p>
          <a className={styles.primary} href="#pilot-request">{t("walk.pilotCta")}</a>
        </div>
      </section>
      <section className={styles.try} aria-labelledby="try-heading" data-testid="walk-try">
        <h2 id="try-heading">{t("walk.tryTitle")}</h2>
        <p>{t("walk.tryBody", { gap: usd(gap) })}</p>
        <p className={styles.tier} data-testid="walk-tier">{t("walk.tier")}</p>
        <p>{t("walk.tryNote")}</p>
        {/* Open Playground (blueprint item 44): no sign-in, fictional data, nothing saved or sent. */}
        <div className={styles.actions}><a className={styles.primary} href={PLAYGROUND_URL + "#rebates-claims"} data-testid="walk-playground">{t("walk.tryOpen")}</a></div>
      </section>
      <section className={styles.pilot} id="pilot-request" aria-labelledby="pilot-heading" data-testid="pilot-request">
        <h2 id="pilot-heading">{t("walk.pilotTitle")}</h2>
        <p>{t("walk.pilotIntro")}</p>
        {state && <p className={state === "sent" ? styles.sent : styles.problem} role={state === "sent" ? "status" : "alert"} data-testid="pilot-status" data-state={state}>{answers[state]}</p>}
        <form method="post" action="/api/pilot-request" className={styles.form}>
          <label>{t("walk.pilotName")}<input name="name" required maxLength={120} autoComplete="name"/></label>
          <label>{t("walk.pilotEmail")}<input name="email" type="email" required maxLength={254} autoComplete="email"/></label>
          <label>{t("walk.pilotCompany")}<input name="company" required maxLength={120} autoComplete="organization"/></label>
          <label>{t("walk.pilotRole")}<input name="role" maxLength={120} autoComplete="organization-title"/></label>
          <label>{t("walk.pilotErp")}<input name="erp" maxLength={120}/></label>
          <label>{t("walk.pilotVolume")}<input name="volume" maxLength={80}/></label>
          <label className={styles.wide}>{t("walk.pilotNote")}<textarea name="note" rows={4} maxLength={2000}/></label>
          {ref && <input type="hidden" name={PILOT_REF} value={ref}/>}
          <div className={styles.trap} aria-hidden="true"><input name={PILOT_HONEYPOT} tabIndex={-1} autoComplete="off" defaultValue=""/></div>
          <p className={`${styles.note} ${styles.wide}`}>{t("walk.pilotPrivacy")}</p>
          {/* Stress test plan F1: the privacy notice and pilot terms beside the form that collects work email and company. */}
          <p className={`${styles.note} ${styles.wide}`} data-testid="pilot-legal"><a href={LEGAL_URLS.privacy} target="_blank" rel="noopener">{t("walk.privacyLink")}</a>{" · "}<a href={LEGAL_URLS.pilotTerms} target="_blank" rel="noopener">{t("walk.pilotTermsLink")}</a></p>
          <div className={styles.wide}><button className={styles.primary} type="submit">{t("walk.pilotSend")}</button></div>
        </form>
      </section>
      <footer className={styles.footer}><p>{t("walk.footer")}</p><a href="mailto:support@rebatehq.app">{t("walk.contact")}</a></footer>
    </main>
  </div>;
}
