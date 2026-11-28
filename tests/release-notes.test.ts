import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { compareReleaseIds, formatReleaseDate, parseReleaseId, parseReleaseNotes, releasesSince, seenCookieName, type Release } from "@/lib/release-notes";
import { latestReleaseId, releaseNotes } from "@/lib/release-notes-data";

const SAMPLE = `# Änderungsprotokoll

Einleitung, wird übergangen.

<!--
## 1999-01-01.1 — im Kommentar, zählt nicht
-->

## 2026-11-22.2 — Zweites Release ([#12](https://github.com/example/repo/pull/12))

- Erster Punkt
  mit Fortsetzung
- Zweiter Punkt mit \`Code\`
- Für den Betrieb: Einzelner Hinweis
  über zwei Zeilen

Für den Betrieb (Update):

- Hinweis A
- Hinweis B

## 2026-11-22.1 — Erstes Release am Tag

Erstes Release.

* Stern als Aufzählung

## 2026-11-09.10 — Zweistellige Nummer

- Punkt
`;

describe("parseReleaseId / compareReleaseIds", () => {
  it("liest Datum und Nummer", () => {
    expect(parseReleaseId("2026-11-22.2")).toEqual({ date: "2026-11-22", seq: 2 });
    expect(parseReleaseId("2026-02-30.1")).toBeNull();
    expect(parseReleaseId("2026-11-22")).toBeNull();
    expect(parseReleaseId("2026-11-22.0")).toBeNull();
    expect(parseReleaseId("abc1234")).toBeNull();
  });

  it("ordnet nach Datum, dann nach Nummer (numerisch)", () => {
    expect(compareReleaseIds("2026-11-22.2", "2026-11-22.1")).toBeGreaterThan(0);
    expect(compareReleaseIds("2026-11-22.10", "2026-11-22.9")).toBeGreaterThan(0);
    expect(compareReleaseIds("2026-11-21.9", "2026-11-22.1")).toBeLessThan(0);
    expect(compareReleaseIds("2026-11-22.1", "2026-11-22.1")).toBe(0);
  });
});

describe("parseReleaseNotes", () => {
  it("liest Überschriften, Stichpunkte, Einleitung und Betreiberhinweise", () => {
    const { releases, errors } = parseReleaseNotes(SAMPLE);
    expect(errors).toEqual([]);
    expect(releases.map((r) => r.id)).toEqual(["2026-11-22.2", "2026-11-22.1", "2026-11-09.10"]);
    expect(releases[0]).toEqual({
      id: "2026-11-22.2",
      date: "2026-11-22",
      seq: 2,
      title: "Zweites Release",
      pr: 12,
      intro: [],
      items: ["Erster Punkt mit Fortsetzung", "Zweiter Punkt mit `Code`"],
      ops: ["Einzelner Hinweis über zwei Zeilen", "Hinweis A", "Hinweis B"],
    });
    expect(releases[1].intro).toEqual(["Erstes Release."]);
    expect(releases[1].items).toEqual(["Stern als Aufzählung"]);
    expect(releases[1].pr).toBeNull();
  });

  it("verträgt Windows-Zeilenenden", () => {
    const { releases, errors } = parseReleaseNotes(SAMPLE.replace(/\n/g, "\r\n"));
    expect(errors).toEqual([]);
    expect(releases).toHaveLength(3);
  });

  it("meldet Fehler und übergeht fehlerhafte Releases", () => {
    const { releases, errors } = parseReleaseNotes(
      [
        "## 2026-11-22.1 — Gut",
        "- Punkt",
        "## a1b2c3d — Commit-Kennung statt Datum",
        "- Punkt",
        "## 2026-11-23.1 — Ohne Punkte",
        "",
        "## 2026-11-21.1 — Freitext danach",
        "- Punkt",
        "Kein Stichpunkt",
      ].join("\n"),
    );
    // Wegen der Freitext-Zeile gibt es einen Fehler; das Release selbst bleibt lesbar.
    expect(releases.map((r) => r.id)).toEqual(["2026-11-22.1", "2026-11-21.1"]);
    expect(errors.join("\n")).toMatch(/Zeile 3: Überschrift/);
    expect(errors.join("\n")).toMatch(/Zeile 5: Release 2026-11-23.1 ohne Stichpunkte/);
    expect(errors.join("\n")).toMatch(/Zeile 9: nur Stichpunkte/);
  });

  it("verlangt eindeutige Kennungen, neueste zuerst — und sortiert trotzdem", () => {
    const { releases, errors } = parseReleaseNotes(
      ["## 2026-11-21.1 — Alt", "- a", "## 2026-11-22.1 — Neu", "- b", "## 2026-11-22.1 — Doppelt", "- c"].join("\n"),
    );
    expect(releases.map((r) => r.title)).toEqual(["Neu", "Alt"]);
    expect(errors).toHaveLength(2);
  });
});

