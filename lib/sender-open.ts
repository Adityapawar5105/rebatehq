// Sharing programme PR 3.4: whether anyone who sends the team's data has RebateHQ open, so that the others can be told why nothing new
// arrives. One yes per workspace that forgets itself: no person, no computer and no history, and never in the database. The workspace is
// a one-way hash here, as people are in the rate limiter, which uses the same store.
import { Redis } from "@upstash/redis";
import { createHash } from "node:crypto";

/** A sending computer says so about once a minute; two answers may get lost before the team is told it is closed. */
export const SENDER_OPEN_MS = 170_000;
const memory = new Map<string, number>();
let redis: Redis | null = null;
/** Without Upstash (a local or CI server, one process) the answer is kept in memory. Production cannot run without it (lib/rate-limit.ts). */
function store() { const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN; return url && token ? redis ??= new Redis({ url, token, retry: { retries: 1 } }) : null; }
const keyOf = (tenantId: string) => "md:sender:" + createHash("sha256").update("sender:" + tenantId).digest("hex").slice(0, 24);

/** `here`: the caller is a computer that sends. Null when the store does not answer: not known, which is not the same as closed. */
export async function senderOpen(tenantId: string, here: boolean, now = Date.now()): Promise<{ open: boolean | null }> {
  const key = keyOf(tenantId), kept = store();
  if (kept) try {
    if (here) { await kept.set(key, 1, { px: SENDER_OPEN_MS }); return { open: true }; }
    return { open: await kept.exists(key) > 0 };
  } catch { return { open: null }; }
  if (here) memory.set(key, now + SENDER_OPEN_MS);
  const until = memory.get(key) ?? 0; if (until <= now) memory.delete(key);
  return { open: until > now };
}
