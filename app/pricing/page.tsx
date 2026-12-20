import Link from "next/link";
import { serverT } from "@/lib/i18n/server";
import { currency } from "@/lib/i18n/core";
import { importLimit, LICENCE_LIMITS } from "@/lib/licence-policy";
import { LIST_PRICE_MONTHLY_USD } from "@/lib/plans";
import styles from "@/components/public-walkthrough.module.css";
import s from "./plans.module.css";

export default async function Pricing() {
  const t = await serverT();
  const count = new Intl.NumberFormat(t.locale);
  return <div className={styles.site}>
    <header className={styles.header}>
      <Link className="brand" href="/">{t("app.name")}</Link>
      <Link className={styles.secondary} href="/login" prefetch={false}>{t("walk.signIn")}</Link>
    </header>
    <main className={styles.main} data-testid="pricing-plans">
      <h1 className={s.title}>{t("plans.heading")}</h1>
      <p className={styles.lede}>{t("plans.terms")}</p>
      <div className={s.plans}>
        {(["starter","professional","scale"] as const).map(tier => {
          const plan = LICENCE_LIMITS[tier];
          return <section key={tier} className={s.plan} data-tier={tier}>
            <h2>{t(`tier.${tier}`)}</h2>
            <strong>{currency(t.locale,BigInt(LIST_PRICE_MONTHLY_USD[tier]*100),"USD").replace(/[.,]00(?=\D*$)/,"")}</strong>
            <dl>
              <dt>{t("plans.users")}</dt><dd>{count.format(plan.users)}</dd>
              <dt>{t("plans.products")}</dt><dd>{count.format(plan.products)}</dd>
              <dt>{t("plans.batch")}</dt><dd>{count.format(importLimit(tier))}</dd>
              <dt>{t("plans.stored")}</dt><dd>{count.format(plan.lines)}</dd>
            </dl>
          </section>;
        })}
      </div>
      <p className={s.note}>{t("plans.counted")}</p>
      <Link className={styles.primary} href="/walkthrough#pilot-request">{t("walk.pilotCta")}</Link>
    </main>
  </div>;
}