describe("releasesSince (Auswahl für „Was ist neu?“)", () => {
  const rel = (id: string): Release => ({ id, date: id.slice(0, 10), seq: Number(id.slice(11)), title: id, pr: null, intro: [], items: ["x"], ops: [] });
  const all = ["2026-11-24.1", "2026-11-23.2", "2026-11-23.1", "2026-11-22.1", "2026-11-21.1"].map(rel);
  const ids = (r: { show: Release[] }) => r.show.map((x) => x.id);

  it("noch nichts gesehen: nur das neueste", () => {
    expect(ids(releasesSince(all, null))).toEqual(["2026-11-24.1"]);
    expect(ids(releasesSince(all, undefined))).toEqual(["2026-11-24.1"]);
    expect(ids(releasesSince(all, ""))).toEqual(["2026-11-24.1"]);
  });

  it("unlesbare Kennung: wie nichts gesehen", () => {
    expect(ids(releasesSince(all, "abc1234"))).toEqual(["2026-11-24.1"]);
  });

  it("neuestes schon gesehen: nichts", () => {
    expect(releasesSince(all, "2026-11-24.1")).toEqual({ show: [], more: 0 });
  });

  it("alle seit dem zuletzt gesehenen, neueste zuerst", () => {
    expect(ids(releasesSince(all, "2026-11-23.1"))).toEqual(["2026-11-24.1", "2026-11-23.2"]);
  });

  it("höchstens drei, der Rest als Zahl", () => {
    const r = releasesSince(all, "2026-11-21.1");
    expect(ids(r)).toEqual(["2026-11-24.1", "2026-11-23.2", "2026-11-23.1"]);
    expect(r.more).toBe(1);
  });

  it("Kennung aus der Zukunft (z. B. nach Zurückrollen): nichts Neues", () => {
    expect(releasesSince(all, "2027-01-01.1").show).toEqual([]);
  });

  it("ohne Releases: nichts", () => {
    expect(releasesSince([], null)).toEqual({ show: [], more: 0 });
  });
});

describe("Hilfsfunktionen", () => {
  it("schreibt das Datum aus", () => {
    expect(formatReleaseDate("2026-11-28")).toBe("28. November 2026");
  });

  it("Cookie-Name je Nutzer, nur harmlose Zeichen", () => {
    expect(seenCookieName("cmabc123")).toBe("db_neu_cmabc123");
    expect(seenCookieName("a;b=c d")).toBe("db_neu_abcd");
  });
});

describe("CHANGELOG.md im Repository", () => {
  const text = readFileSync(path.join(__dirname, "..", "CHANGELOG.md"), "utf8");
  const { releases, errors } = parseReleaseNotes(text);

  it("ist fehlerfrei und hat Einträge", () => {
    expect(errors).toEqual([]);
    expect(releases.length).toBeGreaterThan(0);
  });

  it("alle Überschriften haben das Format JJJJ-MM-TT.N — Kurztitel", () => {
    const headings = text.split(/\r?\n/).filter((l) => l.startsWith("## "));
    expect(headings.length).toBe(releases.length);
    for (const h of headings) expect(h, h).toMatch(/^## \d{4}-\d{2}-\d{2}\.[1-9]\d* — \S/);
  });

  it("Kennungen sind eindeutig und absteigend sortiert, so wie sie in der Datei stehen", () => {
    const ids = [...text.matchAll(/^## (\d{4}-\d{2}-\d{2}\.\d+) — /gm)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < ids.length; i++) expect(compareReleaseIds(ids[i - 1], ids[i]), `${ids[i - 1]} vor ${ids[i]}`).toBeGreaterThan(0);
  });

  it("die App liest dieselbe Datei (Laufzeit-Import)", () => {
    expect(releaseNotes()).toEqual(releases);
    expect(latestReleaseId()).toBe(releases[0].id);
  });

  it("jeder Eintrag hat Stichpunkte", () => {
    for (const r of releases) expect(r.items.length + r.ops.length, r.id).toBeGreaterThan(0);
  });
});
