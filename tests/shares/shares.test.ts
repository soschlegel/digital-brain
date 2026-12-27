/**
 * Öffentliche Teilen-Links — reine Logik: Token, Passwort, Zugangs-Cookie,
 * Gültigkeit, Adressen in der öffentlichen Notiz, Regel 8 (lib/access).
 */
import { describe, expect, it } from "vitest";

import { canManagePublicShare, canSeePublicShareAddress, canSharePublicly, publicShareCovers, publicShareCreatorEntitled, publicTopicWhere, type Actor, type ProjectAccessContext } from "@/lib/access";
import { moveConfirmText } from "@/lib/content/move-text";
import { SHARE_QR_OPTIONS, shareQr, shareQrFileName } from "@/lib/shares/qr";
import { publicScene, publicUrlResolver } from "@/lib/shares/render";
import {
  generateShareToken,
  hashShareToken,
  hashSharePassword,
  isShareToken,
  SHARE_ACCESS_TTL_MS,
  shareExpiry,
  shareOpen,
  signShareAccess,
  verifyShareAccess,
  verifySharePassword,
} from "@/lib/shares/token";

const SECRET = "test-secret-mindestens-16-zeichen";

describe("Token", () => {
  it("256 Bit, base64url, 43 Zeichen, jedes Mal anders; Hash ist SHA-256 hex", () => {
    const a = generateShareToken();
    const b = generateShareToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(isShareToken(a)).toBe(true);
    expect(hashShareToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashShareToken(a)).not.toContain(a);
  });

  it("falsche Formen sind keine Tokens", () => {
    for (const v of ["", "kurz", "a".repeat(42), "a".repeat(44), `${"a".repeat(42)}/`, `${"a".repeat(42)}.`, null, 42]) expect(isShareToken(v)).toBe(false);
  });
});

describe("Passwort", () => {
  it("scrypt mit Salt: richtig ja, falsch nein, gleiches Passwort ergibt anderen Hash", async () => {
    const h1 = await hashSharePassword("geheim-123");
    const h2 = await hashSharePassword("geheim-123");
    expect(h1).toMatch(/^scrypt\$\d+\$/);
    expect(h1).not.toBe(h2);
    expect(h1).not.toContain("geheim");
    expect(await verifySharePassword("geheim-123", h1)).toBe(true);
    expect(await verifySharePassword("geheim-124", h1)).toBe(false);
    expect(await verifySharePassword("geheim-123", "kaputt")).toBe(false);
  });
});

describe("Zugangs-Cookie", () => {
  const share = { id: "share1", passwordHash: "scrypt$1$a$b" };
  it("gilt nur für diesen Link, nur mit demselben Passwort-Hash, nur bis zum Ablauf", () => {
    const now = 1_000_000;
    const v = signShareAccess(share.id, share.passwordHash, now, SECRET);
    expect(verifyShareAccess(v, share, now + 1000, SECRET)).toBe(true);
    expect(verifyShareAccess(v, { ...share, id: "share2" }, now + 1000, SECRET)).toBe(false);
    expect(verifyShareAccess(v, { ...share, passwordHash: "anders" }, now + 1000, SECRET)).toBe(false);
    expect(verifyShareAccess(v, share, now + SHARE_ACCESS_TTL_MS + 1, SECRET)).toBe(false);
    expect(verifyShareAccess(v, share, now, "anderes-geheimnis-1234567")).toBe(false);
    // Verändert: Ablauf verlängert, Signatur passt nicht mehr.
    const parts = v.split(".");
    expect(verifyShareAccess(`${parts[0]}.${parts[1]}.${Number(parts[2]) + 1}.${parts[3]}`, share, now, SECRET)).toBe(false);
    expect(verifyShareAccess(undefined, share, now, SECRET)).toBe(false);
    expect(verifyShareAccess("v1.share1.x.y", share, now, SECRET)).toBe(false);
  });
});

