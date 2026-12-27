import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { fullTextHref, likeEscape, matchPages, matchProjects, matchTopics, recentPlaces } from "@/lib/navigation/switcher";
import { availableNavItems, BOTTOM_MAX, bottomNavCurrent, isFullOverviewOpen, isQuickNewOpen, isSideItemCurrent, NAV_ITEMS, splitBottomNav, toggleNav, visibleNavKeys } from "@/lib/preferences/nav";
import { FULL_OVERVIEW_HREF } from "@/lib/preferences/start-view";
import { currentSettingsHref, filterSettings, settingsEntries } from "@/lib/preferences/settings-entries";
import { themeAttribute, themeOf } from "@/lib/preferences/theme";
import { PROJECT_ICON_LABEL, PROJECT_ICONS, projectIconField, projectIconOf } from "@/lib/projects/icons";

describe("Navigation selbst bestimmen", () => {
  const none = { navHidden: [], navShown: [] };

  it("Standard: wie bisher plus Suche; Posteingang nur verbunden; Hilfe erst zugeschaltet", () => {
    expect(visibleNavKeys(none, { inbox: false, shares: false })).toEqual(["uebersicht", "heute", "aufgaben", "notizen", "projekte", "transfer", "suche"]);
    expect(visibleNavKeys(none, { inbox: true, shares: false })).toContain("posteingang");
    expect(visibleNavKeys({ navHidden: [], navShown: ["hilfe"] }, { inbox: false, shares: false })).toContain("hilfe");
  });

  it("Freigaben: nur bei eingeschalteten öffentlichen Links, Standard an, zwischen Transfer und Suche", () => {
    expect(visibleNavKeys(none, { inbox: false, shares: true })).toEqual(["uebersicht", "heute", "aufgaben", "notizen", "projekte", "transfer", "freigaben", "suche"]);
    expect(availableNavItems({ inbox: false, shares: false }).map((i) => i.key)).not.toContain("freigaben");
    // Auch wer „Freigaben“ ausgeblendet hat, sieht es bei ausgeschaltetem Schalter erst recht nicht — und eingeschaltet wirkt das Ausblenden.
    expect(visibleNavKeys({ navHidden: ["freigaben"], navShown: [] }, { inbox: false, shares: true })).not.toContain("freigaben");
    expect(toggleNav(none, "freigaben", false)).toEqual({ navHidden: ["freigaben"], navShown: [] });
    expect(NAV_ITEMS.find((i) => i.key === "freigaben")).toMatchObject({ href: "/freigaben", label: "Freigaben", defaultOn: true, requires: "shares" });
  });

  it("Schnellwechsler: alte Suchwörter „Geteilte Links“ führen zu Freigaben", () => {
    const pages = availableNavItems({ inbox: false, shares: true }).map((it) => ({ label: it.label, href: it.href, group: "Bereiche" as const, keywords: [it.hint, ...(it.keywords ?? [])] }));
    expect(matchPages(pages, "geteilte links").map((p) => p.href)).toEqual(["/freigaben"]);
    expect(matchPages(pages, "qr").map((p) => p.href)).toEqual(["/freigaben"]);
    expect(matchPages(pages, "freigabe").map((p) => p.href)).toContain("/freigaben");
  });

  it("Umschalten speichert nur Abweichungen; Übersicht bleibt", () => {
    let p = toggleNav(none, "notizen", false);
    expect(p).toEqual({ navHidden: ["notizen"], navShown: [] });
    p = toggleNav(p, "notizen", false);
    expect(p.navHidden).toEqual(["notizen"]);
    p = toggleNav(p, "hilfe", true);
    expect(p).toEqual({ navHidden: ["notizen"], navShown: ["hilfe"] });
    expect(toggleNav(p, "notizen", true).navHidden).toEqual([]);
    expect(() => toggleNav(p, "uebersicht", false)).toThrow();
    expect(NAV_ITEMS.filter((i) => i.fixed).map((i) => i.key)).toEqual(["uebersicht"]);
  });

  it("Untere Leiste: höchstens drei, Rest unter „Mehr“, „Heute“ nie unten", () => {
    // Standard: Übersicht, Aufgaben, Notizen; „Suche“ unter „Mehr“ (oben steht die Lupe).
    expect(splitBottomNav(visibleNavKeys(none, { inbox: true, shares: false }))).toEqual({ bar: ["uebersicht", "aufgaben", "notizen"], more: ["projekte", "transfer", "suche", "posteingang"] });
    // „Freigaben“ verdrängt keinen der drei Punkte, es steht unter „Mehr“.
    expect(splitBottomNav(visibleNavKeys(none, { inbox: true, shares: true }))).toEqual({
      bar: ["uebersicht", "aufgaben", "notizen"],
      more: ["projekte", "transfer", "suche", "posteingang", "freigaben"],
    });
    // Eigene Wahl bleibt: Ausgeblendetes kommt nie in die Leiste, der nächste Punkt rückt nach.
    const noNotes = splitBottomNav(visibleNavKeys({ navHidden: ["notizen", "aufgaben"], navShown: [] }, { inbox: false, shares: true }));
    expect(noNotes.bar).toEqual(["uebersicht", "projekte", "transfer"]);
    expect(noNotes.more).not.toContain("aufgaben");
    // Wer früher „Suche“ ausgeblendet hatte, sieht sie auch unter „Mehr“ nicht.
    expect(splitBottomNav(visibleNavKeys({ navHidden: ["suche"], navShown: [] }, { inbox: false, shares: false })).more).not.toContain("suche");
    expect(noNotes.bar.length).toBeLessThanOrEqual(BOTTOM_MAX);
    expect(splitBottomNav(["uebersicht", "heute"]).bar).toEqual(["uebersicht"]);
  });

  it("Untere Leiste: Markierung der aktuellen Seite", () => {
    const bar = ["/", "/aufgaben", "/notizen"];
    const more = ["/projekte", "/transfer", "/einstellungen", "/verwaltung", "/verwaltung/benutzer"];
    // Eine Notiz im Projekt oder Topic markiert „Notizen“, nicht „Mehr“ (Projekte).
    expect(bottomNavCurrent("/projekte/haus/notizen/abc", bar, more)).toEqual({ bar: "/notizen", more: null });
    expect(bottomNavCurrent("/projekte/haus/topics/keller/notizen/abc/bearbeiten", bar, more)).toEqual({ bar: "/notizen", more: null });
    // Die Notizliste, Dateien und die Projektübersicht bleiben bei „Projekte“.
    expect(bottomNavCurrent("/projekte/haus/notizen", bar, more)).toEqual({ bar: null, more: "/projekte" });
    expect(bottomNavCurrent("/projekte/haus/dateien/xyz", bar, more)).toEqual({ bar: null, more: "/projekte" });
    // Ohne „Notizen“ in der Leiste: wie bisher „Mehr“.
    expect(bottomNavCurrent("/projekte/haus/notizen/abc", ["/", "/aufgaben", "/projekte"], ["/transfer"])).toEqual({ bar: "/projekte", more: null });
    expect(bottomNavCurrent("/projekte/haus/notizen/abc", ["/", "/aufgaben", "/transfer"], more)).toEqual({ bar: null, more: "/projekte" });
    // Schnelleingabe über „Neu“ (/?schnellnotiz=1): „Neu“ statt „Übersicht“.
    expect(isQuickNewOpen("/", "1")).toBe(true);
    expect(isQuickNewOpen("/", null)).toBe(false);
    expect(isQuickNewOpen("/aufgaben", "1")).toBe(false);
    expect(bottomNavCurrent("/", bar, more, true)).toEqual({ bar: null, more: null });
    expect(bottomNavCurrent("/", bar, more)).toEqual({ bar: "/", more: null });
    // Je der genaueste Eintrag; „/“ nur genau.
    expect(bottomNavCurrent("/verwaltung/benutzer/1", bar, more)).toEqual({ bar: null, more: "/verwaltung/benutzer" });
    expect(bottomNavCurrent("/", bar, more)).toEqual({ bar: "/", more: null });
    expect(bottomNavCurrent("/notizen", bar, more)).toEqual({ bar: "/notizen", more: null });
    // Ruhig eingestellt, ganze Übersicht offen: „Heute“ (= „/“) ist nicht, was man sieht, sondern „Übersicht“ unter „Mehr“.
    const calmMore = [FULL_OVERVIEW_HREF, ...more];
    expect(bottomNavCurrent("/", bar, calmMore, false, true)).toEqual({ bar: null, more: FULL_OVERVIEW_HREF });
    // Auf der ruhigen Ansicht und anderswo markiert der Punkt nichts; „Neu“ geht vor.
    expect(bottomNavCurrent("/", bar, calmMore)).toEqual({ bar: "/", more: null });
    expect(bottomNavCurrent("/transfer", bar, calmMore)).toEqual({ bar: null, more: "/transfer" });
    expect(bottomNavCurrent("/", bar, calmMore, true, true)).toEqual({ bar: null, more: null });
  });

  it("Seitenleiste mit ruhiger Startansicht: markiert ist die Ansicht, die man sieht", () => {
    const heute = { href: "/", current: "calm" } as const;
    const uebersicht = { href: "/?ansicht=alles", current: "full" } as const;
    const marked = (pathname: string, ansicht: string | null) => [heute, uebersicht].filter((it) => isSideItemCurrent(pathname, ansicht, it));
    expect(marked("/", null)).toEqual([heute]);
    expect(marked("/", "alles")).toEqual([uebersicht]);
    // Unbekannter Wert zeigt die ruhige Ansicht (wie `showCalm`).
    expect(marked("/", "sonstwas")).toEqual([heute]);
    expect(marked("/aufgaben", "alles")).toEqual([]);
    expect(isFullOverviewOpen("/aufgaben", "alles")).toBe(false);
  });

  it("Seitenleiste sonst: genau, darunterliegende Seiten oder nie", () => {
    expect(isSideItemCurrent("/", "alles", { href: "/", current: "exact" })).toBe(true);
    expect(isSideItemCurrent("/", null, { href: "/#heute", current: "never" })).toBe(false);
    expect(isSideItemCurrent("/projekte/haus", null, { href: "/projekte", current: "exact" })).toBe(false);
    expect(isSideItemCurrent("/hilfe/notizen", null, { href: "/hilfe" })).toBe(true);
  });
});

