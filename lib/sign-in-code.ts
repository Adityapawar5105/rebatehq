import { z } from "zod";
import { msg } from "./i18n/core";

/** Sharing programme PR 2.2 (22 Dec 2026): sign in with the 6-digit code of the sign-in email, so that a person can read the email on
 *  their phone and sign in on their laptop. The code and the link are one secret: using either uses up both. */
export const CodeSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254), code: z.string().max(20).transform(v => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\d{6}$/)), inviteToken: z.string().min(32).max(200).optional() }).strict();
/** Six digits are few, so tries are counted for each address as well as each network. After that the link still works. */
export const CODE_TRIES = { address: 10, addressMs: 60 * 60_000, network: 20, networkMs: 10 * 60_000 } as const;

export type CodeSteps = {
  limit: (action: string, limit: number, windowMs: number, subject?: string) => Promise<{ ok: boolean }>;
  verify: (email: string, code: string) => Promise<{ error: { status?: number; name?: string } | null }>;
  failed: (email: string, reason: string) => Promise<unknown>;
  finish: (inviteToken: string | null) => Promise<string>;
};
/** A wrong code, an expired one, a used one and an address without an account all get the same answer. */
export async function signInWithCode(body: unknown, steps: CodeSteps): Promise<{ status: number; body: { error: string } | { next: string } }> {
  if (!(await steps.limit("login-code", CODE_TRIES.network, CODE_TRIES.networkMs)).ok) return { status: 429, body: { error: msg("api.login.tooManySignIn") } };
  const parsed = CodeSchema.safeParse(body); if (!parsed.success) return { status: 400, body: { error: msg("api.login.codeShape") } };
  const { email, code, inviteToken } = parsed.data;
  if (!(await steps.limit("login-code-address", CODE_TRIES.address, CODE_TRIES.addressMs, email)).ok) return { status: 429, body: { error: msg("api.login.codeTooMany") } };
  const { error } = await steps.verify(email, code);
  if (error?.status === 429) return { status: 429, body: { error: msg("api.login.tooManySignIn") } };
  if (error) { await steps.failed(email, error.name ?? "unknown"); return { status: 400, body: { error: msg("api.login.codeWrong") } }; }
  return { status: 200, body: { next: await steps.finish(inviteToken ?? null) } };
}
