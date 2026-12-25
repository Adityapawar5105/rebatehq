// A small, valid shared document: a hand-written PDF that says `text`.
import { makePdf } from "./pdf";
import { b64, sha256 } from "../../lib/sharing/bytes";
import type { SharedDoc } from "../../lib/sharing/documents";
export async function smallDoc(kind: string, text: string, by = { userId: "11111111-1111-4111-8111-111111111111", name: "Adi Owner" }, at = "2026-12-25T01:00:00.000Z"): Promise<SharedDoc> {
  const v = makePdf([[[40, 700, text]]]); return { id: await sha256(v), kind, about: "", file: "rebatehq-report.pdf", from: "2026-11-01", to: "2026-11-30", by, at, bytes: v.length, sample: false, data: b64(v) };
}
