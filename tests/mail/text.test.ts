/**
 * Reine Funktionen des Posteingangs: HTML → Text, Kopfzeilen, Dateinamen,
 * Links, Markdown der Notiz, Prüfwerte, Ordner, Zielprüfung (SSRF).
 */
import { describe, expect, it } from "vitest";

import { MailError } from "@/lib/mail/errors";
import { expandFolders, folderLabel, isSubfolder, mailRef, parseFolderSpecs, parseMailRef, type ServerFolder } from "@/lib/mail/folders";
import { classifyImapError } from "@/lib/mail/imap";
import { mailTestOverride, normalizeImapHost, resolveImapTarget, tlsModeFor } from "@/lib/mail/target";
import {
  addressesOf,
  buildMailNoteMarkdown,
  cleanBodyText,
  cleanHeader,
  defaultNoteTitle,
  escapeMarkdownInline,
  htmlToMailText,
  linkifyText,
  mailboxKeyOf,
  messageKeyOf,
  safeAttachmentName,
  safeMailHref,
} from "@/lib/mail/text";

const RLO = String.fromCharCode(0x202e);
const ZWSP = String.fromCharCode(0x200b);

describe("htmlToMailText", () => {
  it("nimmt nur Text: keine Skripte, Stile, Kopf; Bilder nur als Alternativtext", () => {
    const t = htmlToMailText(
      '<html><head><title>T</title><style>p{color:red}</style><script>alert(1)</script></head><body><p>Hallo <b>Welt</b></p><img src="https://tracker.example.org/p.gif" alt="Logo"><img src="https://tracker.example.org/q.gif"></body></html>',
    );
    expect(t).toBe("Hallo Welt\n\n[Bild: Logo]");
    expect(t).not.toContain("tracker");
    expect(t).not.toContain("alert");
  });

  it("Links als Text mit Adresse, nur http/https/mailto", () => {
    const t = htmlToMailText('<p><a href="https://example.org/konto">Zum Konto</a> <a href="javascript:alert(1)">Klick</a> <a href="mailto:anna@example.org">anna@example.org</a></p>');
    expect(t).toBe("Zum Konto <https://example.org/konto> Klick anna@example.org");
  });

  it("Absätze, Umbrüche, Listen, Tabellen, Entities", () => {
    const t = htmlToMailText("<div>Eins<br>Zwei</div><ul><li>A</li><li>B</li></ul><table><tr><td>x</td><td>y</td></tr></table><p>&lt;b&gt; &amp; &auml;</p>");
    expect(t).toBe("Eins\nZwei\n\n- A\n- B\n\nx y\n\n<b> & ä");
  });

  it("kaputtes HTML bricht nicht", () => {
    expect(htmlToMailText("<p>offen <b>fett <i>kursiv")).toBe("offen fett kursiv");
  });
});

describe("Kopfzeilen und Text", () => {
  it("einzeilig, ohne Steuer- und Richtungszeichen, begrenzt", () => {
    expect(cleanHeader(`Rechnung\r\n  ${RLO}fdp.exe${ZWSP}\u0007`, 300)).toBe("Rechnung fdp.exe");
    expect(cleanHeader("x".repeat(400), 300)).toHaveLength(300);
    expect(cleanHeader(undefined, 10)).toBe("");
  });

  it("Adressen samt Gruppen, bereinigt", () => {
    const a = addressesOf({ value: [{ name: "Anna", address: "anna@example.org" }, { name: "Team", group: [{ name: "", address: "b@example.org" }] }] });
    expect(a).toEqual([
      { name: "Anna", address: "anna@example.org" },
      { name: "", address: "b@example.org" },
    ]);
  });

  it("Text: CRLF, Leerzeilen, Kürzen", () => {
    expect(cleanBodyText("a\r\n\r\n\r\n\r\nb  \r\n").text).toBe("a\n\nb");
    const long = cleanBodyText("x".repeat(50), 10);
    expect(long).toEqual({ text: "x".repeat(10), truncated: true });
  });
});

