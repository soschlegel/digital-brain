/**
 * Hauptpunkte der Navigation und ihre Schalter (docs/komponenten/oberflaeche.md#navigation-selbst-bestimmen).
 * Rein und ohne Abhängigkeiten außer zod und start-view — Layout, Einstellungsseite und
 * Tests nutzen dieselbe Liste.
 *
 * Gespeichert wird nur die Abweichung vom Standard (`navHidden` für
 * ausgeschaltete Standardpunkte, `navShown` für eingeschaltete
 * Zusatzpunkte). So erscheinen später neue Standardpunkte auch bei Personen,
 * die schon etwas umgestellt haben.
 */
import { z } from "zod";

import { FULL_OVERVIEW_HREF } from "./start-view";

export const NAV_KEYS = ["uebersicht", "heute", "aufgaben", "notizen", "posteingang", "projekte", "transfer", "freigaben", "suche", "hilfe"] as const;
export type NavKey = (typeof NAV_KEYS)[number];

export type NavItemDef = {
  key: NavKey;
  label: string;
  /** Kurze Erklärung unter dem Schalter. */
  hint: string;
  href: string;
  /** Standard: sichtbar. */
  defaultOn: boolean;
  /** Nicht abschaltbar (Startseite). */
  fixed?: boolean;
  /**
   * Nur, wenn die Funktion verfügbar ist: `inbox` = Posteingang eingeschaltet
   * und verbunden, `shares` = öffentliche Teilen-Links in der Instanz an.
   */
  requires?: "inbox" | "shares";
  /** Weitere Suchwörter für den Schnellwechsler (Strg K). */
  keywords?: readonly string[];
};

/** Reihenfolge = Reihenfolge in der Seitenleiste. */
export const NAV_ITEMS: readonly NavItemDef[] = [
  { key: "uebersicht", label: "Übersicht", hint: "Startseite mit Fälligem und zuletzt Geändertem", href: "/", defaultOn: true, fixed: true },
  { key: "heute", label: "Heute", hint: "Heute fällige und überfällige Aufgaben", href: "/#heute", defaultOn: true },
  { key: "aufgaben", label: "Aufgaben", hint: "Alle Aufgaben aus allen Projekten, mit Filtern", href: "/aufgaben", defaultOn: true },
  { key: "notizen", label: "Notizen", hint: "Alle Notizen in drei Spalten", href: "/notizen", defaultOn: true },
  { key: "posteingang", label: "Posteingang", hint: "E-Mails aus deinem Postfach übernehmen", href: "/posteingang", defaultOn: true, requires: "inbox" },
  { key: "projekte", label: "Projekte", hint: "Liste aller Projekte", href: "/projekte", defaultOn: true },
  { key: "transfer", label: "Transfer", hint: "Ablage zwischen deinen Geräten", href: "/transfer", defaultOn: true },
  {
    key: "freigaben",
    label: "Freigaben",
    hint: "Deine öffentlichen Links mit Adresse und QR-Code",
    href: "/freigaben",
    defaultOn: true,
    requires: "shares",
    // Früher „Einstellungen → Geteilte Links“: alte Suchwörter führen weiter hierher.
    keywords: ["Geteilte Links", "öffentlich", "teilen", "Freigabe", "widerrufen", "Passwort", "Link", "QR-Code", "Adresse"],
  },
  { key: "suche", label: "Suche", hint: "Eigener Eintrag zusätzlich zu Strg K", href: "/suche", defaultOn: true },
  { key: "hilfe", label: "Hilfe", hint: "Anleitungen zu allen Bereichen (sonst im Konto-Menü)", href: "/hilfe", defaultOn: false },
];

export const navKeyField = z.enum(NAV_KEYS);

export type NavPrefs = { navHidden: readonly string[]; navShown: readonly string[] };
export type NavContext = { inbox: boolean; /** Öffentliche Teilen-Links eingeschaltet (lib/shares/settings.ts). */ shares: boolean };

/** Steht der Punkt bei dieser Person in der Navigation (ohne Rücksicht auf Verfügbarkeit)? */
export function isNavOn(item: NavItemDef, prefs: NavPrefs): boolean {
  if (item.fixed) return true;
  return item.defaultOn ? !prefs.navHidden.includes(item.key) : prefs.navShown.includes(item.key);
}

/** Punkte, die es für diese Person überhaupt gibt (Posteingang nur eingeschaltet und verbunden, Freigaben nur eingeschaltet). */
export function availableNavItems(ctx: NavContext): NavItemDef[] {
  return NAV_ITEMS.filter((it) => !it.requires || ctx[it.requires]);
}

/** Sichtbare Punkte in der Reihenfolge der Seitenleiste. */
export function visibleNavKeys(prefs: NavPrefs, ctx: NavContext): NavKey[] {
  return availableNavItems(ctx)
    .filter((it) => isNavOn(it, prefs))
    .map((it) => it.key);
}

/**
 * Neue Abweichungen nach dem Umschalten eines Punkts. Feste Punkte lassen
 * sich nicht abschalten (Fehler statt still nichts zu tun).
 */
export function toggleNav(prefs: NavPrefs, key: NavKey, on: boolean): { navHidden: NavKey[]; navShown: NavKey[] } {
  const item = NAV_ITEMS.find((it) => it.key === key)!;
  if (item.fixed && !on) throw new Error("Dieser Punkt lässt sich nicht ausblenden.");
  const clean = (list: readonly string[]) => list.filter((k): k is NavKey => (NAV_KEYS as readonly string[]).includes(k) && k !== key);
  const navHidden = clean(prefs.navHidden);
  const navShown = clean(prefs.navShown);
  if (item.defaultOn && !on) navHidden.push(key);
  if (!item.defaultOn && on) navShown.push(key);
  return { navHidden, navShown };
}