describe("Gültigkeit", () => {
  const now = new Date("2026-12-08T10:00:00Z");
  it("Tage, Datum (bis Tagesende), unbegrenzt; ungültige Daten", () => {
    expect(shareExpiry("1", undefined, now)).toEqual(new Date("2026-12-09T10:00:00Z"));
    expect(shareExpiry("7", undefined, now)).toEqual(new Date("2026-12-15T10:00:00Z"));
    expect(shareExpiry("never", undefined, now)).toBeNull();
    expect(shareExpiry("date", "2026-12-24", now)).toEqual(new Date("2026-12-24T23:59:59Z"));
    expect(shareExpiry("date", "2026-12-01", now)).toBe("invalid");
    expect(shareExpiry("date", "2026-02-30", now)).toBe("invalid");
    expect(shareExpiry("date", "2030-01-01", now)).toBe("invalid");
    expect(shareExpiry("date", "morgen", now)).toBe("invalid");
  });
  it("offen = nicht widerrufen und nicht abgelaufen", () => {
    expect(shareOpen({ revokedAt: null, expiresAt: null }, now)).toBe(true);
    expect(shareOpen({ revokedAt: now, expiresAt: null }, now)).toBe(false);
    expect(shareOpen({ revokedAt: null, expiresAt: new Date(now.getTime() - 1) }, now)).toBe(false);
  });
});

describe("Adressen in der öffentlichen Notiz", () => {
  const token = "T".repeat(43);
  const resolve = publicUrlResolver({
    token,
    files: new Map([
      ["bild1", "image"],
      ["pdf1", "download"],
    ]),
    origins: ["https://brain.example.de"],
  });
  it("erlaubte Dateien werden umgeschrieben, Bilder nur als Rasterbild", () => {
    expect(resolve("/api/files/bild1/content", "image")).toBe(`/s/${token}/datei/bild1`);
    expect(resolve("/verweis/datei/pdf1", "link")).toBe(`/s/${token}/datei/pdf1`);
    expect(resolve("/api/files/pdf1/content", "image")).toBeNull();
    expect(resolve("/api/files/fremd/content", "image")).toBeNull();
    expect(resolve("/verweis/datei/fremd", "link")).toBeNull();
  });
  it("im geteilten Topic: Verweise auf gezeigte Einträge klickbar, alles andere Text", () => {
    const inTopic = publicUrlResolver({ token, files: new Map([["bild1", "image"]]), entries: new Set(["NOTE:n1", "FILE:bild1", "DIAGRAM:g1"]), origins: ["https://brain.example.de"] });
    expect(inTopic("/verweis/notiz/n1", "link")).toBe(`/s/${token}/eintrag/notiz/n1`);
    expect(inTopic("https://brain.example.de/projekte/p/topics/t/notizen/n1", "link")).toBe(`/s/${token}/eintrag/notiz/n1`);
    expect(inTopic("/verweis/grafik/g1", "link")).toBe(`/s/${token}/eintrag/grafik/g1`);
    expect(inTopic("/verweis/datei/bild1", "link")).toBe(`/s/${token}/eintrag/datei/bild1`);
    expect(inTopic("/api/files/bild1/content", "image")).toBe(`/s/${token}/datei/bild1`);
    // Dieselbe Id als andere Art, fremde Ids, Orte: Text.
    for (const u of ["/verweis/link/n1", "/verweis/notiz/fremd", "/projekte/p/topics/t", "/projekte/p/repos/r"]) expect(inTopic(u, "link")).toBeNull();
  });
  it("interne Adressen, eigene Herkunft und Relatives werden Text", () => {
    for (const u of ["/verweis/notiz/abc", "/projekte/geheim/topics/x/notizen/abc", "/api/grafiken/g/vorschau", "https://brain.example.de/projekte/geheim", "../x", "javascript:alert(1)", "data:text/html,x", "/s/anderer"]) {
      expect(resolve(u, "link")).toBeNull();
    }
  });
  it("externe Links und Anker bleiben, externe Bilder nicht", () => {
    expect(resolve("https://example.org/a", "link")).toBe("https://example.org/a");
    expect(resolve("mailto:a@example.org", "link")).toBe("mailto:a@example.org");
    expect(resolve("#abschnitt", "link")).toBe("#abschnitt");
    expect(resolve("https://example.org/bild.png", "image")).toBeNull();
  });
});