describe("Links", () => {
  it("nur http/https/mailto, ohne Zugangsdaten", () => {
    expect(safeMailHref("https://example.org/a?b=1")).toBe("https://example.org/a?b=1");
    expect(safeMailHref("mailto:anna@example.org")).toBe("mailto:anna@example.org");
    expect(safeMailHref("javascript:alert(1)")).toBeNull();
    expect(safeMailHref("data:text/html,x")).toBeNull();
    expect(safeMailHref("https://user:pw@example.org/")).toBeNull();
  });

  it("linkifyText trennt Adressen, Satzzeichen bleiben draußen", () => {
    expect(linkifyText("Siehe https://example.org/x. Danke")).toEqual([
      { kind: "text", text: "Siehe " },
      { kind: "link", text: "https://example.org/x", href: "https://example.org/x" },
      { kind: "text", text: ". Danke" },
    ]);
    expect(linkifyText("javascript:alert(1)")).toEqual([{ kind: "text", text: "javascript:alert(1)" }]);
  });
});

describe("Dateinamen von Anhängen", () => {
  it("kein Pfad, keine Steuerzeichen, keine führenden Punkte", () => {
    expect(safeAttachmentName("../../etc/passwd", 0)).toBe("passwd");
    expect(safeAttachmentName("C:\\Windows\\evil.exe", 0)).toBe("evil.exe");
    expect(safeAttachmentName(`rechnung${RLO}fdp.exe`, 0)).toBe("rechnungfdp.exe");
    expect(safeAttachmentName(".htaccess", 0)).toBe("htaccess");
    expect(safeAttachmentName("a:b*c?.txt", 0)).toBe("a_b_c_.txt");
  });

  it("fehlender Name aus dem Typ, lange Namen behalten die Endung", () => {
    expect(safeAttachmentName("", 2, "application/pdf")).toBe("anhang-3.pdf");
    expect(safeAttachmentName(null, 0, "application/x-unbekannt")).toBe("anhang-1");
    const long = safeAttachmentName(`${"a".repeat(300)}.pdf`, 0);
    expect(long.length).toBeLessThanOrEqual(180);
    expect(long.endsWith(".pdf")).toBe(true);
  });
});

