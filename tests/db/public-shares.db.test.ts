/**
 * Öffentliche Teilen-Links (lib/shares, Regel 8 in lib/access) mit
 * Datenbank: Token als Hash und nur verschlüsselt (Adresse nur für den
 * Ersteller), identisches „nicht gefunden“, Passwort mit
 * Ratenbegrenzung und Cookie je Link, mitgelieferte Dateien nur nach dem
 * aktuellen Notiztext, kein Verrat interner Struktur im HTML, Rechte und
 * Lebenszyklus.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { POST as passwordPost } from "@/app/s/[token]/zugang/route";
import { PublicNoteView } from "@/components/shares/public-view";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createBookmark, deleteBookmark, moveBookmark } from "@/lib/bookmarks/service";
import { createFile } from "@/lib/content/files";
import { createNote, deleteNote, moveNote, saveNote } from "@/lib/content/notes";
import { openSecret, sealSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, ArchivedProjectError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { setProjectArchived } from "@/lib/projects/archive";
import { setProjectMember, setProjectPrivacy } from "@/lib/projects/service";
import { resetRateLimits } from "@/lib/rate-limit";
import { publicFilesOf, resolvePublicFile, resolvePublicView } from "@/lib/shares/public";
import {
  createPublicShare,
  forgetEndedShareAddresses,
  listMyPublicShares,
  listPlacePublicShares,
  publicShareBadge,
  purgeEndedPublicShares,
  revokePublicShare,
  SHARE_TOKEN_PURPOSE,
} from "@/lib/shares/service";
import { isPublicSharingEnabled, setPublicSharingEnabled } from "@/lib/shares/settings";
import { hashShareToken, SHARE_ACCESS_COOKIE, signShareAccess } from "@/lib/shares/token";
import { setUserBlocked } from "@/lib/users/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const IP = "203.0.113.7";
const tokenOf = (path: string) => path.slice("/s/".length);

async function fixture() {
  const owner = await makeUser();
  const editor = await makeUser();
  const viewer = await makeUser();
  const project = await makeProject(owner.user.id, ["alpha", "beta"]);
  await setProjectMember(owner.actor, project.id, editor.user.id, "EDITOR");
  await setProjectMember(owner.actor, project.id, viewer.user.id, "VIEWER");
  const [alpha, beta] = project.topics;
  const note = await createNote(editor.actor, { projectId: project.id, topicId: alpha.id, title: "Geteilt", content: "Hallo Welt" });
  return { owner, editor, viewer, project, alpha, beta, note };
}

async function shareNote(actor: Parameters<typeof createPublicShare>[0], noteId: string, extra: Partial<Parameters<typeof createPublicShare>[1]> = {}) {
  return createPublicShare(actor, { kind: "NOTE", targetId: noteId, validity: "7", ...extra });
}

describe.skipIf(!hasTestDb)("Öffentliche Teilen-Links", () => {
  let before = false;
  let admin: Awaited<ReturnType<typeof makeUser>>;
  beforeAll(async () => {
    admin = await makeUser("ADMIN");
    before = await isPublicSharingEnabled();
    await setPublicSharingEnabled(admin.actor, true);
  });
  afterAll(async () => {
    await setPublicSharingEnabled(admin.actor, before);
  });
  beforeEach(() => resetRateLimits());

  it("Schalter nur für Admins über Web; Audit", async () => {
    const u = await makeUser();
    await expect(setPublicSharingEnabled(u.actor, true)).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await prisma.auditLog.count({ where: { action: "settings.public_shares", userId: admin.user.id } })).toBeGreaterThan(0);
  });

  // Seit dem 15.12.2026 liegt das Token zusätzlich verschlüsselt in der
  // Datenbank (Adresse für den Ersteller) — Klartext weiterhin nirgends.
  it("Token als Hash und nur verschlüsselt gespeichert, nie im Klartext oder AuditLog; Passwort nur als scrypt", async () => {
    const f = await fixture();
    const created = await shareNote(f.editor.actor, f.note.id, { password: "sehr-geheim-1" });
    const token = tokenOf(created.path);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = await prisma.publicShare.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.tokenHash).toBe(hashShareToken(token));
    expect(row.tokenSealed).toMatch(/^v1\./);
    expect(openSecret(row.tokenSealed!, SHARE_TOKEN_PURPOSE)).toBe(token);
    // Eigener Zweck: als anderes Geheimnis nicht zu öffnen.
    expect(() => openSecret(row.tokenSealed!, "git.token")).toThrow();
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.passwordHash).toMatch(/^scrypt\$/);
    expect(JSON.stringify(row)).not.toContain("sehr-geheim-1");
    const audits = await prisma.auditLog.findMany({ where: { entityId: created.id } });
    expect(audits.map((a) => a.action)).toContain("share.create");
    expect(JSON.stringify(audits)).not.toContain(token);
    expect(JSON.stringify(audits)).not.toContain("sehr-geheim-1");
    expect(JSON.stringify(audits)).not.toContain(row.tokenHash);
    expect(JSON.stringify(audits)).not.toContain(row.tokenSealed!);
  });

  it("Adresse: nur der Ersteller bekommt sie und sie öffnet den Link; Verwalter, Admin und API-Key nie", async () => {
    const f = await fixture();
    const created = await shareNote(f.editor.actor, f.note.id);
    const mine = (await listMyPublicShares(f.editor.actor)).find((x) => x.id === created.id)!;
    expect(mine.address).toEqual({ state: "available", path: created.path });
    expect((await resolvePublicView(tokenOf(created.path), undefined, IP)).state).toBe("note");
    const badgeForCreator = await publicShareBadge(f.editor.actor, "NOTE", f.note.id);
    expect(badgeForCreator?.manageable.find((x) => x.id === created.id)?.address).toEqual({ state: "available", path: created.path });

    // Projekteigentümer (Verwalter) und Admin: Link sichtbar und widerrufbar, Adresse nicht.
    const placeForOwner = await listPlacePublicShares(f.owner.actor, { projectId: f.project.id, topicId: f.alpha.id });
    const ownerItem = placeForOwner.find((x) => x.id === created.id)!;
    expect(ownerItem).toBeDefined();
    expect(ownerItem.address).toBeUndefined();
    expect(JSON.stringify(placeForOwner)).not.toContain(tokenOf(created.path));
    const badgeForOwner = await publicShareBadge(f.owner.actor, "NOTE", f.note.id);
    expect(badgeForOwner?.manageable.find((x) => x.id === created.id)?.address).toBeUndefined();
    const placeForAdmin = await listPlacePublicShares(admin.actor, { projectId: f.project.id, topicId: f.alpha.id });
    expect(placeForAdmin.find((x) => x.id === created.id)?.address).toBeUndefined();
    expect(JSON.stringify(placeForAdmin)).not.toContain(tokenOf(created.path));

    // API-Key des Erstellers selbst: nichts.
    const key = await createApiKey(f.editor.actor, { name: "k", expiresAt: null, scopes: [{ projectId: f.project.id, access: "WRITE" }] });
    const keyActor = (await actorFromApiKey(key.secret))!;
    expect(await listMyPublicShares(keyActor)).toEqual([]);
    const badgeForKey = await publicShareBadge(keyActor, "NOTE", f.note.id);
    expect(badgeForKey?.manageable).toEqual([]);
    expect(JSON.stringify(badgeForKey)).not.toContain(tokenOf(created.path));

    // Ruht (Ersteller nur noch Viewer): weiter verwaltbar, Adresse da, eindeutig als ruhend markiert.
    await setProjectMember(f.owner.actor, f.project.id, f.editor.user.id, "VIEWER");
    const dormant = (await listMyPublicShares(f.editor.actor)).find((x) => x.id === created.id)!;
    expect(dormant).toMatchObject({ dormant: true, address: { state: "available", path: created.path } });
    // Kein Leserecht mehr: nicht mehr verwaltbar, also weder Eintrag noch Adresse.
    await prisma.projectMember.deleteMany({ where: { projectId: f.project.id, userId: f.editor.user.id } });
    expect((await listMyPublicShares(f.editor.actor)).find((x) => x.id === created.id)).toBeUndefined();
  });

  it("Adresse nicht gespeichert (alter Link) oder nicht lesbar (AUTH_SECRET geändert): Hinweis statt Fehler, Link gilt weiter", async () => {
    const f = await fixture();
    const old = await shareNote(f.editor.actor, f.note.id);
    const foreign = await shareNote(f.editor.actor, f.note.id);
    await prisma.publicShare.update({ where: { id: old.id }, data: { tokenSealed: null } });
    // Mit anderem Grundgeheimnis verschlüsselt — so sieht ein Wert nach Änderung von AUTH_SECRET aus.
    await prisma.publicShare.update({
      where: { id: foreign.id },
      data: { tokenSealed: sealSecret(tokenOf(foreign.path), SHARE_TOKEN_PURPOSE, { masterSecret: "ein-ganz-anderes-geheimnis-123" }) },
    });
    const mine = await listMyPublicShares(f.editor.actor);
    expect(mine.find((x) => x.id === old.id)?.address).toEqual({ state: "unknown" });
    expect(mine.find((x) => x.id === foreign.id)?.address).toEqual({ state: "unreadable" });
    expect((await resolvePublicView(tokenOf(old.path), undefined, IP)).state).toBe("note");
    expect((await resolvePublicView(tokenOf(foreign.path), undefined, IP)).state).toBe("note");
  });

  it("Rechte: Viewer nein, Editor ja, privat nur Eigentümer, API-Key nie, archiviert nie, ausgeschaltet 404", async () => {
    const f = await fixture();
    await expect(shareNote(f.viewer.actor, f.note.id)).rejects.toBeInstanceOf(AccessDeniedError);
    const stranger = await makeUser();
    await expect(shareNote(stranger.actor, f.note.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await shareNote(f.editor.actor, f.note.id)).path).toMatch(/^\/s\//);
    const key = await createApiKey(f.owner.actor, { name: "k", expiresAt: null, scopes: [{ projectId: f.project.id, access: "WRITE" }] });
    await expect(shareNote((await actorFromApiKey(key.secret))!, f.note.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(createPublicShare(f.editor.actor, { kind: "NOTE", targetId: f.note.id, validity: "7", password: "kurz" })).rejects.toThrow(/zu kurz/);

    await setProjectPrivacy(f.owner.actor, f.project.id, true);
    await expect(shareNote(f.editor.actor, f.note.id)).rejects.toBeInstanceOf(AccessDeniedError);
    expect((await shareNote(f.owner.actor, f.note.id)).path).toMatch(/^\/s\//);
    await setProjectPrivacy(f.owner.actor, f.project.id, false);

    await setProjectArchived(f.owner.actor, f.project.id, true);
    await expect(shareNote(f.owner.actor, f.note.id)).rejects.toBeInstanceOf(ArchivedProjectError);
    await setProjectArchived(f.owner.actor, f.project.id, false);

    await setPublicSharingEnabled(admin.actor, false);
    try {
      await expect(shareNote(f.owner.actor, f.note.id)).rejects.toBeInstanceOf(NotFoundError);
      expect(await publicShareBadge(f.viewer.actor, "NOTE", f.note.id)).toBeNull();
    } finally {
      await setPublicSharingEnabled(admin.actor, true);
    }
  });

  it("falsch, abgelaufen, widerrufen, ausgeschaltet, Ersteller ohne Recht → immer dasselbe „missing“", async () => {
    const f = await fixture();
    const ok = tokenOf((await shareNote(f.editor.actor, f.note.id)).path);
    expect((await resolvePublicView(ok, undefined, IP)).state).toBe("note");

    const expired = await shareNote(f.editor.actor, f.note.id);
    await prisma.publicShare.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const revoked = await shareNote(f.editor.actor, f.note.id);
    await revokePublicShare(f.owner.actor, revoked.id);

    const results = [
      await resolvePublicView("x".repeat(43), undefined, IP),
      await resolvePublicView("kaputt", undefined, IP),
      await resolvePublicView(tokenOf(expired.path), undefined, IP),
      await resolvePublicView(tokenOf(revoked.path), undefined, IP),
    ];
    await setPublicSharingEnabled(admin.actor, false);
    try {
      results.push(await resolvePublicView(ok, undefined, IP));
    } finally {
      await setPublicSharingEnabled(admin.actor, true);
    }
    // Wieder eingeschaltet: derselbe Link gilt wieder.
    expect((await resolvePublicView(ok, undefined, IP)).state).toBe("note");
    // Ersteller verliert das Bearbeitungsrecht → ruht.
    await setProjectMember(f.owner.actor, f.project.id, f.editor.user.id, "VIEWER");
    results.push(await resolvePublicView(ok, undefined, IP));
    for (const r of results) expect(r).toEqual({ state: "missing" });
  });

  it("Abgrasen: nach vielen Fehlschlägen je Client ist auch ein gültiger Link „missing“", async () => {
    const f = await fixture();
    const ok = tokenOf((await shareNote(f.editor.actor, f.note.id)).path);
    for (let i = 0; i < 20; i++) await resolvePublicView(`${"z".repeat(40)}${String(i).padStart(3, "0")}`, undefined, "198.51.100.1");
    expect(await resolvePublicView(ok, undefined, "198.51.100.1")).toEqual({ state: "missing" });
    expect((await resolvePublicView(ok, undefined, "198.51.100.2")).state).toBe("note");
  });

  it("Passwort: gesperrt ohne Cookie; Cookie gilt nur für diesen Link; Formular mit Ratenbegrenzung", async () => {
    const f = await fixture();
    const a = await shareNote(f.editor.actor, f.note.id, { password: "passwort-a1" });
    const b = await shareNote(f.editor.actor, f.note.id, { password: "passwort-b1" });
    const ta = tokenOf(a.path);
    const tb = tokenOf(b.path);
    expect((await resolvePublicView(ta, undefined, IP)).state).toBe("password");
    const rowA = await prisma.publicShare.findUniqueOrThrow({ where: { id: a.id } });
    const cookieA = signShareAccess(rowA.id, rowA.passwordHash!);
    expect((await resolvePublicView(ta, cookieA, IP)).state).toBe("note");
    expect((await resolvePublicView(tb, cookieA, IP)).state).toBe("password");

    const post = (token: string, password: string, ip = "192.0.2.10") =>
      passwordPost(
        new Request(`http://localhost/s/${token}/zugang`, {
          method: "POST",
          body: new URLSearchParams({ password }),
          headers: { "content-type": "application/x-www-form-urlencoded", "x-digitalbrain-remote-addr": ip },
        }),
        { params: Promise.resolve({ token }) },
      );
    // Fremde Herkunft (auch „Origin: null“ von einer fremden Seite) → 403.
    const foreign: Array<Record<string, string>> = [{ origin: "https://evil.example" }, { origin: "null", "sec-fetch-site": "cross-site" }];
    for (const headers of foreign) {
      const res = await passwordPost(
        new Request(`http://localhost/s/${ta}/zugang`, { method: "POST", body: new URLSearchParams({ password: "passwort-a1" }), headers: { "content-type": "application/x-www-form-urlencoded", ...headers } }),
        { params: Promise.resolve({ token: ta }) },
      );
      expect(res.status).toBe(403);
    }
    const right = await post(ta, "passwort-a1");
    expect(right.status).toBe(303);
    expect(right.headers.get("location")).toBe(`/s/${ta}`);
    const setCookie = right.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${SHARE_ACCESS_COOKIE}=`);
    expect(setCookie).toContain(`Path=/s/${ta}`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    const value = /db_share_access=([^;]+)/.exec(setCookie)![1];
    expect((await resolvePublicView(ta, value, IP)).state).toBe("note");
    expect((await resolvePublicView(tb, value, IP)).state).toBe("password");

    // Falsch und unbekannt: dieselbe Antwort, kein Cookie.
    const wrong = await post(tb, "falsch-falsch");
    const unknown = await post("u".repeat(43), "falsch-falsch");
    for (const r of [wrong, unknown]) {
      expect(r.status).toBe(303);
      expect(r.headers.get("set-cookie")).toBeNull();
    }
    expect(wrong.headers.get("location")).toBe(`/s/${tb}?hinweis=falsch`);
    expect(unknown.headers.get("location")).toBe(`/s/${"u".repeat(43)}?hinweis=falsch`);

    // Je Link: nach 10 Fehlversuchen Wartezeit — auch das richtige Passwort hilft dann nicht.
    resetRateLimits();
    for (let i = 0; i < 10; i++) await post(tb, `falsch-${i}-xx`, `192.0.2.${100 + i}`);
    const blocked = await post(tb, "passwort-b1", "192.0.2.200");
    expect(blocked.headers.get("location")).toBe(`/s/${tb}?hinweis=warten`);
    expect(blocked.headers.get("set-cookie")).toBeNull();
    // Je Absender: 20 Fehlversuche auf verschiedene Links.
    resetRateLimits();
    for (let i = 0; i < 20; i++) await post(`${"w".repeat(40)}${String(i).padStart(3, "0")}`, "falsch-falsch", "192.0.2.50");
    expect((await post(ta, "passwort-a1", "192.0.2.50")).headers.get("location")).toBe(`/s/${ta}?hinweis=warten`);
  });

  it("Passwort: gleichzeitige Fehlversuche kommen nicht über die Grenze; Erfolge zählen nicht", async () => {
    const f = await fixture();
    const s = await shareNote(f.editor.actor, f.note.id, { password: "passwort-p1" });
    const t = tokenOf(s.path);
    const post = (token: string, password: string, ip: string) =>
      passwordPost(
        new Request(`http://localhost/s/${token}/zugang`, {
          method: "POST",
          body: new URLSearchParams({ password }),
          headers: { "content-type": "application/x-www-form-urlencoded", "x-digitalbrain-remote-addr": ip },
        }),
        { params: Promise.resolve({ token }) },
      );
    const hint = (r: Response) => new URL(r.headers.get("location")!, "http://x").searchParams.get("hinweis");

    // Je Link: 30 parallele Versuche aus verschiedenen Adressen — höchstens 10 werden geprüft.
    const perLink = await Promise.all(Array.from({ length: 30 }, (_, i) => post(t, `falsch-${i}-xx`, `198.51.100.${i + 1}`)));
    const hints = perLink.map(hint);
    expect(hints.filter((h) => h === "falsch")).toHaveLength(10);
    expect(hints.filter((h) => h === "warten")).toHaveLength(20);
    expect(hint(await post(t, "passwort-p1", "198.51.100.200"))).toBe("warten");

    // Je Absender: 40 parallele Versuche auf verschiedene (unbekannte) Links — höchstens 20 geprüft.
    resetRateLimits();
    const perClient = await Promise.all(Array.from({ length: 40 }, (_, i) => post(`${"v".repeat(40)}${String(i).padStart(3, "0")}`, "falsch-falsch", "192.0.2.77")));
    expect(perClient.map(hint).filter((h) => h === "falsch")).toHaveLength(20);
    expect(perClient.map(hint).filter((h) => h === "warten")).toHaveLength(20);

    // Richtige Passwörter geben ihre Zählung zurück: viele Leser desselben Links
    // (nacheinander — gleichzeitig in Prüfung zählen auch sie) bleiben unter der Grenze.
    resetRateLimits();
    for (let i = 0; i < 25; i++) {
      const r = await post(t, "passwort-p1", `203.0.113.${i + 1}`);
      expect(hint(r)).toBeNull();
      expect(r.headers.get("set-cookie")).toContain(`${SHARE_ACCESS_COOKIE}=`);
    }
  });

  it("Dateien: nur im aktuellen Text eingebunden, nur vom selben Ort; Entfernen wirkt sofort", async () => {
    const f = await fixture();
    const img = await createFile(f.editor.actor, { projectId: f.project.id, topicId: f.alpha.id, folder: "Notizen-Anhänge", name: "bild.png", content: Buffer.from("png") });
    const pdf = await createFile(f.editor.actor, { projectId: f.project.id, topicId: f.alpha.id, name: "doc.pdf", content: Buffer.from("%PDF") });
    const other = await createFile(f.editor.actor, { projectId: f.project.id, topicId: f.beta.id, name: "fremd.png", content: Buffer.from("png") });
    const unrelated = await createFile(f.editor.actor, { projectId: f.project.id, topicId: f.alpha.id, name: "nicht-verlinkt.png", content: Buffer.from("png") });
    const content = `![Bild](/api/files/${img.id}/content)\n[PDF](/verweis/datei/${pdf.id})\n![Fremd](/api/files/${other.id}/content)`;
    const saved = await saveNote(f.editor.actor, f.note.id, { content, baseVersion: f.note.version });
    const token = tokenOf((await shareNote(f.editor.actor, f.note.id)).path);

    expect((await resolvePublicFile(token, undefined, img.id, IP))?.kind).toBe("image");
    expect((await resolvePublicFile(token, undefined, pdf.id, IP))?.kind).toBe("download");
    expect(await resolvePublicFile(token, undefined, other.id, IP)).toBeNull();
    expect(await resolvePublicFile(token, undefined, unrelated.id, IP)).toBeNull();
    expect(await resolvePublicFile(token, undefined, "gibtesnicht", IP)).toBeNull();
    expect(await resolvePublicFile("y".repeat(43), undefined, img.id, IP)).toBeNull();

    await saveNote(f.editor.actor, f.note.id, { content: "Ohne Bild", baseVersion: saved.note.version });
    expect(await resolvePublicFile(token, undefined, img.id, IP)).toBeNull();
  });

  it("HTML der öffentlichen Notiz: keine internen Adressen, Orte, Ids oder E-Mail-Adressen", async () => {
    const f = await fixture();
    const img = await createFile(f.editor.actor, { projectId: f.project.id, topicId: f.alpha.id, name: "bild.png", content: Buffer.from("png") });
    const target = await createNote(f.editor.actor, { projectId: f.project.id, topicId: f.beta.id, title: "Ziel", content: "x" });
    const content = [
      "# Titel",
      `Siehe [die andere Notiz](/verweis/notiz/${target.id}) und [alt](/projekte/${f.project.slug}/topics/beta/notizen/${target.id}).`,
      `Absolut: [hier](http://localhost:3790/projekte/${f.project.slug}).`,
      `![Bild](/api/files/${img.id}/content)`,
      "![Extern](https://example.org/tracker.png)",
      "[Extern](https://example.org/seite)",
      "- [x] erledigt @jemand",
      "<script>alert(1)</script>",
    ].join("\n\n");
    await saveNote(f.editor.actor, f.note.id, { content, baseVersion: f.note.version });
    const token = tokenOf((await shareNote(f.editor.actor, f.note.id)).path);
    const view = await resolvePublicView(token, undefined, IP);
    if (view.state !== "note") throw new Error("erwartet: note");
    const files = await publicFilesOf(view.note);
    const html = renderToStaticMarkup(
      createElement(PublicNoteView, { token, note: view.note, files: new Map([...files].map(([id, x]) => [id, x.kind])), origins: ["http://localhost:3790"] }),
    );
    expect(html).toContain("die andere Notiz");
    expect(html).toContain(`/s/${token}/datei/${img.id}`);
    expect(html).toContain('href="https://example.org/seite"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    for (const bad of ["/verweis/", "/projekte/", "/api/", f.project.slug, f.project.id, f.alpha.id, target.id, "@test.invalid", "localhost:3790", "tracker.png", "<script"]) {
      expect(html).not.toContain(bad);
    }
    // Checkbox nur angezeigt.
    expect(html).toMatch(/<input[^>]*disabled/);
  });

  it("gespeicherter Link: nur Titel, Adresse, Beschreibung — kein abgerufener Seitentext", async () => {
    const f = await fixture();
    const b = await createBookmark(f.editor.actor, { projectId: f.project.id, url: "https://example.org/x", title: "Beispiel", description: "Text" });
    await prisma.bookmark.update({ where: { id: b.id }, data: { contentText: "GEHEIMER SEITENTEXT" } });
    const created = await createPublicShare(f.editor.actor, { kind: "BOOKMARK", targetId: b.id, validity: "never" });
    expect(created.expiresAt).toBeNull();
    const view = await resolvePublicView(tokenOf(created.path), undefined, IP);
    expect(view).toMatchObject({ state: "bookmark", bookmark: { title: "Beispiel", url: "https://example.org/x", description: "Text" } });
    expect(JSON.stringify(view)).not.toContain("GEHEIMER");
  });

  it("Lebenszyklus: Löschen, Verschieben (auch Links), Privat-Schalten, Ersteller gesperrt, Archiv läuft weiter", async () => {
    const f = await fixture();
    // Löschen: Kaskade + Audit „erloschen“.
    const del = await shareNote(f.editor.actor, f.note.id);
    await deleteNote(f.editor.actor, f.note.id);
    expect(await prisma.publicShare.findUnique({ where: { id: del.id } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: del.id, action: "share.end" } })).toBe(1);

    // Verschieben innerhalb des Projekts: erlischt.
    const n2 = await createNote(f.editor.actor, { projectId: f.project.id, topicId: f.alpha.id, title: "Zwei", content: "" });
    const mv = await shareNote(f.editor.actor, n2.id);
    await moveNote(f.editor.actor, n2.id, { topicId: f.beta.id });
    expect(await prisma.publicShare.findUniqueOrThrow({ where: { id: mv.id } })).toMatchObject({ endReason: "MOVED", tokenSealed: null });
    expect(await resolvePublicView(tokenOf(mv.path), undefined, IP)).toEqual({ state: "missing" });
    // Auch ohne Dienst (Ort weicht ab): nicht mehr gültig.
    const n2share = await shareNote(f.editor.actor, n2.id);
    await prisma.note.update({ where: { id: n2.id }, data: { topicId: f.alpha.id } });
    expect(await resolvePublicView(tokenOf(n2share.path), undefined, IP)).toEqual({ state: "missing" });

    // Gespeicherter Link verschoben bzw. gelöscht.
    const b = await createBookmark(f.editor.actor, { projectId: f.project.id, url: "https://example.org/y" });
    const bs = await createPublicShare(f.editor.actor, { kind: "BOOKMARK", targetId: b.id, validity: "1" });
    await moveBookmark(f.editor.actor, b.id, { topicId: f.alpha.id });
    expect(await resolvePublicView(tokenOf(bs.path), undefined, IP)).toEqual({ state: "missing" });
    const bs2 = await createPublicShare(f.editor.actor, { kind: "BOOKMARK", targetId: b.id, validity: "1" });
    await deleteBookmark(f.editor.actor, b.id);
    expect(await prisma.publicShare.findUnique({ where: { id: bs2.id } })).toBeNull();

    // Privat schalten: Links von Nicht-Eigentümern erlöschen endgültig, die des Eigentümers bleiben.
    const n3 = await createNote(f.editor.actor, { projectId: f.project.id, title: "Drei", content: "" });
    const byEditor = await shareNote(f.editor.actor, n3.id);
    const byOwner = await shareNote(f.owner.actor, n3.id);
    await setProjectPrivacy(f.owner.actor, f.project.id, true);
    await setProjectPrivacy(f.owner.actor, f.project.id, false);
    expect(await prisma.publicShare.findUniqueOrThrow({ where: { id: byEditor.id } })).toMatchObject({ endReason: "PROJECT_PRIVATE", tokenSealed: null });
    expect((await prisma.publicShare.findUniqueOrThrow({ where: { id: byOwner.id } })).tokenSealed).not.toBeNull();
    expect(await resolvePublicView(tokenOf(byEditor.path), undefined, IP)).toEqual({ state: "missing" });
    expect((await resolvePublicView(tokenOf(byOwner.path), undefined, IP)).state).toBe("note");

    // Archiv: bestehende Links laufen weiter.
    await setProjectArchived(f.owner.actor, f.project.id, true);
    expect((await resolvePublicView(tokenOf(byOwner.path), undefined, IP)).state).toBe("note");
    await setProjectArchived(f.owner.actor, f.project.id, false);

    // Ersteller gesperrt: erlischt, Entsperren bringt nichts zurück.
    const byEditor2 = await shareNote(f.editor.actor, n3.id);
    await setUserBlocked(admin.actor, f.editor.user.id, true);
    await setUserBlocked(admin.actor, f.editor.user.id, false);
    expect(await prisma.publicShare.findUniqueOrThrow({ where: { id: byEditor2.id } })).toMatchObject({ endReason: "CREATOR_BLOCKED", tokenSealed: null });
    expect(await resolvePublicView(tokenOf(byEditor2.path), undefined, IP)).toEqual({ state: "missing" });
  });

  it("Listen und Etikett: Ersteller, Verwalter des Orts, Leser sehen nur das Etikett; widerrufen sofort", async () => {
    const f = await fixture();
    const s = await shareNote(f.editor.actor, f.note.id, { password: "passwort-xy" });
    const mine = await listMyPublicShares(f.editor.actor);
    expect(mine.map((x) => x.id)).toContain(s.id);
    expect(JSON.stringify(mine)).not.toContain("scrypt");
    expect((await listPlacePublicShares(f.owner.actor, { projectId: f.project.id, topicId: f.alpha.id })).map((x) => x.id)).toContain(s.id);
    await expect(listPlacePublicShares(f.viewer.actor, { projectId: f.project.id, topicId: f.alpha.id })).rejects.toBeInstanceOf(AccessDeniedError);
    const badge = await publicShareBadge(f.viewer.actor, "NOTE", f.note.id);
    expect(badge).toMatchObject({ count: 1, canShare: false, manageable: [] });
    await expect(revokePublicShare(f.viewer.actor, s.id)).rejects.toBeInstanceOf(NotFoundError);
    await revokePublicShare(f.editor.actor, s.id);
    expect(await prisma.publicShare.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({ endReason: "REVOKED", tokenSealed: null });
    expect((await publicShareBadge(f.viewer.actor, "NOTE", f.note.id))?.count).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: s.id, action: "share.revoke" } })).toBe(1);
  });

  it("Aufräumen: abgelaufene vergessen ihre Adresse sofort, die Zeile bleibt 30 Tage", async () => {
    const f = await fixture();
    const expired = await shareNote(f.editor.actor, f.note.id);
    const fresh = await shareNote(f.editor.actor, f.note.id);
    await prisma.publicShare.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    // Abgelaufen: schon vor dem Aufräumen weder in der Liste noch abrufbar.
    expect((await listMyPublicShares(f.editor.actor)).map((x) => x.id)).not.toContain(expired.id);
    expect(await forgetEndedShareAddresses()).toBeGreaterThanOrEqual(1);
    const row = await prisma.publicShare.findUniqueOrThrow({ where: { id: expired.id } });
    expect(row.tokenSealed).toBeNull();
    expect(row.tokenHash).toBe(hashShareToken(tokenOf(expired.path)));
    expect((await prisma.publicShare.findUniqueOrThrow({ where: { id: fresh.id } })).tokenSealed).not.toBeNull();
    await purgeEndedPublicShares();
    expect(await prisma.publicShare.findUnique({ where: { id: expired.id } })).not.toBeNull();
  });

  it("Aufräumen: erloschene und abgelaufene Einträge nach 30 Tagen", async () => {
    const f = await fixture();
    const old = await shareNote(f.editor.actor, f.note.id);
    const fresh = await shareNote(f.editor.actor, f.note.id);
    await prisma.publicShare.update({ where: { id: old.id }, data: { revokedAt: new Date(Date.now() - 31 * 86_400_000) } });
    await purgeEndedPublicShares();
    expect(await prisma.publicShare.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await prisma.publicShare.findUnique({ where: { id: fresh.id } })).not.toBeNull();
  });
});