/** Höchstzahl der Punkte in der unteren Leiste am Handy (dazu „Neu“ und „Mehr“). */
// Drei Hauptpunkte + „Neu“ in der Mitte + „Mehr“ = fünf Einträge; mit vier Punkten wären es sechs und „Neu“ säße nicht mehr mittig.
export const BOTTOM_MAX = 3;

/**
 * Vorrang in der unteren Leiste. „Heute“ fehlt: Es ist ein Sprung auf die
 * Übersicht, deren Zähler am Punkt „Übersicht“ steht. „Aufgaben“ steht vorn
 * (Alltagsweg am Handy: Aufgabe sehen und abhaken), „Suche“ hinten — die
 * Lupe oben öffnet den Schnellwechsler samt Volltextsuche ohnehin. Gespeichert
 * wird nur, welche Punkte sichtbar sind (`navHidden`/`navShown`), nicht die
 * Leiste selbst: Eine geänderte Reihenfolge gilt also ohne Migration für
 * alle, ausgeblendete Punkte bleiben ausgeblendet. „Freigaben“ steht weit
 * hinten — selten gebraucht, am Handy unter „Mehr“.
 */
const BOTTOM_ORDER: readonly NavKey[] = ["uebersicht", "aufgaben", "notizen", "projekte", "transfer", "suche", "posteingang", "freigaben", "hilfe"];

/** Untere Leiste: die ersten `BOTTOM_MAX` sichtbaren Punkte, der Rest steht unter „Mehr“. */
export function splitBottomNav(visible: readonly NavKey[]): { bar: NavKey[]; more: NavKey[] } {
  const ordered = BOTTOM_ORDER.filter((k) => visible.includes(k));
  return { bar: ordered.slice(0, BOTTOM_MAX), more: ordered.slice(BOTTOM_MAX) };
}

/** Gehört die Seite `pathname` zum Navigationsziel `href`? „/“ nur genau. */
export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Wann ein Punkt der Seitenleiste als aktuelle Seite gilt:
 * - `prefix` (Standard): die Adresse und alles darunter, `exact`: nur sie, `never`: nie (Sprung `/#heute`),
 * - `calm` / `full`: ruhige bzw. ganze Übersicht. Mit der ruhigen Startansicht
 *   teilen sich beide den Pfad `/`; welche zu sehen ist, sagt `?ansicht=alles`.
 */
export type NavMatch = "prefix" | "exact" | "never" | "calm" | "full";

/** Ist die ganze Übersicht ausdrücklich gewählt (`/?ansicht=alles`, wie `showCalm` in start-view.ts)? */
export function isFullOverviewOpen(pathname: string, ansicht: string | null | undefined): boolean {
  return pathname === "/" && ansicht === "alles";
}

export function isSideItemCurrent(pathname: string, ansicht: string | null | undefined, it: { href: string; current?: NavMatch }): boolean {
  switch (it.current) {
    case "never":
      return false;
    case "exact":
      return pathname === it.href;
    case "calm":
      return pathname === "/" && !isFullOverviewOpen(pathname, ansicht);
    case "full":
      return isFullOverviewOpen(pathname, ansicht);
    default:
      return isNavActive(pathname, it.href);
  }
}

/** Seiten einer einzelnen Notiz in einem Projekt oder Topic (lesen, bearbeiten, Versionen, neu). */
const NOTE_PAGE = /^\/projekte\/[^/]+(?:\/topics\/[^/]+)?\/notizen\/[^/]+/;

/**
 * Ist die Schnelleingabe über „Neu“ geöffnet (`/?schnellnotiz=1`, auch die
 * Verknüpfungen der installierten App)? Dann gilt „Neu“ als aktuelle Seite.
 */
export function isQuickNewOpen(pathname: string, schnellnotiz: string | null | undefined): boolean {
  return pathname === "/" && Boolean(schnellnotiz);
}

/**
 * Markierung der unteren Leiste: welcher Punkt der Leiste und welcher unter
 * „Mehr“ gilt als aktuelle Seite (je der genaueste, sonst null).
 *
 * Seiten unter /projekte gehören zu „Projekte“, und das liegt am Handy meist
 * unter „Mehr“. Bei einer geöffneten Notiz wirkte das markierte „Mehr“ neben
 * dem „Mehr“-Knopf der Notiz verwirrend; steht „Notizen“ in der Leiste, gilt
 * deshalb dieser Punkt — und „Mehr“ bleibt unmarkiert. Listen, Dateien und
 * alles andere im Projekt bleiben bei „Projekte“.
 *
 * `calmFull`: ruhige Startansicht eingestellt, aber die ganze Übersicht offen.
 * Der erste Punkt heißt dann „Heute“ und führt zur ruhigen Ansicht, die man
 * gerade nicht sieht — markiert ist deshalb „Übersicht“ unter „Mehr“.
 */
export function bottomNavCurrent(
  pathname: string,
  bar: readonly string[],
  more: readonly string[],
  quickNew = false,
  calmFull = false,
): { bar: string | null; more: string | null } {
  // Schnelleingabe über „Neu“ offen: dann ist „Neu“ markiert, nicht „Übersicht“.
  if (quickNew) return { bar: null, more: null };
  if (calmFull) return { bar: null, more: more.find((h) => h === FULL_OVERVIEW_HREF) ?? null };
  if (bar.includes("/notizen") && NOTE_PAGE.test(pathname)) return { bar: "/notizen", more: null };
  const best = (hrefs: readonly string[]) => hrefs.filter((h) => isNavActive(pathname, h)).sort((a, b) => b.length - a.length)[0] ?? null;
  return { bar: best(bar), more: best(more) };
}
