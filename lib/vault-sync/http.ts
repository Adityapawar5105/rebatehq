// Sharing programme PR 4.3: how the vault worker reaches the person's cloud copy. The routes of PR 4.2 answer with ids and numbers; the pieces go
// straight between this worker and Supabase Storage with the person's own token, so the app's host carries none of them. Everything sent is
// ciphertext or a number. Imported by the vault worker only.
import { z } from "zod";
import { BUCKET, MAX_PIECES, PIECE_STORED } from "./limits";
import { HeadSchema, type SyncErrorCode, type WriteAction } from "./protocol";
import { SyncError, type SyncTransport } from "./upload";

const Token = z.object({ url: z.url(), apikey: z.string().min(1).max(400), token: z.string().min(1).max(8000), expiresAt: z.string() }).strict();
const CODES: ReadonlySet<string> = new Set<SyncErrorCode>(["OFF", "ACCESS", "SIGNIN", "CONFLICT", "INCOMPLETE", "FULL", "LIMIT"]);
const ID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", PATH = new RegExp(`^${ID}/${ID}/${ID}/(0|[1-9][0-9]{0,2})$`);
const ASK_MS = 30_000, PIECE_MS = 120_000, TOKEN_MARGIN_MS = 60_000;

export function syncHttp(deviceId: string, signal: AbortSignal): SyncTransport {
  if (!/^[0-9a-f-]{36}$/.test(deviceId)) throw new SyncError("ACCESS");
  const net = async (url: string, init: RequestInit, ms: number, stops = true) => { try { return await fetch(url, { cache: "no-store", redirect: "error", ...init, signal: stops ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) }); } catch { throw new SyncError("NETWORK"); } };
  const read = async <T>(r: Response, shape: z.ZodType<T>): Promise<T> => { const parsed = shape.safeParse(await r.json().catch(() => null)); if (!parsed.success) throw new SyncError("NETWORK"); return parsed.data; };
  const ask = async <T>(action: string, shape: z.ZodType<T>, query: Record<string, string> | null, body?: object): Promise<T> => {
    const r = await net("/api/vault-sync/" + action + (query ? "?" + new URLSearchParams({ device: deviceId, ...query }) : ""), { method: body ? "POST" : "GET", credentials: "same-origin", headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify({ deviceId, ...body }) } : {}) }, ASK_MS,
      // The last step is never cut off: whoever stops an upload has to know whether it became the newest copy.
      action !== "advance");
    if (r.ok) return read(r, shape);
    const code = String((await r.json().catch(() => null) as { code?: unknown } | null)?.code ?? "");
    // 404: this server does not have cloud copies, or not switched on. 401: nobody is signed in here any more.
    throw new SyncError(CODES.has(code) ? code as SyncErrorCode : r.status === 404 ? "OFF" : r.status === 401 ? "SIGNIN" : r.status === 429 ? "LIMIT" : "NETWORK");
  };
  const post = <T>(action: WriteAction, shape: z.ZodType<T>, body: object) => ask(action, shape, null, body);

  let token: { value: z.infer<typeof Token>; at: number } | null = null;
  const storage = async (path: string, init: RequestInit): Promise<Response> => {
    for (let fresh = false; ; fresh = true) {
      if (!token || Date.parse(token.value.expiresAt) - TOKEN_MARGIN_MS < Date.now()) { token = { value: await ask("token", Token, {}), at: Date.now() }; fresh = true; }
      const t = token.value, r = await net(t.url.replace(/\/$/, "") + "/storage/v1/object/" + path, { ...init, credentials: "omit", headers: { ...init.headers, Authorization: "Bearer " + t.token, apikey: t.apikey } }, PIECE_MS);
      if (r.ok) return r;
      // Storage answers many refusals with 400 and the real status in the body.
      const said = await r.text().catch(() => ""), status = Number(/"statusCode"\s*:\s*"?(\d{3})\b/.exec(said)?.[1] ?? r.status);
      if (status === 409 || /"error"\s*:\s*"Duplicate"/.test(said)) throw new SyncError("EXISTS");
      if (status === 404) throw new SyncError("MISSING");
      if (status !== 401 && status !== 403) throw new SyncError("NETWORK");
      // A token can run out earlier than this computer's clock says. One new one settles it.
      if (fresh) throw new SyncError("ACCESS");
      token = null;
    }
  };
  const checked = (path: string) => { if (!PATH.test(path) || Number(path.slice(path.lastIndexOf("/") + 1)) >= MAX_PIECES) throw new SyncError("ACCESS"); return path; };
  return {
    head: () => ask("head", HeadSchema, {}),
    share: async version => { const { share } = await ask("share", z.object({ share: z.string().length(44) }).strict(), { version }), b = Uint8Array.from(atob(share), c => c.charCodeAt(0)); if (b.length !== 32) throw new SyncError("NETWORK"); return b; },
    begin: async (expected, chunks, bytes) => (await post("begin", z.object({ version: z.uuid() }).strict(), { expected, chunks, bytes })).version,
    advance: async (version, expected, manifestHash) => (await post("advance", z.object({ sequence: z.number().int().min(1) }).strict(), { version, expected, manifestHash })).sequence,
    drop: async all => (await post("drop", z.object({ dropped: z.number().int().min(0) }).strict(), { all })).dropped,
    tidy: async () => (await post("tidy", z.object({ left: z.number().int().min(0) }).strict(), {})).left,
    put: async (path, bytes) => { await storage(`${BUCKET}/${checked(path)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "x-upsert": "false" }, body: new Blob([bytes]) }); },
    get: async path => { const r = await storage(`authenticated/${BUCKET}/${checked(path)}`, { method: "GET" }), b = await r.arrayBuffer().catch(() => { throw new SyncError("NETWORK"); }); if (b.byteLength > PIECE_STORED) throw new SyncError("MISSING"); return new Uint8Array(b); },
    remove: async paths => { if (paths.length) await storage(BUCKET, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: paths.map(checked) }) }); },
  };
}
