/**
 * Posteingang mit Datenbank und Schein-IMAP-Server (scripts/imap-fake.mjs):
 * Schalter, Zugangsdaten verschlüsselt und nie in Antworten, mehrere
 * Postfächer je Person (Obergrenze, gleiches Postfach nur einmal, eines
 * fehlerhaft blockiert die anderen nicht, Entfernen eines lässt die anderen
 * unberührt), Ordner/Labels, Liste mit derselben Mail in zwei Labels,
 * Übernahme aus beiden Postfächern mit Rechten, doppelte Übernahme, fremder
 * Nutzer/Admin sieht nichts, API-Key nicht. Und: Die App ändert am Postfach nichts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildMail, startImapFake } from "../../scripts/imap-fake.mjs";
import type { Actor } from "@/lib/access";
import { openSecret, sealSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  checkMailAccount,
  getMailAccount,
  listMailAccounts,
  listMailFolders,
  MAIL_ACCOUNTS_MAX,
  MAIL_PASSWORD_PURPOSE,
  mailInboxNavState,
  removeMailAccount,
  saveMailAccount,
  setMailFolders,
} from "@/lib/mail/account";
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
const WORK_USER = "arbeit@example.org";
const WORK_PASSWORD = "arbeit-passwort";
const invoice = buildMail({
  subject: "Rechnung Dezember",
  from: "Gartenbau <rechnung@example.org>",
  html: '<p>Anbei die <b>Rechnung</b>.</p><img src="https://tracker.example.org/p.gif">',
  attachments: [{ filename: "rechnung.pdf", contentType: "application/pdf", content: "%PDF-1.4\n%%EOF\n" }],
  date: new Date("2026-12-02T10:00:00Z"),
});
const invitation = buildMail({ subject: "Einladung", text: "Elternabend am Montag.", date: new Date("2026-12-01T10:00:00Z") });
const offer = buildMail({ subject: "Angebot", text: "Unser Angebot.", date: new Date("2026-12-03T10:00:00Z") });

const deps = () => ({ override: { host: "127.0.0.1", port: fake.port, ca: fake.ca } });
const input = (over: Partial<{ id: string; label: string; host: string; port: number; username: string; password: string }> = {}) => ({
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

/** Neuer Nutzer mit dem Postfach „Privat“; liefert Akteur und Postfach-Id. */
async function connected(): Promise<{ actor: Actor; id: string }> {
  const { actor } = await makeUser();
  const r = await saveMailAccount(actor, input({ label: "Privat" }), deps());
  return { actor, id: r.account.id };
}

