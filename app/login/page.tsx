import { redirect } from "next/navigation";
import { getAuthState } from "@/lib/context";
import { LoginForm } from "@/components/LoginForm";
import { serverT } from "@/lib/i18n/server";
import { forwardAuthParams } from "@/lib/auth-forward";
const REASON={link:"page.login.errorLink",expired:"page.login.errorExpired",browser:"page.login.errorBrowser",invite:"page.login.errorInvite",everywhere:"page.login.errorEverywhere"} as const;
export const dynamic="force-dynamic";
export default async function Login({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){const params=await searchParams;const forward=forwardAuthParams(params);if(forward)redirect(forward);const t=await serverT();const state=await getAuthState();const recovery=params.mode==="recovery";const reason=typeof params.error==="string"&&params.error in REASON?REASON[params.error as keyof typeof REASON]:null;if(!recovery&&state?.memberships.length&&reason!=="page.login.errorInvite")redirect("/home");const notice=reason?reason==="page.login.errorInvite"&&state?t(reason)+" "+t("page.login.errorInviteAs",{email:state.user.email}):t(reason):undefined;return <main className="app-content"><section className="app-card" style={{maxWidth:480,margin:"10vh auto"}}><div className="brand"><span className="mark" aria-hidden="true">{t("shell.brandMark")}</span>{t("app.name")}</div>{recovery ? <>
  <h1>{t("shell.reset.link")}</h1>
  <p data-testid="recovery-email-instructions">{t("recovery.email")}</p>
  {notice && <p role="alert" className="form-message error">{notice}</p>}
  <LoginForm recovery/>
</> : <LoginForm modes initialMode={params.mode==="create"?"create":"signin"} notice={notice}/>}<p><a href="/walkthrough">{t("walk.fromLogin")}</a></p></section></main>}
