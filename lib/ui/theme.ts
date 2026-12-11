// Theme preference (chunk 7U): a UI setting only, kept in a first-party cookie so the server
// renders the right theme without a flash, and in localStorage as a fallback.
export const THEMES = ["system", "light", "dark", "contrast"] as const;
export type Theme = typeof THEMES[number];
export const THEME_COOKIE = "rebatehq_theme";
export const isTheme = (value: unknown): value is Theme => typeof value === "string" && (THEMES as readonly string[]).includes(value);
export function currentTheme(): Theme {
  if (typeof document === "undefined") return "system";
  const value = document.documentElement.dataset.theme;
  return isTheme(value) ? value : "system";
}
/** `save: false` (the open Playground): the page changes, no cookie is written. */
export function applyTheme(theme: Theme, save = true) {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme; else root.dataset.theme = theme;
  if (save) document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  window.dispatchEvent(new CustomEvent("rebatehq-theme", { detail: theme }));
}

/** Accent colour (team chat, 11 Dec 2026): a preset over the light and dark themes (app/theme.css), kept the same way as the
 *  theme. "rust" is the brand default and sets no attribute; high contrast keeps its own accent. */
export const ACCENTS = ["rust", "blue", "green", "plum", "graphite"] as const;
export type Accent = typeof ACCENTS[number];
export const ACCENT_COOKIE = "rebatehq_accent";
export const isAccent = (value: unknown): value is Accent => typeof value === "string" && (ACCENTS as readonly string[]).includes(value);
export function currentAccent(): Accent {
  if (typeof document === "undefined") return "rust";
  const value = document.documentElement.dataset.accent;
  return isAccent(value) ? value : "rust";
}
/** `save: false` (the open Playground, which promises no cookie and nothing kept): the page changes, nothing is stored. */
export function applyAccent(accent: Accent, save = true) {
  const root = document.documentElement;
  if (accent === "rust") delete root.dataset.accent; else root.dataset.accent = accent;
  if (!save) return;
  document.cookie = `${ACCENT_COOKIE}=${accent}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  try { localStorage.setItem(ACCENT_COOKIE, accent); } catch { /* storage may be blocked; the cookie still holds it */ }
}
/** The Playground is a static page with no server to read the cookie, so the saved accent is applied once on load. */
export function restoreAccent() {
  if (typeof document === "undefined" || document.documentElement.dataset.accent) return;
  let saved: string | null = null;
  try { saved = localStorage.getItem(ACCENT_COOKIE); } catch { saved = null; }
  const fromCookie = document.cookie.split("; ").find(c => c.startsWith(ACCENT_COOKIE + "="))?.split("=")[1];
  const value = saved ?? fromCookie;
  if (isAccent(value) && value !== "rust") document.documentElement.dataset.accent = value;
}
