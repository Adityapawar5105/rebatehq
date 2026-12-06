import Link from "next/link";
import { currency } from "@/lib/i18n/core";
import { serverT } from "@/lib/i18n/server";
import { sample, spend, expected, credited, gap } from "@/lib/rebate/public-sample.mjs";
import styles from "./public-walkthrough.module.css";

export async function PublicWalkthrough() {
  const t = await serverT();
  const usd = (cents: number) => currency(t.locale, BigInt(cents), "USD");
  const stats = [
    { label: t("walk.expected"), value: expected },
    { label: t("walk.credited"), value: credited },
    { label: t("walk.gap"), value: gap },
  ];
  return <div className={styles.site}>
    <header className={styles.header}>
      <a className="brand" href="/walkthrough"><span className="mark" aria-hidden="true">{t("shell.brandMark")}</span>{t("app.name")}</a>
      <Link className={styles.secondary} href="/login" prefetch={false}>{t("walk.signIn")}</Link>
    </header>
    <main className={styles.main}>
      <section className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>{t("walk.eyebrow")}</p>
          <h1>{t("walk.title")}</h1>
          <p className={styles.lede}>{t("walk.lede")}</p>
          <div className={styles.actions}>
            <a className={styles.primary} href="#sample-review">{t("walk.start")}</a>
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
      </section>
      <section className={styles.try} aria-labelledby="try-heading" data-testid="walk-try">
        <h2 id="try-heading">{t("walk.tryTitle")}</h2>
        <p>{t("walk.tryBody", { gap: usd(gap) })}</p>
        <p className={styles.tier} data-testid="walk-tier">{t("walk.tier")}</p>
        <div className={styles.actions}><a className={styles.primary} href="/home#rebates-claims">{t("walk.tryOpen")}</a></div>
      </section>
      <footer className={styles.footer}><p>{t("walk.footer")}</p><a href="mailto:support@rebatehq.app">{t("walk.contact")}</a></footer>
    </main>
  </div>;
}