describe("Excalidraw für Besucher", () => {
  it("ohne gelöschte Elemente, Adressen, eigene Daten und ungenutzte Bilder", () => {
    const scene = publicScene(
      JSON.stringify({
        type: "excalidraw",
        elements: [
          { id: "a", type: "text", text: "sichtbar", link: "https://brain.example.de/projekte/geheim", customData: { wer: "intern" } },
          { id: "b", type: "text", text: "GELÖSCHT", isDeleted: true },
          { id: "c", type: "image", fileId: "f1" },
          { id: "d", type: "image", fileId: "f2", isDeleted: true },
        ],
        appState: { viewBackgroundColor: "#fff", lockedMultiSelections: { x: true } },
        files: { f1: { id: "f1" }, f2: { id: "f2" }, f3: { id: "f3" } },
      }),
    );
    expect(scene.elements.map((e) => (e as { id: string }).id)).toEqual(["a", "c"]);
    expect(Object.keys(scene.files)).toEqual(["f1"]);
    expect(scene.appState).toEqual({ viewBackgroundColor: "#fff" });
    for (const bad of ["GELÖSCHT", "geheim", "intern"]) expect(JSON.stringify(scene)).not.toContain(bad);
    expect(publicScene("kaputt")).toEqual({ elements: [], appState: {}, files: {} });
    expect(publicScene("null").elements).toEqual([]);
  });
});

describe("Rückfrage beim Verschieben", () => {
  const base = { kind: "note" as const, title: "N", from: { projectId: "p", projectName: "P" } };
  it("nennt erlöschende öffentliche Links — auch innerhalb des Projekts", () => {
    expect(moveConfirmText({ ...base, to: { projectId: "p", projectName: "P", placeLabel: "P › T" } })).toBeNull();
    expect(moveConfirmText({ ...base, to: { projectId: "p", projectName: "P", placeLabel: "P › T" }, publicShares: 1 })).toContain("öffentliche Link erlischt");
    expect(moveConfirmText({ ...base, to: { projectId: "q", projectName: "Q", placeLabel: "Q" }, publicShares: 2 })).toContain("2 öffentlichen Links erlöschen");
  });
  it("nennt ein öffentlich geteiltes Ziel-Topic — auch im selben Projekt, nicht bei Repos", () => {
    const to = { projectId: "p", projectName: "P", placeLabel: "P › T" };
    const text = moveConfirmText({ ...base, to, intoPublicTopic: true, publicShares: 1 })!;
    expect(text).toContain("Der Inhalt wird damit öffentlich");
    expect(text).toContain("öffentliche Link erlischt");
    expect(moveConfirmText({ ...base, to: { projectId: "q", projectName: "Q", placeLabel: "Q › T" }, intoPublicTopic: true })).toContain("Der Inhalt wird damit öffentlich");
    expect(moveConfirmText({ ...base, kind: "repo", to, intoPublicTopic: true })).toBeNull();
  });
});

