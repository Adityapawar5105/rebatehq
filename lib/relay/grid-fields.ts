// The Owner's single choices in the signed grid: how to read one and how to write one. Kept apart from protocol.ts, whose validation library
// must not reach a page (tests/page-imports.test.ts).
import type { Grid } from "./protocol";

/** Stress test plan F3: whether a signed grid lets approved devices join without a code. Only an explicit autoJoin does. */
export const autoJoinOn = (g: Grid | null | undefined) => !!g && g.autoJoin === true && !g.requireCode;
/** The explicit field a new grid carries for the Owner's choice; never neither, so the choice is always signed. */
export const codeCheckField = (codeCheck: boolean): Pick<Grid, "requireCode" | "autoJoin"> => codeCheck ? { requireCode: true } : { autoJoin: true };
/** PR 4.6: the Owner's yes to cloud copies of personal vaults. */
export const copiesOn = (g: Grid | null | undefined) => g?.vaultCopies === true;
export const copiesField = (on: boolean): Pick<Grid, "vaultCopies"> => on ? { vaultCopies: true } : {};