describe("Einstellungsleiste", () => {
  it("„Geteilte Links“ steht nicht mehr in den Einstellungen (jetzt Hauptmenü „Freigaben“)", () => {
    const all = settingsEntries({ calendar: true, mail: true, admin: true });
    expect(all.map((e) => e.href)).not.toContain("/einstellungen/geteilte-links");
    expect(all.map((e) => e.label)).not.toContain("Geteilte Links");
  });

  it("Gruppen je nach Recht und eingeschalteten Funktionen", () => {
    const user = settingsEntries({ calendar: false, mail: false, admin: false });
    expect(new Set(user.map((e) => e.group))).toEqual(new Set(["persoenlich", "verbindungen"]));
    expect(user.map((e) => e.href)).not.toContain("/einstellungen/kalender");
    const all = settingsEntries({ calendar: true, mail: true, admin: true });
    expect(all.filter((e) => e.group === "instanz").map((e) => e.href)).toEqual([
      "/verwaltung",
      "/verwaltung/benutzer",
      "/verwaltung/ki",
      "/verwaltung/private-projekte",
      "/verwaltung#betreiber",
    ]);
    expect(all.map((e) => e.href)).toEqual(expect.arrayContaining(["/einstellungen/kalender", "/einstellungen/posteingang"]));
  });

  it("Suche nach Bezeichnung und Stichworten, ohne Umlaut- und Großschreibung", () => {
    const all = settingsEntries({ calendar: true, mail: true, admin: true });
    expect(filterSettings(all, "Passwort").map((e) => e.label)).toEqual(["Sicherheit (Zwei-Faktor)"]);
    expect(filterSettings(all, "zwei faktor").map((e) => e.label)).toEqual(["Sicherheit (Zwei-Faktor)"]);
    expect(filterSettings(all, "dunkel").map((e) => e.label)).toEqual(["Darstellung"]);
    expect(filterSettings(all, "MENUE").map((e) => e.label)).toEqual(["Navigation"]);
    expect(filterSettings(all, "impressum").map((e) => e.label)).toEqual(["Betreiber und Rechtliches"]);
    expect(filterSettings(all, "transkription").map((e) => e.label)).toEqual(["Administration"]);
    expect(filterSettings(all, "")).toHaveLength(all.length);
    expect(filterSettings(all, "gibt es nicht")).toEqual([]);
  });

  it("Aktueller Eintrag: genauester, Administration nur exakt, Anker nie", () => {
    const all = settingsEntries({ calendar: true, mail: true, admin: true });
    expect(currentSettingsHref("/einstellungen/api-keys/abc", all)).toBe("/einstellungen/api-keys");
    expect(currentSettingsHref("/verwaltung", all)).toBe("/verwaltung");
    expect(currentSettingsHref("/verwaltung/benutzer/x", all)).toBe("/verwaltung/benutzer");
    expect(currentSettingsHref("/einstellungen", all)).toBe("/einstellungen/profil");
  });
});