describe("Regel 8 (lib/access)", () => {
  const owner: Actor = { kind: "session", userId: "owner", userRole: "USER" };
  const editor: Actor = { kind: "session", userId: "ed", userRole: "USER" };
  const viewer: Actor = { kind: "session", userId: "vi", userRole: "USER" };
  const admin: Actor = { kind: "session", userId: "adm", userRole: "ADMIN" };
  const key: Actor = { kind: "apiKey", userId: "owner", userRole: "USER", apiKeyId: "k", scopes: [{ projectId: "p", access: "WRITE" }] };
  const ctx = (who: string, over: Partial<ProjectAccessContext> = {}): ProjectAccessContext => ({
    projectId: "p",
    ownerId: "owner",
    isPrivate: false,
    archived: false,
    archivedTopicIds: [],
    projectRole: who === "ed" ? "EDITOR" : who === "vi" ? "VIEWER" : who === "mgr" ? "MANAGER" : null,
    topicRoles: new Map(),
    topicIds: ["t"],
    ...over,
  });
  const on = { enabled: true };

  it("anlegen: Editor ja, Viewer nein, API-Key nie, Schalter aus nie, archiviert nie", () => {
    expect(canSharePublicly(editor, ctx("ed"), null, on)).toBe(true);
    expect(canSharePublicly(editor, ctx("ed"), "t", on)).toBe(true);
    expect(canSharePublicly(viewer, ctx("vi"), null, on)).toBe(false);
    expect(canSharePublicly(key, ctx("owner"), null, on)).toBe(false);
    expect(canSharePublicly(owner, ctx("owner"), null, { enabled: false })).toBe(false);
    expect(canSharePublicly(owner, ctx("owner", { archived: true }), null, on)).toBe(false);
    expect(canSharePublicly(admin, ctx("adm"), null, on)).toBe(true);
    expect(canSharePublicly(editor, ctx("ed"), "fremd", on)).toBe(false);
  });

  it("privat: nur der Eigentümer — kein Editor, kein Admin", () => {
    expect(canSharePublicly(owner, ctx("owner", { isPrivate: true }), null, on)).toBe(true);
    expect(canSharePublicly(editor, ctx("ed", { isPrivate: true }), null, on)).toBe(false);
    expect(canSharePublicly(admin, ctx("adm", { isPrivate: true, projectRole: "MANAGER" }), null, on)).toBe(false);
  });

  it("ganzes Topic: erst ab Verwalter, privat nur der Eigentümer, nie ohne Topic", () => {
    const topic = { enabled: true, kind: "TOPIC" as const };
    const mgr: Actor = { kind: "session", userId: "mgr", userRole: "USER" };
    expect(canSharePublicly(owner, ctx("owner"), "t", topic)).toBe(true);
    expect(canSharePublicly(mgr, ctx("mgr"), "t", topic)).toBe(true);
    expect(canSharePublicly(editor, ctx("ed", { topicRoles: new Map([["t", "MANAGER" as const]]) }), "t", topic)).toBe(true);
    expect(canSharePublicly(editor, ctx("ed"), "t", topic)).toBe(false);
    expect(canSharePublicly(mgr, ctx("mgr", { isPrivate: true }), "t", topic)).toBe(false);
    expect(canSharePublicly(owner, ctx("owner"), null, topic)).toBe(false);
    expect(canSharePublicly(owner, ctx("owner", { archivedTopicIds: ["t"] }), "t", topic)).toBe(false);
    expect(canSharePublicly(key, ctx("owner"), "t", topic)).toBe(false);
    // Beim Abruf dieselbe Schwelle, Archiv ausgenommen.
    const c = { userId: "ed", userRole: "USER" as const, blocked: false };
    expect(publicShareCreatorEntitled(c, ctx("ed"), "t", "TOPIC")).toBe(false);
    expect(publicShareCreatorEntitled({ ...c, userId: "mgr" }, ctx("mgr", { archivedTopicIds: ["t"] }), "t", "TOPIC")).toBe(true);
  });

  it("was ein Link zeigt: genau der Inhalt bzw. nur Unarchiviertes genau dieses Topics", () => {
    const entry = { type: "NOTE" as const, id: "n", projectId: "p", topicId: "t", archivedAt: null };
    const topic = { kind: "TOPIC" as const, targetId: "t", projectId: "p", topicId: "t" };
    expect(publicShareCovers(topic, entry)).toBe(true);
    expect(publicShareCovers(topic, { ...entry, topicId: "u" })).toBe(false);
    expect(publicShareCovers(topic, { ...entry, topicId: null })).toBe(false);
    expect(publicShareCovers(topic, { ...entry, projectId: "q" })).toBe(false);
    expect(publicShareCovers(topic, { ...entry, archivedAt: new Date() })).toBe(false);
    expect(publicShareCovers(topic, { ...entry, type: "FILE", unusedAttachment: true })).toBe(false);
    // Kaputte Freigabe ohne Topic: nie alles direkt am Projekt.
    expect(publicShareCovers({ ...topic, topicId: null }, { ...entry, topicId: null })).toBe(false);
    expect(() => publicTopicWhere({ ...topic, topicId: null })).toThrow();
    expect(() => publicTopicWhere({ ...topic, kind: "NOTE" })).toThrow();
    const single = { kind: "NOTE" as const, targetId: "n", projectId: "p", topicId: "t" };
    expect(publicShareCovers(single, entry)).toBe(true);
    // Einzeln geteilt und später archiviert: läuft weiter.
    expect(publicShareCovers(single, { ...entry, archivedAt: new Date() })).toBe(true);
    expect(publicShareCovers(single, { ...entry, id: "m" })).toBe(false);
    expect(publicShareCovers(single, { ...entry, type: "FILE" })).toBe(false);
    expect(publicShareCovers(single, { ...entry, topicId: "u" })).toBe(false);
  });

  it("beim Abruf: Archiv beendet nicht, Sperre und Rechteverlust schon", () => {
    const c = { userId: "ed", userRole: "USER" as const, blocked: false };
    expect(publicShareCreatorEntitled(c, ctx("ed", { archived: true }), null)).toBe(true);
    expect(publicShareCreatorEntitled({ ...c, blocked: true }, ctx("ed"), null)).toBe(false);
    expect(publicShareCreatorEntitled(c, ctx("ed", { projectRole: "VIEWER" }), null)).toBe(false);
    expect(publicShareCreatorEntitled(c, ctx("ed", { isPrivate: true }), null)).toBe(false);
  });

  it("verwalten: Ersteller (mit Leserecht) und Verwalter des Orts, nie per Key", () => {
    const share = { createdById: "ed", topicId: null };
    expect(canManagePublicShare(editor, ctx("ed"), share)).toBe(true);
    expect(canManagePublicShare({ ...editor }, ctx("ed", { projectRole: null }), share)).toBe(false);
    expect(canManagePublicShare(owner, ctx("owner"), share)).toBe(true);
    expect(canManagePublicShare({ kind: "session", userId: "mgr", userRole: "USER" }, ctx("mgr"), share)).toBe(true);
    expect(canManagePublicShare(viewer, ctx("vi"), share)).toBe(false);
    expect(canManagePublicShare(key, ctx("owner"), share)).toBe(false);
  });

  it("Adresse sehen: nur der Ersteller per Web, solange er verwalten darf — Verwalter, Admin und Key nie", () => {
    const share = { createdById: "ed", topicId: null };
    expect(canSeePublicShareAddress(editor, ctx("ed"), share)).toBe(true);
    // Ruht (nur noch Viewer): weiter verwaltbar, also Adresse sichtbar — die Liste zeigt „Ruht“.
    expect(canSeePublicShareAddress(editor, ctx("ed", { projectRole: "VIEWER" }), share)).toBe(true);
    // Kein Leserecht mehr: nicht mehr verwaltbar, keine Adresse.
    expect(canSeePublicShareAddress(editor, ctx("ed", { projectRole: null }), share)).toBe(false);
    expect(canSeePublicShareAddress(owner, ctx("owner"), share)).toBe(false);
    expect(canSeePublicShareAddress({ kind: "session", userId: "mgr", userRole: "USER" }, ctx("mgr"), share)).toBe(false);
    expect(canSeePublicShareAddress(admin, ctx("adm", { projectRole: "MANAGER" }), share)).toBe(false);
    const edKey: Actor = { kind: "apiKey", userId: "ed", userRole: "USER", apiKeyId: "k", scopes: [{ projectId: "p", access: "WRITE" }] };
    expect(canSeePublicShareAddress(edKey, ctx("ed"), share)).toBe(false);
  });
});

