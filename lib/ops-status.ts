/** Deliberately construct every field. Never spread a vault or transport result into support data. */
export function supportStatus(input: {
  build?: string; backup?: { error?: unknown; reminder: boolean } | null;
  online: boolean; syncWarning: boolean; sharing: boolean; writable: boolean; elapsed: number;
}) {
  return {
    schema: 1,
    build: /^[a-f0-9]{7,40}$/i.test(input.build ?? "") ? input.build : "unknown",
    backup: !input.backup ? "unknown" : input.backup.error ? "failed" : input.backup.reminder ? "due" : "current",
    network: input.online ? "online" : "offline",
    sync: !input.sharing ? "inactive" : input.syncWarning ? "review" : "no_warning",
    licence: input.writable ? "writable" : "read_only",
    probeMs: Number.isFinite(input.elapsed) ? Math.max(0,Math.round(input.elapsed)) : null,
  };
}

export function supportFile(input: Parameters<typeof supportStatus>[0]) {
  return new Blob([JSON.stringify(supportStatus(input),null,2)],{type:"application/json"});
}