describe("Farbschema", () => {
  it("Cookie tolerant lesen, Attribut nur bei fester Wahl", () => {
    expect(themeOf("dunkel")).toBe("dunkel");
    expect(themeOf("hell")).toBe("hell");
    for (const v of [undefined, null, "", "dark", "system", "<x>"]) expect(themeOf(v)).toBe("system");
    expect(themeAttribute("system")).toBeUndefined();
    expect(themeAttribute("dunkel")).toBe("dunkel");
  });

  it("Feste Wahl „Dunkel“ hat dieselben Werte wie das Dunkel des Systems", () => {
    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const vars = (src: string) => [...src.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => `${m[1]}=${m[2].trim()}`);
    const media = css.indexOf("@media (prefers-color-scheme: dark)");
    const fixed = css.indexOf(':root[data-theme="dunkel"] {');
    expect(media).toBeGreaterThan(0);
    expect(fixed).toBeGreaterThan(media);
    const a = vars(css.slice(media, fixed));
    const b = vars(css.slice(fixed, css.indexOf("}", fixed)));
    expect(a.length).toBeGreaterThan(10);
    expect(b).toEqual(a);
  });
});

describe("Projektsymbole", () => {
  it("nur Schlüssel der Liste, „keins“/leer = keins, Unbekanntes aus der DB = keins", () => {
    expect(PROJECT_ICONS.length).toBeGreaterThanOrEqual(20);
    expect(PROJECT_ICONS.length).toBeLessThanOrEqual(30);
    for (const i of PROJECT_ICONS) expect(PROJECT_ICON_LABEL[i]).toBeTruthy();
    expect(projectIconField.parse("garten")).toBe("garten");
    expect(projectIconField.parse(" haus ")).toBe("haus");
    expect(projectIconField.parse("")).toBeNull();
    expect(projectIconField.parse("keins")).toBeNull();
    for (const bad of ["Garten", "<svg/>", "data:image/svg+xml,x", "../x", "blume"]) expect(projectIconField.safeParse(bad).success, bad).toBe(false);
    expect(projectIconOf({ icon: "code" })).toBe("code");
    expect(projectIconOf({ icon: "zauberstab" })).toBeNull();
    expect(projectIconOf({ icon: null })).toBeNull();
  });

  it("jedes Symbol hat eine Form", () => {
    const src = readFileSync(path.join(process.cwd(), "components/shell/project-icons.tsx"), "utf8");
    for (const i of PROJECT_ICONS) expect(src, i).toMatch(new RegExp(`\\n  ${i}: `));
  });
});