describe.skipIf(!hasTestDb)("Posteingang mit Datenbank", () => {
  beforeAll(async () => {
    fake = await startImapFake({
      users: {
        [MAILBOX_USER]: {
          password: PASSWORD,
          mailboxes: { Brain: [invitation, invoice], "Brain/Rechnungen": [invoice], Archiv: [], "[Gmail]": [], "[Gmail]/Alle Nachrichten": [invitation, invoice] },
        },
        [WORK_USER]: { password: WORK_PASSWORD, mailboxes: { Brain: [offer] } },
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
    await expect(listMailAccounts(actor)).rejects.toBeInstanceOf(NotFoundError);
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
    await expect(listMailAccounts(keyActor)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(listInbox(keyActor, {}, deps())).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await mailInboxNavState(keyActor)).toEqual({ enabled: false, connected: false });
  });

  it("Verbinden: Passwort verschlüsselt, nie in Antworten oder AuditLog, „Brain“ vorgewählt, Bezeichnung", async () => {
    const { actor } = await makeUser();
    const r = await saveMailAccount(actor, input({ label: "  Privat  " }), deps());
    expect(JSON.stringify(r)).not.toContain(PASSWORD);
    expect(r.account.label).toBe("Privat");
    expect(r.account.folders).toEqual([{ path: "Brain", delimiter: "/", subfolders: false }]);
    expect(r.check.folders.map((f) => f.path)).toEqual(expect.arrayContaining(["Brain", "Brain/Rechnungen", "[Gmail]"]));
    const row = await prisma.mailAccount.findUniqueOrThrow({ where: { id: r.account.id } });
    expect(row.passwordEnc).not.toContain(PASSWORD);
    expect(openSecret(row.passwordEnc, MAIL_PASSWORD_PURPOSE)).toBe(PASSWORD);
    const view = await getMailAccount(actor, r.account.id);
    expect(JSON.stringify(view)).not.toContain(PASSWORD);
    expect(view).not.toHaveProperty("passwordEnc");
    const logs = await prisma.auditLog.findMany({ where: { userId: actor.userId, action: { startsWith: "mail." } } });
    expect(logs.map((l) => l.action)).toEqual(["mail.connect"]);
    expect(JSON.stringify(logs)).not.toContain(PASSWORD);
    expect(JSON.stringify(logs)).not.toContain(MAILBOX_USER);
    expect(await mailInboxNavState(actor)).toEqual({ enabled: true, connected: true });
    // Ohne Bezeichnung: Vorgabe aus dem Benutzernamen.
    const { actor: b } = await makeUser();
    expect((await saveMailAccount(b, input(), deps())).account.label).toBe(MAILBOX_USER);
  });

  it("falsches Passwort: abgelehnt, nichts gespeichert; leeres Passwort nur beim selben Postfach", async () => {
    const { actor } = await makeUser();
    const err = await saveMailAccount(actor, input({ password: "falsch" }), deps()).catch((e) => e);
    expect((err as MailError).kind).toBe("auth");
    expect(await prisma.mailAccount.count({ where: { userId: actor.userId } })).toBe(0);
    const { account } = await saveMailAccount(actor, input(), deps());
    // Gleiches Postfach, leeres Passwort: das gespeicherte bleibt.
    await expect(saveMailAccount(actor, input({ id: account.id, password: "", label: "Neu" }), deps())).resolves.toBeTruthy();
    // Anderer Benutzername: Passwort Pflicht (sonst ginge das gespeicherte an ein anderes Konto/einen anderen Server).
    await expect(saveMailAccount(actor, input({ id: account.id, password: "", username: WORK_USER }), deps())).rejects.toBeInstanceOf(ValidationError);
    // Neues Postfach ohne Passwort: immer abgelehnt.
    await expect(saveMailAccount(actor, input({ password: "", username: WORK_USER }), deps())).rejects.toBeInstanceOf(ValidationError);
    await expect(saveMailAccount(actor, input({ port: 25 }), deps())).rejects.toBeInstanceOf(MailError);
  });

  it("mehrere Postfächer: gleiches Postfach nur einmal, höchstens 5, fremde Id unsichtbar", async () => {
    const { actor, id } = await connected();
    await expect(saveMailAccount(actor, input(), deps())).rejects.toBeInstanceOf(ConflictError);
    const work = await saveMailAccount(actor, input({ label: "Arbeit", username: WORK_USER, password: WORK_PASSWORD }), deps());
    expect((await listMailAccounts(actor)).map((a) => a.label)).toEqual(["Privat", "Arbeit"]);
    // Obergrenze (direkt angelegte Zeilen, damit kein weiterer Schein-Nutzer nötig ist).
    for (let i = 0; i < MAIL_ACCOUNTS_MAX - 2; i++) {
      await prisma.mailAccount.create({ data: { userId: actor.userId, host: "imap.example.test", port: 993, username: `x${i}@example.org`, passwordEnc: sealSecret("x", MAIL_PASSWORD_PURPOSE), mailboxKey: `k${i}` } });
    }
    await expect(saveMailAccount(actor, input({ username: "neu@example.org" }), deps())).rejects.toBeInstanceOf(ValidationError);
    // Ein anderer Nutzer kann die Id nicht benutzen.
    const { actor: other } = await makeUser();
    await expect(getMailAccount(other, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(checkMailAccount(other, work.account.id, deps())).rejects.toBeInstanceOf(NotFoundError);
    await expect(saveMailAccount(other, input({ id, password: "" }), deps())).rejects.toBeInstanceOf(NotFoundError);
    expect(await removeMailAccount(other, id)).toBe(false);
    expect(await prisma.mailAccount.count({ where: { id } })).toBe(1);
  });

  it("Ordner wählen: nur aus der Liste, nicht Noselect, höchstens 10", async () => {
    const { actor, id } = await connected();
    const list = await listMailFolders(actor, id, deps());
    expect(list.find((f) => f.path === "[Gmail]")?.selectable).toBe(false);
    await expect(setMailFolders(actor, id, [{ path: "Gibtsnicht" }], deps())).rejects.toBeInstanceOf(ValidationError);
    await expect(setMailFolders(actor, id, [{ path: "[Gmail]" }], deps())).rejects.toBeInstanceOf(ValidationError);
    await expect(setMailFolders(actor, id, Array.from({ length: 11 }, (_, i) => ({ path: `F${i}` })), deps())).rejects.toThrow();
    const saved = await setMailFolders(actor, id, [{ path: "Brain", subfolders: true }, { path: "Archiv" }], deps());
    expect(saved).toEqual([
      { path: "Brain", delimiter: "/", subfolders: true },
      { path: "Archiv", delimiter: "/", subfolders: false },
    ]);
  });

  it("Liste: dieselbe Mail in zwei Labels einmal, mit beiden; Filter; Zwischenspeicher; nichts am Postfach geändert", async () => {
    const { actor, id } = await connected();
    await setMailFolders(actor, id, [{ path: "Brain", subfolders: true }, { path: "[Gmail]/Alle Nachrichten" }], deps());
    const page = await listInbox(actor, {}, deps());
    expect(page.items.map((i) => i.subject)).toEqual(["Rechnung Dezember", "Einladung"]);
    expect(page.items[0].folders.sort()).toEqual(["Brain", "Brain/Rechnungen", "[Gmail]/Alle Nachrichten"].sort());
    expect(page.items[0].folderLabels).toContain("Brain › Rechnungen");
    expect(page.items[0].accountLabel).toBe("Privat");
    expect(page.items[0].hasAttachments).toBe(true);
    expect(page.accounts[0].folders.map((f) => f.path)).toEqual(["Brain", "Brain/Rechnungen", "[Gmail]/Alle Nachrichten"]);
    expect(page.accounts[0].fromCache).toBe(false);
    const filtered = await listInbox(actor, { account: id, folder: "Brain/Rechnungen" }, deps());
    expect(filtered.items.map((i) => i.subject)).toEqual(["Rechnung Dezember"]);
    expect(filtered.accounts[0].fromCache).toBe(true);
    const refreshed = await listInbox(actor, { refresh: true }, deps());
    expect(refreshed.accounts[0].fromCache).toBe(false);
    expect(fake.writes).toEqual([]);
    expect(fake.seenCount()).toBe(0);
  });

  it("zwei Postfächer in einer Liste; ein fehlerhaftes blockiert das andere nicht; Filter nach Postfach", async () => {
    const { actor, id } = await connected();
    const work = (await saveMailAccount(actor, input({ label: "Arbeit", username: WORK_USER, password: WORK_PASSWORD }), deps())).account.id;
    const both = await listInbox(actor, {}, deps());
    expect(both.items.map((i) => `${i.accountLabel}: ${i.subject}`)).toEqual(["Arbeit: Angebot", "Privat: Rechnung Dezember", "Privat: Einladung"]);
    expect(both.accounts.map((a) => a.error)).toEqual([null, null]);
    expect((await listInbox(actor, { account: work }, deps())).items.map((i) => i.subject)).toEqual(["Angebot"]);

    // „Arbeit“ kaputt: Passwort beim Anbieter geändert. „Privat“ erscheint trotzdem.
    await prisma.mailAccount.update({ where: { id: work }, data: { passwordEnc: sealSecret("veraltet", MAIL_PASSWORD_PURPOSE) } });
    resetMailCache();
    const broken = await listInbox(actor, {}, deps());
    expect(broken.items.map((i) => i.subject)).toEqual(["Rechnung Dezember", "Einladung"]);
    const state = broken.accounts.find((a) => a.id === work)!;
    expect(state.error).toContain("Anmeldung abgelehnt");
    expect(broken.accounts.find((a) => a.id === id)?.error).toBeNull();
    // Zustand der letzten Prüfung steht am Postfach.
    expect((await getMailAccount(actor, work)).lastError).toContain("Anmeldung abgelehnt");
    expect((await getMailAccount(actor, id)).lastError).toBeNull();
    // Unlesbares Passwort (AUTH_SECRET geändert) trifft ebenfalls nur sein Postfach.
    await prisma.mailAccount.update({ where: { id: work }, data: { passwordEnc: "v1.kaputt" } });
    resetMailCache();
    const unreadable = await listInbox(actor, {}, deps());
    expect(unreadable.items).toHaveLength(2);
    expect(unreadable.accounts.find((a) => a.id === work)?.error).toContain("lässt sich nicht mehr lesen");
  });

  it("Mail ansehen: HTML als Text, Anhänge; nur aus gewählten Ordnern und eigenen Postfächern", async () => {
    const { actor } = await connected();
    const page = await listInbox(actor, {}, deps());
    const inv = page.items.find((i) => i.subject === "Rechnung Dezember")!;
    const mail = await getInboxMessage(actor, inv.ref, deps());
    expect(mail.tooLarge).toBe(false);
    expect(mail.accountLabel).toBe("Privat");
    if (mail.tooLarge) return;
    expect(mail.message.fromHtml).toBe(true);
    expect(mail.message.text).toBe("Anbei die Rechnung.");
    expect(mail.message.attachments).toEqual([expect.objectContaining({ name: "rechnung.pdf", contentType: "application/pdf" })]);
    // Ordner „INBOX“ ist nicht gewählt: Eine Kennung dorthin wird abgelehnt.
    const foreignFolder = `${inv.accountId}.${Buffer.from("INBOX").toString("base64url")}.4711-1`;
    await expect(getInboxMessage(actor, foreignFolder, deps())).rejects.toBeInstanceOf(MailError);
    // Kennung eines fremden Postfachs: nicht gefunden.
    const { actor: other } = await makeUser();
    await expect(getInboxMessage(other, inv.ref, deps())).rejects.toBeInstanceOf(NotFoundError);
    expect(fake.writes).toEqual([]);
  });

  it("Übernehmen: Notiz + Datei mit Rechten, verlinkt; doppelte Übernahme erkannt; erneut möglich; Audit ohne Betreff", async () => {
    const { user: owner } = await makeUser();
    const project = await makeProject(owner.id, ["mail"]);
    const topic = project.topics[0];
    const { actor } = await connected();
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
    expect(await prisma.noteReference.count({ where: { noteId: note.id, targetId: file.id } })).toBe(1);
    expect(await prisma.job.count({ where: { type: "rag.index", payload: { path: ["sourceId"], equals: note.id } } })).toBeGreaterThan(0);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "mail.import", userId: actor.userId } });
    expect(audit.entityId).toBe(note.id);
    expect(JSON.stringify(audit.details)).not.toContain("Rechnung");

    const page = await listInbox(actor, { refresh: true }, deps());
    expect(page.items.find((i) => i.subject === "Rechnung Dezember")?.imported?.noteId).toBe(note.id);
    const again = await importMail(actor, { ref: inv.ref, target: `${project.id}:${topic.id}`, attachments: [] }, deps());
    expect(again).toEqual({ status: "duplicate", existing: [expect.objectContaining({ noteId: note.id })] });
    const forced = await importMail(actor, { ref: inv.ref, target: `${project.id}:${topic.id}`, attachments: [0], again: true }, deps());
    expect(forced.status).toBe("imported");
    if (forced.status === "imported") {
      expect(forced.noteId).not.toBe(note.id);
      expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: forced.fileIds[0] } })).name).toBe("rechnung (2).pdf");
    }

    const { user: other } = await makeUser();
    const foreignProject = await makeProject(other.id);
    const before = await prisma.note.count();
    await expect(importMail(actor, { ref: inv.ref, target: foreignProject.id, again: true }, deps())).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.note.count()).toBe(before);
    expect(await prisma.note.count({ where: { projectId: project.id } })).toBe(2);
    expect(fake.writes).toEqual([]);
    expect(fake.seenCount()).toBe(0);
  });

  it("Übernahme aus zwei Postfächern; Doppel-Erkennung je Postfach; Entfernen eines Postfachs lässt das andere unberührt", async () => {
    const { user: owner } = await makeUser();
    const project = await makeProject(owner.id);
    const { actor, id } = await connected();
    const work = (await saveMailAccount(actor, input({ label: "Arbeit", username: WORK_USER, password: WORK_PASSWORD }), deps())).account.id;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: actor.userId, role: "EDITOR" } });
    const items = (await listInbox(actor, {}, deps())).items;
    const fromWork = items.find((i) => i.accountId === work)!;
    const fromPrivate = items.find((i) => i.accountId === id)!;
    const a = await importMail(actor, { ref: fromWork.ref, target: project.id }, deps());
    const b = await importMail(actor, { ref: fromPrivate.ref, target: project.id }, deps());
    expect([a.status, b.status]).toEqual(["imported", "imported"]);
    const keys = await prisma.mailImport.findMany({ where: { userId: actor.userId }, select: { mailboxKey: true } });
    expect(new Set(keys.map((k) => k.mailboxKey)).size).toBe(2);

    // Entfernen von „Arbeit“: Zugangsdaten weg, „Privat“ und alle Zuordnungen bleiben.
    expect(await removeMailAccount(actor, work)).toBe(true);
    expect((await listMailAccounts(actor)).map((x) => x.id)).toEqual([id]);
    expect(await prisma.mailImport.count({ where: { userId: actor.userId } })).toBe(2);
    const after = await listInbox(actor, {}, deps());
    expect(after.accounts.map((x) => x.id)).toEqual([id]);
    expect(after.items.find((i) => i.ref === fromPrivate.ref)?.imported).not.toBeNull();
    await expect(getInboxMessage(actor, fromWork.ref, deps())).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.auditLog.count({ where: { userId: actor.userId, action: "mail.disconnect" } })).toBe(1);
    // Notizen gelöscht → Zuordnungen weg (Kaskade).
    await prisma.note.deleteMany({ where: { projectId: project.id } });
    expect(await prisma.mailImport.count({ where: { userId: actor.userId } })).toBe(0);
  });

  it("fremder Nutzer und Admin sehen keines der Postfächer", async () => {
    const { actor } = await connected();
    await saveMailAccount(actor, input({ label: "Arbeit", username: WORK_USER, password: WORK_PASSWORD }), deps());
    const ref = (await listInbox(actor, {}, deps())).items[0].ref;
    const { actor: other } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    for (const a of [other, admin]) {
      expect(await listMailAccounts(a)).toEqual([]);
      await expect(listInbox(a, {}, deps())).rejects.toBeInstanceOf(NotFoundError);
      await expect(getInboxMessage(a, ref, deps())).rejects.toBeInstanceOf(NotFoundError);
    }
  });

  it("Begrenzung: „Prüfen und speichern“ höchstens 10-mal in 10 Minuten je Person (nicht je Postfach)", async () => {
    const { actor } = await makeUser();
    for (let i = 0; i < 10; i++) await saveMailAccount(actor, input({ username: `rate${i}@example.org`, password: "falsch" }), deps()).catch(() => undefined);
    const err = await saveMailAccount(actor, input(), deps()).catch((e) => e);
    expect((err as MailError).kind).toBe("busy");
  });
});