describe("QR-Code der Adresse", () => {
  const url = "https://brain.example.de/s/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd";

  it("enthält genau die Adresse, schwarz auf weiß mit Ruhezone", async () => {
    const QRCode = (await import("qrcode")).default;
    const code = QRCode.create(url, { errorCorrectionLevel: SHARE_QR_OPTIONS.errorCorrectionLevel });
    // Inhalt der Segmente = kodierte Daten.
    const data = code.segments.map((s) => Buffer.from((s as unknown as { data: Uint8Array }).data).toString("utf8")).join("");
    expect(data).toBe(url);
    expect(SHARE_QR_OPTIONS.margin).toBeGreaterThanOrEqual(4);
    expect(SHARE_QR_OPTIONS.color).toEqual({ dark: "#000000", light: "#ffffff" });
    const qr = await shareQr(url);
    expect(qr.pngDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(qr.svgDataUrl).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    const svg = decodeURIComponent(qr.svgDataUrl.slice(qr.svgDataUrl.indexOf(",") + 1));
    expect(svg).toContain("#ffffff");
    // Das Token steht nicht als Text im SVG (nur als Module).
    expect(svg).not.toContain("AbCdEf");
  });

  it("Dateiname ohne Token, aus dem Titel", () => {
    expect(shareQrFileName("Grüße & Pläne 2026", "png")).toBe("qr-gruesse-plaene-2026.png");
    expect(shareQrFileName(undefined, "svg")).toBe("qr-freigabe.svg");
  });
});
