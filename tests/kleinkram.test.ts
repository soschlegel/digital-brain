/**
 * Kleine Korrekturen: Hinweis bei ausgeschalteten Teilen-Links (nur Admins),
 * Etikett „Verwalten (archiviert)“, Lesebreite der Markdown-Darstellung.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access";
import { Markdown } from "@/components/content/markdown";
import { PublicShareOffHint } from "@/components/shares/share-badge";
import { ARCHIVED_MANAGER_LABEL, RoleTag } from "@/components/role-tag";
import type { Db } from "@/lib/prisma";
import { showPublicSharingOffHint } from "@/lib/shares/settings";

/** Minimale Datenbank-Attrappe: nur der Instanz-Schalter. */
const dbWith = (enabled: boolean | null): Db =>
  ({ instanceSetting: { findUnique: async () => (enabled === null ? null : { value: enabled }) } }) as unknown as Db;

const session = (userRole: "ADMIN" | "USER"): Actor => ({ kind: "session", userId: "u1", userRole }) as Actor;
const apiKey = { kind: "apiKey", userId: "u1", userRole: "ADMIN", keyId: "k1", scopes: [], canTopicCreate: false } as unknown as Actor;

describe("Hinweis „Öffentlich teilen ist ausgeschaltet“", () => {
  it("Admin sieht ihn, solange der Schalter aus oder nie gesetzt ist", async () => {
    expect(await showPublicSharingOffHint(session("ADMIN"), dbWith(false))).toBe(true);
    expect(await showPublicSharingOffHint(session("ADMIN"), dbWith(null))).toBe(true);
  });

  it("Admin sieht ihn nicht, wenn die Funktion eingeschaltet ist", async () => {
    expect(await showPublicSharingOffHint(session("ADMIN"), dbWith(true))).toBe(false);
  });

  it("Nicht-Admins und API-Keys sehen nie etwas", async () => {
    expect(await showPublicSharingOffHint(session("USER"), dbWith(false))).toBe(false);
    expect(await showPublicSharingOffHint(apiKey, dbWith(false))).toBe(false);
  });

  it("Darstellung: Text und Link zur Einstellung, ohne show nichts", () => {
    const html = renderToStaticMarkup(createElement(PublicShareOffHint, { show: true }));
    expect(html).toContain("Öffentlich teilen ist ausgeschaltet");
    expect(html).toContain('href="/verwaltung#oeffentliche-links"');
    expect(renderToStaticMarkup(createElement(PublicShareOffHint, { show: false }))).toBe("");
  });
});

describe("Rollen-Etikett", () => {
  const text = (props: Parameters<typeof RoleTag>[0]) => renderToStaticMarkup(createElement(RoleTag, props));

  it("Verwalter eines archivierten Projekts: „Verwalten (archiviert)“", () => {
    expect(ARCHIVED_MANAGER_LABEL).toBe("Verwalten (archiviert)");
    expect(text({ role: "VIEWER", archivedManager: true })).toContain("Verwalten (archiviert)");
    expect(text({ role: "VIEWER", compact: true, archivedManager: true })).toContain("Verwalten (archiviert)");
  });

  it("sonst unverändert (wirksame Rolle bleibt Lesen)", () => {
    expect(text({ role: "VIEWER" })).toContain("Lesen");
    expect(text({ role: "VIEWER" })).not.toContain("archiviert");
    expect(text({ role: "MANAGER" })).toContain("Verwalten");
    expect(text({ role: "NONE" })).toContain("nur einzelne Topics");
  });
});

describe("Lesebreite der Markdown-Darstellung", () => {
  const html = renderToStaticMarkup(createElement(Markdown, { children: "Text\n\n- Punkt\n\n1. Eins\n\n> Zitat\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\ncode\n```" }));

  it("Absätze, Listen und Zitate sind auf 75 Zeichen begrenzt", () => {
    for (const tag of ["p", "ul", "ol", "blockquote"]) expect(html).toMatch(new RegExp(`<${tag} class="[^"]*max-w-\\[75ch\\]`));
  });

  it("Tabellen und Code bleiben voll breit", () => {
    expect(html).not.toMatch(/<(table|pre|div class="my-3 overflow-x-auto")[^>]*max-w-\[75ch\]/);
  });
});
