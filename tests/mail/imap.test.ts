/**
 * IMAP-Zugriff gegen den Schein-Server im Testprozess (scripts/imap-fake.mjs):
 * Anmeldung, Ordner nur lesend, Kopfzeilen, ganze Mail, Fehlerbilder, und
 * dass die App am Postfach nichts ändert. Ohne Datenbank.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildMail, startImapFake } from "../../scripts/imap-fake.mjs";
import { MailError } from "@/lib/mail/errors";
import { expandFolders } from "@/lib/mail/folders";
import { listFolders, MAIL_MAX_BYTES, openFolderReadOnly, withImap } from "@/lib/mail/imap";
import { parseMailHeaders, parseMailSource } from "@/lib/mail/parse";

type Fake = Awaited<ReturnType<typeof startImapFake>>;
let fake: Fake;
const user = "anna@example.org";
const password = "geheim app passwort";

beforeAll(async () => {
  fake = await startImapFake({
    users: {
      [user]: {
        password,
        mailboxes: {
          Brain: [
            buildMail({ subject: "Erste", text: "Hallo Welt", messageId: "<eins@example.org>" }),
            buildMail({ subject: "=?utf-8?B?w5xiZXJ3ZWlzdW5n?=", html: "<p>Text <img src='https://tracker.example.org/x.gif'></p>", attachments: [{ filename: "../../etc/passwd", content: "x" }] }),
          ],
          Archiv: [],
          "Brain/Rechnungen": [],
          // Modified-UTF-7 auf dem Draht: „Brain/Bücher“
          "Brain/B&APw-cher": [],
          "[Gmail]": [],
          "[Gmail]/Alle Nachrichten": [],
        },
      },
    },
    noselect: ["[Gmail]"],
  });
});
afterAll(async () => {
  await fake?.close();
});

const creds = () => ({ host: "127.0.0.1", port: fake.port, username: user, password });
const opts = () => ({ userId: "u-imap", override: { host: "127.0.0.1", port: fake.port, ca: fake.ca } });

describe("withImap gegen den Schein-Server", () => {
  it("meldet sich an, öffnet den Ordner nur lesend (EXAMINE) und liest Kopfzeilen und Mail mit PEEK", async () => {
    const result = await withImap(
      creds(),
      async (client) => {
        const box = await openFolderReadOnly(client, "Brain");
        const heads: Buffer[] = [];
        for await (const m of client.fetch("1:*", { uid: true, size: true, headers: ["from", "subject", "message-id", "content-type"] })) heads.push(m.headers!);
        const one = await client.fetchOne("1", { uid: true, source: { maxLength: MAIL_MAX_BYTES } }, { uid: true });
        return { box, heads, source: one ? one.source : null };
      },
      opts(),
    );
    expect(result.box.exists).toBe(2);
    expect(result.box.uidValidity).toBe("4711");
    const h = await parseMailHeaders(result.heads[1]);
    expect(h.subject).toBe("Überweisung");
    expect(h.hasAttachments).toBe(true);
    const msg = await parseMailSource(result.source!);
    expect(msg.subject).toBe("Erste");
    expect(msg.text).toBe("Hallo Welt");
    expect(msg.messageId).toBe("eins@example.org");
    const cmds = fake.log.map((l) => l.cmd);
    expect(cmds).toContain("EXAMINE");
    expect(cmds).not.toContain("SELECT");
    expect(fake.writes).toEqual([]);
    expect(fake.seenCount()).toBe(0);
  });

  it("HTML-Mail wird Text, Anhangname ohne Pfad", async () => {
    const source = await withImap(creds(), async (c) => {
      await openFolderReadOnly(c, "Brain");
      const m = await c.fetchOne("2", { source: true });
      if (!m || !m.source) throw new Error("Mail fehlt");
      return m.source;
    }, opts());
    const msg = await parseMailSource(source);
    expect(msg.fromHtml).toBe(true);
    expect(msg.text).toBe("Text");
    expect(msg.attachments[0].name).toBe("passwd");
  });

  it("falsches Passwort → Anmeldung abgelehnt", async () => {
    const err = await withImap({ ...creds(), password: "falsch" }, async () => 1, opts()).catch((e) => e);
    expect(err).toBeInstanceOf(MailError);
    expect((err as MailError).kind).toBe("auth");
  });

  it("fehlender Ordner → Liste der vorhandenen", async () => {
    const err = await withImap(creds(), (c) => openFolderReadOnly(c, "Gibtsnicht"), opts()).catch((e) => e);
    expect((err as MailError).kind).toBe("folder");
    expect((err as MailError).folders).toEqual(expect.arrayContaining(["Archiv", "Brain", "INBOX"]));
    expect((err as MailError).folders).not.toContain("[Gmail]");
  });

  it("Ordnerliste: Trennzeichen, verschachtelt, Modified-UTF-7 lesbar, Noselect nicht wählbar", async () => {
    const list = await withImap(creds(), (c) => listFolders(c), opts());
    const byPath = new Map(list.map((f) => [f.path, f]));
    expect(byPath.get("Brain/Bücher")).toEqual({ path: "Brain/Bücher", delimiter: "/", selectable: true });
    expect(byPath.get("[Gmail]")?.selectable).toBe(false);
    expect(byPath.get("[Gmail]/Alle Nachrichten")?.selectable).toBe(true);
    const ex = expandFolders([{ path: "Brain", delimiter: "/", subfolders: true }, { path: "[Gmail]", delimiter: "/", subfolders: false }, { path: "Weg", delimiter: "/", subfolders: false }], list);
    expect(ex.paths).toEqual(["Brain", "Brain/Bücher", "Brain/Rechnungen"]);
    expect(ex.missing).toEqual(["Weg"]);
    // Der dekodierte Name lässt sich wieder öffnen (imapflow kodiert beim Senden).
    const box = await withImap(creds(), (c) => openFolderReadOnly(c, "Brain/Bücher", list), opts());
    expect(box.exists).toBe(0);
  });

  it("ohne vertrautes Zertifikat → Zertifikatsfehler", async () => {
    const err = await withImap(creds(), async () => 1, { userId: "u-imap", override: { host: "127.0.0.1", port: fake.port, ca: null } }).catch((e) => e);
    expect((err as MailError).kind).toBe("tls");
  });

  it("ohne Test-Ausnahme sind Loopback und fremde Ports gesperrt", async () => {
    const err = await withImap(creds(), async () => 1, { userId: "u-imap", override: null }).catch((e) => e);
    expect((err as MailError).kind).toBe("blocked");
    const err2 = await withImap({ ...creds(), port: 993 }, async () => 1, { userId: "u-imap", override: null }).catch((e) => e);
    expect((err2 as MailError).kind).toBe("blocked");
  });

  it("Frist der Sitzung schließt hart", async () => {
    const t0 = Date.now();
    const err = await withImap(creds(), () => new Promise(() => undefined), { ...opts(), deadlineMs: 800 }).catch((e) => e);
    expect((err as MailError).kind).toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it("höchstens sechs gleichzeitige Sitzungen je Nutzer (5 Postfächer parallel + 1)", async () => {
    const slow = () => withImap(creds(), () => new Promise((r) => setTimeout(r, 600)), { ...opts(), userId: "u-busy" });
    const results = await Promise.allSettled(Array.from({ length: 7 }, slow));
    const busy = results.filter((r) => r.status === "rejected" && (r.reason as MailError).kind === "busy");
    expect(busy).toHaveLength(1);
  });
});
