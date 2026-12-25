// Small helpers for the bytes of a shared copy.
export const buf = (v: Uint8Array) => new Uint8Array(v).buffer;
export const b64 = (v: Uint8Array) => { let s = ""; for (let i = 0; i < v.length; i += 0x8000) s += String.fromCharCode(...v.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (v: string) => Uint8Array.from(atob(v), c => c.charCodeAt(0));
export const sha256 = async (v: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buf(v))), b => b.toString(16).padStart(2, "0")).join("");
