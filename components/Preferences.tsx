"use client";
// Language and theme pickers (chunk 7U). Both are display settings kept in this browser only.
import { useEffect, useState } from "react";
import { LOCALES, LOCALE_NAMES, UNREVIEWED, isLocale, setLocale, t, useLocale, type Locale } from "@/lib/i18n";
import { ACCENTS, THEMES, applyAccent, applyTheme, currentAccent, currentTheme, isTheme, restoreAccent, type Accent, type Theme } from "@/lib/ui/theme";
import type { MessageKey } from "@/lib/i18n";
import styles from "./Preferences.module.css";
const THEME_LABEL: Record<Theme, MessageKey> = { system: "prefs.theme.system", light: "prefs.theme.light", dark: "prefs.theme.dark", contrast: "prefs.theme.contrast" };
const ACCENT_LABEL: Record<Accent, MessageKey> = { rust: "prefs.accent.rust", blue: "prefs.accent.blue", green: "prefs.accent.green", plum: "prefs.accent.plum", graphite: "prefs.accent.graphite" };
/** Settings › General: the accent colour as a row of swatches (a radio group), applied at once across the app. Each swatch
 *  shows its own colour through a data attribute styled in app/theme.css, so no colour is written here. */
export function AccentPicker({ className, demo = false }: { className?: string; demo?: boolean }) {
  const [accent, setAccent] = useState<Accent>("rust");
  useEffect(() => { if (!demo) restoreAccent(); setAccent(currentAccent()); }, [demo]);
  return <fieldset className={[styles.accent, className].filter(Boolean).join(" ")} data-testid="accent-picker">
    <legend>{t("prefs.accent")}</legend>
    <p className={styles.hint}>{t(demo ? "prefs.accent.hintDemo" : "prefs.accent.hint")}</p>
    <div className={styles.swatches}>
      {ACCENTS.map(a => <label key={a} className={styles.swatch} data-swatch={a}>
        <input type="radio" name="accent" value={a} checked={accent === a} data-testid={`accent-${a}`}
          onChange={() => { applyAccent(a, !demo); setAccent(a); }}/>
        <span className={styles.dot} aria-hidden="true"/>
        <span>{t(ACCENT_LABEL[a])}</span>
      </label>)}
    </div>
  </fieldset>;
}
/** Shown in the header. The pseudo-locale is offered only in the local test harness. */
export function Preferences({ pseudo = false, className, demo = false }: { pseudo?: boolean; className?: string; /** Open Playground: change the page, store nothing. */ demo?: boolean }) {
  const locale = useLocale(), [theme, setTheme] = useState<Theme>("system");
  useEffect(() => { setTheme(currentTheme()); restoreAccent(); }, []);
  const locales: Locale[] = pseudo ? [...LOCALES, "pseudo"] : [...LOCALES];
  return <div role="group" aria-label={t("prefs.group")} className={className} data-testid="preferences">
    <label>{t("prefs.language")}<select value={locale} data-testid="language" onChange={e => { if (isLocale(e.target.value)) setLocale(e.target.value, !demo); }}>
      {locales.map(l => <option key={l} value={l} lang={l === "pseudo" ? undefined : l}>{LOCALE_NAMES[l]}</option>)}
    </select></label>
    {UNREVIEWED.has(locale) && <p className={styles.hint} data-testid="language-draft">{t("prefs.unreviewed")}</p>}
    <label>{t("prefs.theme")}<select value={theme} data-testid="theme" onChange={e => { if (isTheme(e.target.value)) { applyTheme(e.target.value, !demo); setTheme(e.target.value); } }}>
      {THEMES.map(v => <option key={v} value={v}>{t(THEME_LABEL[v])}</option>)}
    </select></label>
  </div>;
}