describe("Schnellwechsler: Treffer aus der Navigation", () => {
  const projects = [
    { id: "p1", slug: "garten", name: "Garten", lastVisit: 10, topics: [{ id: "t1", slug: "beete", name: "Beete", lastVisit: 30 }] },
    { id: "p2", slug: "bier", name: "Biergarten", lastVisit: null, topics: [{ id: "t2", slug: "fass", name: "Fässer", lastVisit: 20 }] },
    { id: "p3", slug: "haus", name: "Haus", lastVisit: null, topics: [] },
  ];

  it("Projekte und Topics nach Namen, Wortanfang zuerst; Topic auch über „Projekt Topic“", () => {
    expect(matchProjects(projects, "gar").map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(matchProjects(projects, "")).toEqual([]);
    expect(matchTopics(projects, "faesser").map((t) => t.topic.id)).toEqual(["t2"]);
    expect(matchTopics(projects, "garten beete").map((t) => t.topic.id)).toEqual(["t1"]);
  });

  it("Seiten über Stichworte; Zuletzt besucht; Volltextsuche", () => {
    const pages = [
      { label: "Sicherheit (Zwei-Faktor)", href: "/einstellungen/sicherheit", group: "Einstellungen" as const, keywords: ["Passwort"] },
      { label: "Transfer", href: "/transfer", group: "Bereiche" as const, keywords: [] },
    ];
    expect(matchPages(pages, "passwort").map((p) => p.href)).toEqual(["/einstellungen/sicherheit"]);
    expect(recentPlaces(projects).map((r) => r.topic?.id ?? r.project.id)).toEqual(["t1", "t2", "p1"]);
    expect(fullTextHref(" a&b ")).toBe("/suche?q=a%26b");
  });

  it("LIKE-Platzhalter werden Text", () => {
    expect(likeEscape("100%_a\\b")).toBe("100\\%\\_a\\\\b");
  });
});
