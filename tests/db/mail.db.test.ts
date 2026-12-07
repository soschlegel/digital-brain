/**
 * Posteingang mit Datenbank und Schein-IMAP-Server (scripts/imap-fake.mjs):
 * Schalter, Zugangsdaten verschlüsselt und nie in Antworten, Ordner/Labels
 * (verschachtelt, Unterordner, Noselect), Liste mit doppelter Mail in zwei
 * Labels, Übernahme als Notiz + Datei mit Rechten, doppelte Übernahme,
 * fremder Nutzer/Admin sieht nichts, API-Key nicht, Entfernen. Und: Die App
 * ändert am Postfach nichts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildMail, startImapFake } from "../../scripts/imap-fake.mjs";
import type { Actor } from "@/lib/access";
import { openSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { getMailAccount, listMailFolders, MAIL_PASSWORD_PURPOSE, mailInboxNavState, removeMailAccount, saveMailAccount, setMailFolders } from "@/lib/mail/account";
import { resetMailCache } from "@/lib/mail/cache";
import { MailError } from "@/lib/mail/errors";
import { importMail } from "@/lib/mail/import";
import { getInboxMessage, listInbox } from "@/lib/mail/inbox";
import { MAIL_INBOX_ENABLED_KEY, isMailInboxEnabled, setMailInboxEnabled } from "@/lib/mail/settings";
import { prisma } from "@/lib/prisma";
import { resetRateLimits } from "@/lib/rate-limit";

import { hasTestDb, makeProject, makeUser } from "./helpers";

type Fake = Awaited<ReturnType<typeof startImapFake>>;
let fake: Fake;
const MAILBOX_USER = "anna@example.org";
const PASSWORD = "app passwort 123";
const invoice = buildMail({
  subject: "Rechnung Dezember",
  from: "Gartenbau <rechnung@example.org>",
  html: '<p>Anbei die <b>Rechnung</b>.</p><img src="https://tracker.example.org/p.gif">',
  attachments: [{ filename: "rechnung.pdf", contentType: "application/pdf", content: "%PDF-1.4\n%%EOF\n" }],
  date: new Date("2026-12-02T10:00:00Z"),
});
const invitation = buildMail({ subject: "Einladung", text: "Elternabend am Montag.", date: new Date("2026-12-01T10:00:00Z") });

const deps = () => ({ override: { host: "127.0.0.1", port: fake.port, ca: fake.ca } });
const input = (over: Partial<{ host: string; port: number; username: string; password: string }> = {}) => ({
  host: "127.0.0.1",
  port: fake.port,
  username: MAILBOX_USER,
  password: PASSWORD,
  ...over,
});

async function enable(on: boolean) {
  if (on) await prisma.instanceSetting.upsert({ where: { key: MAIL_INBOX_ENABLED_KEY }, create: { key: MAIL_INBOX_ENABLED_KEY, value: true }, update: { value: true } });
  else await prisma.instanceSetting.deleteMany({ where: { key: MAIL_INBOX_ENABLED_KEY } });
}

async function connected(): Promise<Actor> {
  const { actor } = await makeUser();
  await saveMailAccount(actor, input(), deps());
  return actor;
}

describe.skipIf(!hasTestDb)("Posteingang mit Datenbank", () => {
  beforeAll(async () => {
    fake = await startImapFake({
      users: {
        [MAILBOX_USER]: {
          password: PASSWORD,
          mailboxes: { Brain: [invitation, invoice], "Brain/Rechnungen": [invoice], Archiv: [], "[Gmail]": [], "[Gmail]/Alle Nachrichten": [invitation, invoice] },
        },
      },
      noselect: ["[Gmail]"],
    });
  });
  afterAll(async () => {
    await enable(false);
    await fake?.close();
  });
  beforeEach(async () => {
    resetRateLimits();
    resetMailCache();
    await enable(true);
  });

  it("Schalter: Standard aus, nur Admins über die Web-Sitzung, aus = unsichtbar", async () => {
    await enable(false);
    expect(await isMailInboxEnabled()).toBe(false);
    const { actor } = await makeUser();
    await expect(setMailInboxEnabled(actor, true)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(getMailAccount(actor)).rejects.toBeInstanceOf(NotFoundError);
    await expect(saveMailAccount(actor, input(), deps())).rejects.toBeInstanceOf(NotFoundError);
    expect(await mailInboxNavState(actor)).toEqual({ enabled: false, connected: false });
    const { actor: admin } = await makeUser("ADMIN");
    expect(await setMailInboxEnabled(admin, true)).toBe(true);
    expect(await isMailInboxEnabled()).toBe(true);
    const log = await prisma.auditLog.findFirst({ where: { action: "settings.mail_inbox", userId: admin.userId } });
    expect(log?.details).toEqual({ enabled: true });
  });

  it("API-Keys bekommen keinen Zugriff", async () => {
    const { user } = await makeUser();
    const keyActor: Actor = { kind: "apiKey", userId: user.id, userRole: "USER", apiKeyId: "k", scopes: [] };
    await expect(getMailAccount(keyActor)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(listInbox(keyActor, {}, deps())).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await mailInboxNavState(keyActor)).toEqual({ enabled: false, connected: false });
  });

  it("Verbinden: Passwort verschlüsselt, nie in Antworten oder AuditLog, „Brain“ vorgewählt", async () => {
    const { actor } = await makeUser();
    const r = await saveMailAccount(actor, input(), deps());
    expect(JSON.stringify(r)).not.toContain(PASSWORD);
    expect(r.account.folders).toEqual([{ path: "Brain", delimiter: "/", subfolders: false }]);
    expect(r.check.folders.map((f) => f.path)).toEqual(expect.arrayContaining(["Brain", "Brain/Rechnungen", "[Gmail]"]));
    const row = await prisma.mailAccount.findUniqueOrThrow({ where: { userId: actor.userId } });
    expect(row.passwordEnc).not.toContain(PASSWORD);
    expect(openSecret(row.passwordEnc, MAIL_PASSWORD_PURPOSE)).toBe(PASSWORD);
    const view = await getMailAccount(actor);
    expect(JSON.stringify(view)).not.toContain(PASSWORD);
    expect(view).not.toHaveProperty("passwordEnc");
    const logs = await prisma.auditLog.findMany({ where: { userId: actor.userId, action: { startsWith: "mail." } } });
    expect(logs.map((l) => l.action)).toEqual(["mail.connect"]);
    expect(JSON.stringify(logs)).not.toContain(PASSWORD);
    expect(JSON.stringify(logs)).not.toContain(MAILBOX_USER);
    expect(await mailInboxNavState(actor)).toEqual({ enabled: true, connected: true });
  });

  it("falsches Passwort: abgelehnt, nichts gespeichert; leeres Passwort nur beim selben Postfach", async () => {
    const { actor } = await makeUser();
    const err = await saveMailAccount(actor, input({ password: "falsch" }), deps()).catch((e) => e);
    expect((err as MailError).kind).toBe("auth");
    expect(await prisma.mailAccount.count({ where: { userId: actor.userId } })).toBe(0);
    await saveMailAccount(actor, input(), deps());
    // Gleiches Postfach, leeres Passwort: das gespeicherte bleibt.
    await expect(saveMailAccount(actor, input({ password: "" }), deps())).resolves.toBeTruthy();
    // Anderer Benutzername: Passwort Pflicht (sonst ginge das gespeicherte an ein anderes Konto/einen anderen Server).
    await expect(saveMailAccount(actor, input({ password: "", username: "b@example.org" }), deps())).rejects.toBeInstanceOf(ValidationError);
    await expect(saveMailAccount(actor, input({ port: 25 }), deps())).rejects.toBeInstanceOf(MailError);
  });

  it("Ordner wählen: nur aus der Liste, nicht Noselect, höchstens 10", async () => {
    const actor = await connected();
    const list = await listMailFolders(actor, deps());
    expect(list.find((f) => f.path === "[Gmail]")?.selectable).toBe(false);
    await expect(setMailFolders(actor, [{ path: "Gibtsnicht" }], deps())).rejects.toBeInstanceOf(ValidationError);
    await expect(setMailFolders(actor, [{ path: "[Gmail]" }], deps())).rejects.toBeInstanceOf(ValidationError);
    await expect(setMailFolders(actor, Array.from({ length: 11 }, (_, i) => ({ path: `F${i}` })), deps())).rejects.toThrow();
    const saved = await setMailFolders(actor, [{ path: "Brain", subfolders: true }, { path: "Archiv" }], deps());
    expect(saved).toEqual([
      { path: "Brain", delimiter: "/", subfolders: true },
      { path: "Archiv", delimiter: "/", subfolders: false },
    ]);
  });

  it("Liste: dieselbe Mail in zwei Labels einmal, mit beiden; Filter; Zwischenspeicher; nichts am Postfach geändert", async () => {
    const actor = await connected();
    await setMailFolders(actor, [{ path: "Brain", subfolders: true }, { path: "[Gmail]/Alle Nachrichten" }], deps());
    const page = await listInbox(actor, {}, deps());
    expect(page.items.map((i) => i.subject)).toEqual(["Rechnung Dezember", "Einladung"]);
    expect(page.items[0].folders.sort()).toEqual(["Brain", "Brain/Rechnungen", "[Gmail]/Alle Nachrichten"].sort());
    expect(page.items[0].folderLabels).toContain("Brain › Rechnungen");
    expect(page.items[0].hasAttachments).toBe(true);
    expect(page.folders.map((f) => f.path)).toEqual(["Brain", "Brain/Rechnungen", "[Gmail]/Alle Nachrichten"]);
    expect(page.fromCache).toBe(false);
    const filtered = await listInbox(actor, { folder: "Brain/Rechnungen" }, deps());
    expect(filtered.items.map((i) => i.subject)).toEqual(["Rechnung Dezember"]);
    expect(filtered.fromCache).toBe(true);
    const refreshed = await listInbox(actor, { refresh: true }, deps());
    expect(refreshed.fromCache).toBe(false);
    expect(fake.writes).toEqual([]);
    expect(fake.seenCount()).toBe(0);
  });

  it("Mail ansehen: HTML als Text, Anhänge; nur aus gewählten Ordnern", async () => {
    const actor = await connected();
    const page = await listInbox(actor, {}, deps());
    const inv = page.items.find((i) => i.subject === "Rechnung Dezember")!;
    const mail = await getInboxMessage(actor, inv.ref, deps());
    expect(mail.tooLarge).toBe(false);
    if (mail.tooLarge) return;
    expect(mail.message.fromHtml).toBe(true);
    expect(mail.message.text).toBe("Anbei die Rechnung.");
    expect(mail.message.attachments).toEqual([expect.objectContaining({ name: "rechnung.pdf", contentType: "application/pdf" })]);
    // Ordner „Archiv“ ist nicht gewählt: Eine Kennung dorthin wird abgelehnt.
    const foreign = `${Buffer.from("INBOX").toString("base64url")}.4711-1`;
    await expect(getInboxMessage(actor, foreign, deps())).rejects.toBeInstanceOf(MailError);
    expect(fake.writes).toEqual([]);
  });

  it("Übernehmen: Notiz + Datei mit Rechten, verlinkt; doppelte Übernahme erkannt; erneut möglich; Audit ohne Betreff", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const project = await makeProject(owner.id, ["mail"]);
    const topic = project.topics[0];
    const actor = await connected();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: actor.userId, role: "EDITOR" } });
    const inv = (await listInbox(actor, {}, deps())).items.find((i) => i.subject === "Rechnung Dezember")!;

    const r = await importMail(actor, { ref: inv.ref, target: `${project.id}:${topic.id}`, title: "", attachments: [0] }, deps());
    expect(r.status).toBe("imported");
    if (r.status !== "imported") return;
    const note = await prisma.note.findUniqueOrThrow({ where: { id: r.noteId } });
    expect(note.title).toBe("Rechnung Dezember");
    expect(note.topicId).toBe(topic.id);
    expect(note.content).toContain("**Von:** Gartenbau \\(rechnung@example.org\\)");
    expect(note.content).toContain("Anbei die Rechnung.");
    expect(note.content).toContain(`(/verweis/datei/${r.fileIds[0]})`);
    expect(note.content).not.toContain("tracker.example.org");
    const file = await prisma.fileEntry.findUniqueOrThrow({ where: { id: r.fileIds[0] } });
    expect(file).toMatchObject({ name: "rechnung.pdf", folder: "E-Mail-Anhänge", topicId: topic.id, mimeType: "application/pdf" });
    // Verweis aus der Notiz auf die Datei („Verwendet in“).
    expect(await prisma.noteReference.count({ where: { noteId: note.id, targetId: file.id } })).toBe(1);
    // Index-Job wie bei jeder Notiz.
    expect(await prisma.job.count({ where: { type: "rag.index", payload: { path: ["sourceId"], equals: note.id } } })).toBeGreaterThan(0);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "mail.import", userId: actor.userId } });
    expect(audit.entityId).toBe(note.id);
    expect(JSON.stringify(audit.details)).not.toContain("Rechnung");

    // Gleiche Message-ID über ein anderes Label: als schon übernommen erkannt.
    const page = await listInbox(actor, { refresh: true }, deps());
    expect(page.items.find((i) => i.subject === "Rechnung Dezember")?.imported?.noteId).toBe(note.id);
    const again = await importMail(actor, { ref: inv.ref, target: `${project.id}:${topic.id}`, attachments: [] }, deps());
    expect(again).toEqual({ status: "duplicate", existing: [expect.objectContaining({ noteId: note.id })] });
    const forced = await importMail(actor, { ref: inv.ref, target: `${project.id}:${topic.id}`, attachments: [0], again: true }, deps());
    expect(forced.status).toBe("imported");
    if (forced.status === "imported") {
      expect(forced.noteId).not.toBe(note.id);
      // Gleicher Name am Ort: durchnummeriert.
      expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: forced.fileIds[0] } })).name).toBe("rechnung (2).pdf");
    }

    // Ohne Schreibrecht am Ziel: abgelehnt, ohne dass etwas entsteht.
    const { user: other } = await makeUser();
    const foreignProject = await makeProject(other.id);
    const before = await prisma.note.count();
    await expect(importMail(actor, { ref: inv.ref, target: foreignProject.id, again: true }, deps())).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.note.count()).toBe(before);
    // Die Notiz ist ein normaler Inhalt: Der Eigentümer des Projekts sieht sie.
    expect(await prisma.note.count({ where: { projectId: project.id } })).toBe(2);
    void ownerActor;
    expect(fake.writes).toEqual([]);
    expect(fake.seenCount()).toBe(0);
  });

  it("fremder Nutzer und Admin sehen das Postfach nicht", async () => {
    const actor = await connected();
    const ref = (await listInbox(actor, {}, deps())).items[0].ref;
    const { actor: other } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    for (const a of [other, admin]) {
      expect(await getMailAccount(a)).toBeNull();
      await expect(listInbox(a, {}, deps())).rejects.toBeInstanceOf(NotFoundError);
      await expect(getInboxMessage(a, ref, deps())).rejects.toBeInstanceOf(NotFoundError);
    }
  });

  it("Verbindung entfernen löscht Zugangsdaten und Zwischenspeicher, Zuordnungen bleiben", async () => {
    const { user: owner } = await makeUser();
    const project = await makeProject(owner.id);
    const actor = await connected();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: actor.userId, role: "EDITOR" } });
    const inv = (await listInbox(actor, {}, deps())).items[0];
    await importMail(actor, { ref: inv.ref, target: project.id }, deps());
    expect(await removeMailAccount(actor)).toBe(true);
    expect(await prisma.mailAccount.count({ where: { userId: actor.userId } })).toBe(0);
    await expect(listInbox(actor, {}, deps())).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.mailImport.count({ where: { userId: actor.userId } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { userId: actor.userId, action: "mail.disconnect" } })).toBe(1);
    // Notiz gelöscht → Zuordnung weg (Kaskade).
    await prisma.note.deleteMany({ where: { projectId: project.id } });
    expect(await prisma.mailImport.count({ where: { userId: actor.userId } })).toBe(0);
  });

  it("Begrenzung: „Prüfen und speichern“ höchstens 5-mal in 10 Minuten", async () => {
    const { actor } = await makeUser();
    for (let i = 0; i < 5; i++) await saveMailAccount(actor, input({ password: "falsch" }), deps()).catch(() => undefined);
    const err = await saveMailAccount(actor, input(), deps()).catch((e) => e);
    expect((err as MailError).kind).toBe("busy");
  });
});
