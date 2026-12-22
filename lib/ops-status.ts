import type { Times } from "./sharing/timing";

const whole = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
const times = (v?: Times | null) => ({ count: whole(v?.count) ?? 0, medianMs: whole(v?.medianMs), p95Ms: whole(v?.p95Ms) });

/** Deliberately construct every field. Never spread a vault or transport result into support data. */
export function supportStatus(input: {
  build?: string; backup?: { error?: unknown; reminder: boolean } | null;
  online: boolean; syncWarning: boolean; sharing: boolean; writable: boolean; elapsed: number;
  /** PR 3.3: the worker's shareHealth answer; its names and packs are left out here. */
  health?: { mode: string; sent: Times; applied: Times } | null;
}) {
  return {
    schema: 2,
    build: /^[a-f0-9]{7,40}$/i.test(input.build ?? "") ? input.build : "unknown",
    backup: !input.backup ? "unknown" : input.backup.error ? "failed" : input.backup.reminder ? "due" : "current",
    network: input.online ? "online" : "offline",
    sync: !input.sharing ? "inactive" : input.syncWarning ? "review" : "no_warning",
    licence: input.writable ? "writable" : "read_only",
    updates: { mode: input.health && ["off", "live", "checking"].includes(input.health.mode) ? input.health.mode : "unknown",
      editToSent: times(input.health?.sent), sentToApplied: times(input.health?.applied) },
    probeMs: Number.isFinite(input.elapsed) ? Math.max(0,Math.round(input.elapsed)) : null,
  };
}

export function supportFile(input: Parameters<typeof supportStatus>[0]) {
  return new Blob([JSON.stringify(supportStatus(input),null,2)],{type:"application/json"});
}
