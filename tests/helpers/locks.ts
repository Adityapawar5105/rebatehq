// Node 22 has no navigator.locks (Node 24 and every supported browser do; the app refuses a browser without them, VaultService.init). CI runs the
// unit tests on Node 22 too, so a test that reaches a lock imports this: one holder per name, in turn. Where the real ones exist nothing changes.
if (!navigator.locks) {
  const tails = new Map<string, Promise<unknown>>();
  const request = (name: string, a: unknown, b?: unknown) => { const work = (b ?? a) as (lock: { name: string }) => unknown, run = (tails.get(name) ?? Promise.resolve()).then(() => work({ name })); tails.set(name, run.catch(() => undefined)); return run; };
  Object.defineProperty(navigator, "locks", { value: { request }, configurable: true });
}
export {};
