"use client";
// Sign in or create an account (10 Dec 2026): the sign-in page offers the two as separate tabs, each with its own
// heading, intro, button and "check your inbox" text. Both send the same emailed link (there is no password), and the
// response never says whether an address already has an account, so the two tabs cannot be used to find out.
// An invitation link has no tabs: an invited person is neither of the two.
// Passwordless sign-in (UI audit I04, 30 Nov 2026). The email is checked inline and its error is tied to the field;
// a sent link replaces the form with a focused "Check your inbox" state that shows the masked address, a resend
// after a short wait, a way back to change the address, and a support path. Server and throttle errors keep the
// typed address. The response never says whether an address has an account.
import { useEffect, useRef, useState } from "react";
import { t, msg, useLocale, say } from "@/lib/i18n";
import { Tabs, tabPanelProps } from "@/components/ui/ui";
import { recoveryIntent } from "@/lib/recovery-intent";
import { maskEmail } from "@/lib/mask-email";

const SUPPORT = "support@rebatehq.app", RESEND_WAIT = 30;
const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export type LoginMode = "signin" | "create";
export function LoginForm({ recovery, inviteToken, modes, initialMode = "signin", notice }: { recovery?: boolean; inviteToken?: string; modes?: boolean; initialMode?: LoginMode; notice?: string }) {
  useLocale();
  const [mode, setMode] = useState<LoginMode>(initialMode);
  const create = !!modes && mode === "create";
  const [email, setEmail] = useState(""), [busy, setBusy] = useState(false), [fieldError, setFieldError] = useState(""), [error, setError] = useState("");
  const [sent, setSent] = useState<string | null>(null), [wait, setWait] = useState(0), [resent, setResent] = useState(false);
  const input = useRef<HTMLInputElement>(null), heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (sent) heading.current?.focus(); }, [sent]);
  useEffect(() => { if (wait <= 0) return; const id = setTimeout(() => setWait(w => w - 1), 1000); return () => clearTimeout(id); }, [wait]);

  async function send(again: boolean) {
    const value = email.trim();
    if (!looksLikeEmail(value)) { setFieldError(msg("api.login.enterAValidEmail")); input.current?.focus(); return; }
    setFieldError(""); setError(""); setBusy(true);
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: value, inviteToken, recovery }) });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (response.status === 400) { setFieldError(result.error || msg("api.login.enterAValidEmail")); if (!again) input.current?.focus(); return; }
      if (!response.ok) throw new Error(result.error || msg("login.weCouldNotSend"));
      if (recovery) recoveryIntent("begin");
      setSent(value); setResent(again); setWait(RESEND_WAIT);
    } catch (e) { setError(e instanceof Error && e.message ? e.message : msg("login.weCouldNotSend")); }
    finally { setBusy(false); }
  }
  const help = <p className="small muted">{t(sent ? "login.noEmail" : "login.help")} <a href={`mailto:${SUPPORT}`} translate="no">{SUPPORT}</a></p>;

  const title = modes && <h1>{t(create ? "login.createTitle" : "page.login.signInToYour")}</h1>;
  function pick(next: LoginMode) { setMode(next); setFieldError(""); setError(""); }

  if (sent) return <>{title}<section className="login-sent" aria-labelledby="login-sent-heading" data-testid="login-sent">
    <h2 id="login-sent-heading" ref={heading} tabIndex={-1}>{t("login.checkInbox")}</h2>
    <p>{t(create ? "login.sentToCreate" : "login.sentTo", { email: maskEmail(sent) })}</p>
    {resent && <p role="status" className="form-message success">{t("login.resent")}</p>}
    {error && <p role="alert" className="form-message error">{say(error)}</p>}
    <div className="login-actions">
      <button type="button" disabled={busy || wait > 0} onClick={() => void send(true)}>{busy ? t("login.sending") : wait > 0 ? t("login.resendIn", { seconds: wait }) : t("login.resend")}</button>
      <button type="button" className="ghost" onClick={() => { setSent(null); setResent(false); setError(""); requestAnimationFrame(() => input.current?.focus()); }}>{t("login.changeEmail")}</button>
    </div>
    {help}
  </section></>;

  const form = <form className="app-form" noValidate onSubmit={event => { event.preventDefault(); void send(false); }}>
    <div className="field">
      <label htmlFor="email">{t("login.workEmail")}</label>
      <input ref={input} className="input" id="email" type="email" inputMode="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
        aria-invalid={fieldError ? true : undefined} aria-describedby={fieldError ? "email-error" : undefined}/>
      {fieldError && <p id="email-error" role="alert" className="form-message error">{say(fieldError)}</p>}
    </div>
    <button className="primary" disabled={busy} aria-busy={busy || undefined}>{busy ? t("login.sending") : t(create ? "login.emailMeCreate" : "login.emailMeASign")}</button>
    {error && <p role="alert" className="form-message error">{say(error)}</p>}
    {help}
  </form>;
  if (!modes) return form;
  return <>
    <Tabs label={t("login.tabsLabel")} idPrefix="login" className="login-tabs" active={mode} onChange={pick} tabs={[
      { id: "signin", label: t("login.tabSignIn"), testId: "login-tab-signin" },
      { id: "create", label: t("login.tabCreate"), testId: "login-tab-create" }]}/>
    <div {...tabPanelProps("login", mode)}>
      {title}
      <p className="muted">{t(create ? "login.createIntro" : "page.login.useAVerifiedEmail")}</p>
      {notice && <p role="alert" className="form-message error" data-testid="login-error">{notice}</p>}
      {form}
    </div>
  </>;
}
