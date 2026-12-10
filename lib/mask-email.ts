/** "jane@acme.com" becomes "j•••@acme.com": enough to recognise, not to read out. */
export function maskEmail(v: string) { const at = v.lastIndexOf("@"); return at < 1 ? v : `${v[0]}•••${v.slice(at)}`; }