describe("Notiz", () => {
  const base = {
    from: [{ name: "Anna [x](javascript:1)", address: "anna@example.org" }],
    to: [{ name: "", address: "b@example.org" }],
    cc: [],
    date: new Date("2026-12-02T10:30:00Z"),
    subject: "Rechnung *Dezember*",
    text: "Hallo\n\n![pixel](https://tracker.example.org/p.gif)\n- [ ] bezahlen",
    textTruncated: false,
    attachments: [{ name: "rechnung.pdf", fileId: "f1", size: 2048 }],
  };

  it("Kopf entschärft, Datum als Code, Bilder neutralisiert, Anhänge verlinkt", () => {
    const md = buildMailNoteMarkdown(base);
    expect(md).toContain("**Von:** Anna \\[x\\]\\(javascript:1\\) \\(anna@example.org\\)");
    expect(md).toContain("**Datum:** `02.12.2026, 11:30`");
    expect(md).toContain("**Betreff:** Rechnung \\*Dezember\\*");
    expect(md).toContain("!\\[pixel](https://tracker.example.org/p.gif)");
    expect(md).not.toMatch(/(^|[^\\])!\[/);
    expect(md).toContain("- [ ] bezahlen");
    expect(md).toContain("- [rechnung.pdf](/verweis/datei/f1) (2 KB)");
  });

  it("ohne Text und mit ausgelassenen Anhängen", () => {
    const md = buildMailNoteMarkdown({ ...base, text: "", attachments: [], skipped: [{ name: "gross.zip", reason: "zu groß" }] });
    expect(md).toContain("Die Mail enthält keinen Text.");
    expect(md).toContain("- gross.zip — zu groß");
  });

  it("Titel: Betreff, sonst Datum", () => {
    expect(defaultNoteTitle("  Hallo  ", null)).toBe("Hallo");
    expect(defaultNoteTitle("", new Date("2026-12-02T10:30:00Z"))).toBe("E-Mail vom 02.12.2026, 11:30");
    expect(defaultNoteTitle("", null)).toBe("E-Mail");
    expect(escapeMarkdownInline("- Liste")).toBe("\\- Liste");
  });
});

describe("Prüfwerte", () => {
  it("Message-ID mit und ohne <>, sonst Ordner + UID", () => {
    const fb = { folder: "Brain", uidValidity: "1", uid: 5 };
    expect(messageKeyOf("<a@b>", fb)).toBe(messageKeyOf("a@b", { ...fb, folder: "Anders" }));
    expect(messageKeyOf(null, fb)).not.toBe(messageKeyOf(null, { ...fb, uid: 6 }));
    expect(mailboxKeyOf("IMAP.example.test", "Anna@Example.org")).toBe(mailboxKeyOf("imap.example.test", "anna@example.org"));
  });
});

describe("Ordner", () => {
  const list: ServerFolder[] = [
    { path: "INBOX", delimiter: "/", selectable: true },
    { path: "Brain", delimiter: "/", selectable: true },
    { path: "Brain/Rechnungen", delimiter: "/", selectable: true },
    { path: "Brain/Rechnungen/2026", delimiter: "/", selectable: true },
    { path: "Brainstorm", delimiter: "/", selectable: true },
    { path: "[Gmail]", delimiter: "/", selectable: false },
    { path: "[Gmail]/Alle Nachrichten", delimiter: "/", selectable: true },
  ];

  it("Unterordner nur mit Trennzeichen, nicht nach Namensanfang", () => {
    expect(isSubfolder("Brain/Rechnungen", "Brain", "/")).toBe(true);
    expect(isSubfolder("Brainstorm", "Brain", "/")).toBe(false);
    expect(isSubfolder("Brain/x", "Brain", null)).toBe(false);
  });

  it("expandFolders: mit/ohne Unterordner, fehlende, Noselect, ohne Doppelte", () => {
    expect(expandFolders([{ path: "Brain", delimiter: "/", subfolders: false }], list).paths).toEqual(["Brain"]);
    expect(expandFolders([{ path: "Brain", delimiter: "/", subfolders: true }, { path: "Brain/Rechnungen", delimiter: "/", subfolders: false }], list).paths).toEqual([
      "Brain",
      "Brain/Rechnungen",
      "Brain/Rechnungen/2026",
    ]);
    const r = expandFolders([{ path: "[Gmail]", delimiter: "/", subfolders: false }, { path: "Weg", delimiter: "/", subfolders: false }, { path: "inbox", delimiter: "/", subfolders: false }], list);
    expect(r).toEqual({ paths: ["INBOX"], missing: ["Weg"], capped: 0 });
  });

  it("gespeicherte Liste: Unbrauchbares fällt weg, höchstens 10", () => {
    expect(parseFolderSpecs([{ path: "A" }, { path: "" }, "x", { path: "A" }, { path: "B\u0001" }])).toEqual([{ path: "A", delimiter: null, subfolders: false }]);
    expect(parseFolderSpecs(Array.from({ length: 15 }, (_, i) => ({ path: `F${i}` })))).toHaveLength(10);
    expect(parseFolderSpecs(null)).toEqual([]);
  });

  it("Kennung einer Mail mit Postfach und Ordner, Rundweg und Ablehnung", () => {
    const ref = mailRef("cmabc123", "Brain/Bücher", "4711", 12);
    expect(parseMailRef(ref)).toEqual({ accountId: "cmabc123", folder: "Brain/Bücher", uidValidity: "4711", uid: 12 });
    expect(parseMailRef("abc")).toBeNull();
    expect(parseMailRef(`${Buffer.from("Brain").toString("base64url")}.1-1`)).toBeNull();
    expect(parseMailRef(`x.${Buffer.from("a\u0000b").toString("base64url")}.1-1`)).toBeNull();
    expect(parseMailRef(`x.${Buffer.from("A").toString("base64url")}.1-0`)).toBeNull();
    expect(parseMailRef(`x-y.${Buffer.from("A").toString("base64url")}.1-1`)).toBeNull();
    expect(folderLabel("Brain/Rechnungen", "/")).toBe("Brain › Rechnungen");
  });
});

describe("Ziel der Verbindung (SSRF)", () => {
  it("Hostname normalisieren, alles andere ablehnen", () => {
    expect(normalizeImapHost(" IMAP.Example.TEST. ")).toBe("imap.example.test");
    expect(normalizeImapHost("bücher.example")).toBe("xn--bcher-kva.example");
    for (const bad of ["https://imap.example.test", "imap.example.test:993", "user@imap.example.test", "imap.example.test/x", "a b", ""]) {
      expect(() => normalizeImapHost(bad), bad).toThrow(MailError);
    }
  });

  it("nur Ports 993 (TLS) und 143 (STARTTLS)", () => {
    expect(tlsModeFor("imap.example.test", 993, null)).toBe("implicit");
    expect(tlsModeFor("imap.example.test", 143, null)).toBe("starttls");
    expect(tlsModeFor("imap.example.test", 25, null)).toBeNull();
    expect(tlsModeFor("127.0.0.1", 40000, { host: "127.0.0.1", port: 40000, ca: null })).toBe("implicit");
  });

  it("interne Adressen und Namen gesperrt, auch wenn das DNS sie mischt; verbunden wird mit der geprüften Adresse", async () => {
    const blocked = async (host: string, lookup?: (h: string) => Promise<Array<{ address: string; family: number }>>) => {
      const err = await resolveImapTarget({ host, port: 993 }, { override: null, lookup }).catch((e) => e);
      return err instanceof MailError ? err.kind : "ok";
    };
    expect(await blocked("127.0.0.1")).toBe("blocked");
    expect(await blocked("169.254.169.254")).toBe("blocked");
    expect(await blocked("10.0.0.5")).toBe("blocked");
    expect(await blocked("::1")).toBe("blocked");
    expect(await blocked("localhost")).toBe("blocked");
    expect(await blocked("nas.local")).toBe("blocked");
    expect(await blocked("mailserver")).toBe("blocked");
    expect(await blocked("imap.example.test", async () => [{ address: "93.184.216.34", family: 4 }, { address: "192.168.1.1", family: 4 }])).toBe("blocked");
    expect(await blocked("imap.example.test", async () => { throw new Error("ENOTFOUND"); })).toBe("dns");
    let calls = 0;
    const t = await resolveImapTarget({ host: "imap.example.test", port: 993 }, { override: null, lookup: async () => (calls++, [{ address: "2a01:4f8::1", family: 6 }, { address: "93.184.216.34", family: 4 }]) });
    expect(t).toEqual({ host: "imap.example.test", port: 993, address: "93.184.216.34", servername: "imap.example.test", tlsMode: "implicit" });
    expect(calls).toBe(1);
  });

  it("Test-Ausnahme nur mit Test-Datenbank und nur 127.0.0.1", () => {
    expect(mailTestOverride({ MAIL_IMAP_TEST_ORIGIN: "127.0.0.1:4000", DATABASE_URL: "postgresql://x@h/db_test" })).toEqual({ host: "127.0.0.1", port: 4000, ca: null });
    expect(mailTestOverride({ MAIL_IMAP_TEST_ORIGIN: "127.0.0.1:4000", DATABASE_URL: "postgresql://x@h/digitalbrain" })).toBeNull();
    expect(mailTestOverride({ MAIL_IMAP_TEST_ORIGIN: "10.0.0.1:4000", DATABASE_URL: "postgresql://x@h/db_test" })).toBeNull();
  });

  it("Fehlerbilder der Bibliothek", () => {
    expect(classifyImapError({ authenticationFailed: true }).kind).toBe("auth");
    expect(classifyImapError({ code: "DEPTH_ZERO_SELF_SIGNED_CERT" }).kind).toBe("tls");
    expect(classifyImapError({ code: "ERR_TLS_CERT_ALTNAME_INVALID" }).kind).toBe("tls");
    expect(classifyImapError({ tlsFailed: true }).kind).toBe("starttls");
    expect(classifyImapError({ code: "ECONNREFUSED" }).kind).toBe("connect");
    expect(classifyImapError({ code: "GREETING_TIMEOUT" }).kind).toBe("timeout");
    expect(classifyImapError(new Error("x")).kind).toBe("protocol");
  });
});
