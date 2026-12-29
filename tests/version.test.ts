/**
 * Laufende Version: Kennung aus CHANGELOG.md, Commit und Bauzeit aus der
 * Umgebung des Images, Anzeige in Menüs und Administration.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AccountMenu, BottomNav } from "@/components/nav-links";
import { BuildSection } from "@/components/release-notes/build-section";
import { appVersion, buildInfo } from "@/lib/version";
import { serverInfo } from "@/mcp/register";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const root = path.join(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const signOut = async () => {};

describe("Version", () => {
  it("ist die oberste Versionsüberschrift aus CHANGELOG.md", () => {
    const first = /^## (\d{4}-\d{2}-\d{2}\.\d+) — /m.exec(read("CHANGELOG.md"))?.[1];
    expect(first).toBeTruthy();
    expect(appVersion()).toBe(first);
  });

  it("nennt der MCP-Server als seine Version", () => {
    expect(serverInfo()).toMatchObject({ name: "digital-brain", version: appVersion() });
  });
});

describe("buildInfo", () => {
  it("kürzt den Commit auf 7 Zeichen und liest die Bauzeit", () => {
    const b = buildInfo({ APP_COMMIT: "E0AEE94c0ffee0123456789abcdef0123456789a", APP_BUILD_TIME: "2026-12-29T17:08:00Z" });
    expect(b.commit).toBe("e0aee94");
    expect(b.builtAt?.toISOString()).toBe("2026-12-29T17:08:00.000Z");
  });

  it("ohne, mit leeren oder unbrauchbaren Werten: null statt Fehler", () => {
    const none = { commit: null, builtAt: null };
    expect(buildInfo({})).toEqual(none);
    expect(buildInfo({ APP_COMMIT: "", APP_BUILD_TIME: " " })).toEqual(none);
    expect(buildInfo({ APP_COMMIT: "<b>main</b>", APP_BUILD_TIME: "gestern" })).toEqual(none);
  });
});

describe("Anzeige", () => {
  const section = (env: Record<string, string>) =>
    renderToStaticMarkup(createElement(BuildSection, { version: "2026-12-29.6", build: buildInfo(env), className: "" }));

  it("Administration: Commit und Bauzeit (deutsche Zeit)", () => {
    const html = section({ APP_COMMIT: "e0aee94c0ffee", APP_BUILD_TIME: "2026-12-29T17:08:00Z" });
    expect(html).toContain("2026-12-29.6");
    expect(html).toContain("<code>e0aee94</code>");
    expect(html).toContain("18:08");
    expect(html).not.toContain("lokaler Stand");
  });

  it("Administration ohne Werte: „lokaler Stand“; nur ein Wert: der andere „unbekannt“", () => {
    expect(section({})).toContain("lokaler Stand");
    const html = section({ APP_COMMIT: "e0aee94" });
    expect(html).not.toContain("lokaler Stand");
    expect(html).toContain("unbekannt");
  });

  it("Konto-Menü: Zeile unter der E-Mail-Adresse, ohne Version keine Zeile", () => {
    const menu = (version: string | null) =>
      renderToStaticMarkup(createElement(AccountMenu, { name: "Anna", email: "anna@example.org", version, items: [], signOut }));
    const html = menu("2026-12-29.6");
    expect(html.indexOf("Version 2026-12-29.6")).toBeGreaterThan(html.lastIndexOf("anna@example.org"));
    expect(menu(null)).not.toContain("Version");
  });

  it("„Mehr“ am Handy nennt sie ebenfalls", () => {
    const html = renderToStaticMarkup(createElement(BottomNav, { items: [], more: [], version: "2026-12-29.6", signOut }));
    expect(html).toContain("Version 2026-12-29.6");
  });
});

describe("Bau des Images", () => {
  it("Workflow übergibt genau die Argumente, die das Dockerfile als Umgebung setzt", () => {
    const docker = read("Dockerfile");
    const workflow = read(".github/workflows/images.yml");
    for (const name of ["APP_COMMIT", "APP_BUILD_TIME"]) {
      expect(docker, name).toMatch(new RegExp(`^ARG ${name}=`, "m"));
      expect(docker, name).toContain(`${name}=$${name}`);
      expect(workflow, name).toMatch(new RegExp(`^\\s+${name}=\\$\\{\\{`, "m"));
    }
  });

  it("die Compose-Dateien setzen sie nicht (leere Werte überschrieben die des Images)", () => {
    expect(read("docker-compose.yml")).not.toMatch(/APP_COMMIT|APP_BUILD_TIME/);
  });
});
