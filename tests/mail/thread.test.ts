/**
 * E-Mail-Verläufe (lib/mail/thread.ts, Notiz-Markdown in lib/mail/text.ts):
 * Verlaufsbildung über Verweise, fehlende Zwischen-Mail, Server-Hinweis,
 * Betreff-Rückfall mit Gegenbeispielen, mehrere Ordner; Betreff-Bereinigung;
 * Zitat-Erkennung; Anhang-Dubletten; Kennung eines Verlaufs; Notiz-Markdown;
 * Eingabeprüfung mit langen Kennungen.
 */
import { describe, expect, it } from "vitest";

import { inboxEntries } from "@/lib/mail/inbox";
import type { MailListItem } from "@/lib/mail/cache";
import { mailRef } from "@/lib/mail/folders";
import { mailImportInput } from "@/lib/mail/import";
import { buildThreadAppendMarkdown, buildThreadNoteMarkdown, QUOTE_OMITTED_NOTE } from "@/lib/mail/text";
import {
  attachmentHash,
  buildThreads,
  collectThreadAttachments,
  displaySubject,
  hasReplyPrefix,
  MAIL_THREAD_MAX,
  MAIL_THREAD_REF_MAX,
  normalizeSubject,
  parseReferenceIds,
  parseThreadRef,
  quotesEarlierMail,
  splitQuotedText,
  threadRef,
  type ThreadCandidate,
} from "@/lib/mail/thread";

const day = (n: number, h = 10) => new Date(Date.UTC(2026, 10, n, h));
type C = ThreadCandidate & { name: string };
function mail(name: string, over: Partial<ThreadCandidate> = {}): C {
  return { name, messageId: `${name}@example.org`, inReplyTo: null, references: [], subject: "Jahresabrechnung 2025", date: day(1), participants: ["anna@example.org", "verwaltung@example.org"], ...over };
}
const names = (threads: C[][]) => threads.map((t) => t.map((m) => m.name));

describe("Betreff", () => {
  it("entfernt Re:/AW:/WG:/Fwd:/Fw:/Antwort: auch mehrfach und gemischt, Listen-Kennzeichen behutsam", () => {
    expect(normalizeSubject("AW: Re: WG: Jahresabrechnung 2025")).toBe("jahresabrechnung 2025");
    expect(normalizeSubject("Fwd: FW: Antwort: Jahresabrechnung  2025")).toBe("jahresabrechnung 2025");
    expect(normalizeSubject("Re[2]: AW(3): Angebot")).toBe("angebot");
    expect(normalizeSubject("[Verein] Re: [Verein] Sommerfest")).toBe("sommerfest");
    // Nur ein Kennzeichen, sonst nichts: bleibt stehen.
    expect(normalizeSubject("[Erinnerung]")).toBe("[erinnerung]");
    // „Rechnung: Dezember“ ist kein Präfix.
    expect(normalizeSubject("Rechnung: Dezember")).toBe("rechnung: dezember");
    expect(normalizeSubject("Reise nach Rom")).toBe("reise nach rom");
    expect(hasReplyPrefix("AW: Jahresabrechnung")).toBe(true);
    expect(hasReplyPrefix("[Liste] Re: Frage")).toBe(true);
    expect(hasReplyPrefix("Jahresabrechnung")).toBe(false);
    expect(displaySubject("AW: AW: Jahresabrechnung 2025")).toBe("Jahresabrechnung 2025");
    expect(displaySubject("Re:")).toBe("Re:");
  });

  it("liest Verweise aus Rohtext und Listen, ohne Doppelte, begrenzt", () => {
    expect(parseReferenceIds("<a@x.org> <b@x.org>\r\n <a@x.org>")).toEqual(["a@x.org", "b@x.org"]);
    expect(parseReferenceIds(["<a@x.org>", "c@x.org"])).toEqual(["a@x.org", "c@x.org"]);
    const many = Array.from({ length: 50 }, (_, i) => `<id${i}@x.org>`).join(" ");
    const ids = parseReferenceIds(many);
    expect(ids).toHaveLength(30);
    expect(ids[0]).toBe("id0@x.org");
    expect(ids[29]).toBe("id49@x.org");
    expect(parseReferenceIds(`<${"x".repeat(300)}@x.org>`)).toEqual([]);
  });
});

describe("Verlauf bilden", () => {
  it("verbindet über In-Reply-To und References; chronologisch; neueste Verläufe zuerst", () => {
    const a = mail("a", { date: day(1) });
    const b = mail("b", { subject: "AW: Jahresabrechnung 2025", inReplyTo: "a@example.org", references: ["a@example.org"], date: day(2) });
    const c = mail("c", { subject: "AW: AW: Jahresabrechnung 2025", references: ["a@example.org", "b@example.org"], date: day(3) });
    const other = mail("x", { subject: "Einladung", date: day(5), participants: ["schule@example.org"] });
    expect(names(buildThreads([c, other, a, b]))).toEqual([["x"], ["a", "b", "c"]]);
  });

  it("toleriert eine fehlende Zwischen-Mail (beide Antworten nennen dieselbe Kennung)", () => {
    const b = mail("b", { inReplyTo: "fehlt@example.org", references: ["fehlt@example.org"], date: day(2) });
    const c = mail("c", { references: ["wurzel@example.org", "fehlt@example.org"], date: day(3) });
    expect(names(buildThreads([b, c]))).toEqual([["b", "c"]]);
  });

  it("nutzt die Verlaufs-Kennung des Servers als zusätzlichen Hinweis", () => {
    const a = mail("a", { threadHint: "177", subject: "Foto", date: day(1) });
    const b = mail("b", { threadHint: "177", subject: "Ganz anders", date: day(2) });
    const c = mail("c", { threadHint: "178", subject: "Foto", date: day(3) });
    expect(names(buildThreads([a, b, c]))).toEqual([["c"], ["a", "b"]]);
  });

  it("Rückfall Betreff: Antwort ohne Verweise schließt an, wenn Teilnehmer und Zeitraum passen", () => {
    const a = mail("a", { messageId: null, date: day(1) });
    const b = mail("b", { messageId: null, subject: "AW: Jahresabrechnung 2025", date: day(4), participants: ["verwaltung@example.org"] });
    const c = mail("c", { messageId: null, subject: "Re: AW: Jahresabrechnung 2025", date: day(6), participants: ["anna@example.org"] });
    expect(names(buildThreads([a, b, c]))).toEqual([["a", "b", "c"]]);
  });

  it("Rückfall Betreff — Gegenbeispiele: kein Präfix, fremde Teilnehmer, zu lange her, Antwort vor der Mail", () => {
    // Monatsrechnungen mit gleichem Betreff ohne „Re:“ bleiben getrennt.
    const r1 = mail("r1", { messageId: null, subject: "Rechnung", date: day(1) });
    const r2 = mail("r2", { messageId: null, subject: "Rechnung", date: day(2) });
    expect(buildThreads([r1, r2])).toHaveLength(2);
    // „Re:“ von ganz anderen Leuten.
    const f = mail("f", { messageId: null, subject: "Re: Jahresabrechnung 2025", participants: ["fremd@example.net"], date: day(2) });
    expect(buildThreads([mail("a", { messageId: null }), f])).toHaveLength(2);
    // Mehr als 30 Tage später.
    const late = mail("l", { messageId: null, subject: "AW: Jahresabrechnung 2025", date: new Date(day(1).getTime() + 31 * 86_400_000) });
    expect(buildThreads([mail("a", { messageId: null }), late])).toHaveLength(2);
    // Eine „Antwort“, die Tage VOR der Mail liegt, gehört nicht dazu.
    const before = mail("v", { messageId: null, subject: "AW: Jahresabrechnung 2025", date: day(1) });
    expect(buildThreads([mail("a", { messageId: null, date: day(5) }), before])).toHaveLength(2);
    // Hat die Mail Verweise, gilt der Betreff nicht (sie gehört woanders hin).
    const linked = mail("k", { subject: "AW: Jahresabrechnung 2025", inReplyTo: "anderswo@example.org", date: day(2) });
    expect(buildThreads([mail("a"), linked])).toHaveLength(2);
    // Zu kurzer Betreff.
    expect(buildThreads([mail("a", { messageId: null, subject: "Hi" }), mail("b", { messageId: null, subject: "Re: Hi", date: day(2) })])).toHaveLength(2);
  });
});

describe("Liste: Einträge je Verlauf (mehrere Ordner, ein Postfach)", () => {
  const item = (uid: number, folder: string, over: Partial<MailListItem>): MailListItem => ({
    ref: mailRef("acc1", folder, "7", uid),
    subject: "Jahresabrechnung 2025",
    from: [{ name: "Verwaltung", address: "verwaltung@example.org" }],
    date: day(uid),
    size: 1000,
    hasAttachments: false,
    messageKey: `k${uid}`,
    folders: [folder],
    messageId: `m${uid}@example.org`,
    inReplyTo: null,
    references: [],
    participants: ["verwaltung@example.org", "anna@example.org"],
    threadHint: null,
    ...over,
  });

  it("fasst Mails aus verschiedenen Ordnern zu einem Eintrag zusammen, flach auf Wunsch", () => {
    const items = [
      item(1, "Brain", { hasAttachments: true }),
      item(2, "Brain/Rechnungen", { subject: "AW: Jahresabrechnung 2025", from: [{ name: "Anna", address: "anna@example.org" }], inReplyTo: "m1@example.org" }),
      item(3, "Brain", { subject: "AW: AW: Jahresabrechnung 2025", references: ["m1@example.org", "m2@example.org"] }),
      item(4, "Brain", { subject: "Einladung", messageId: "e@example.org", participants: ["schule@example.org"] }),
    ];
    const entries = inboxEntries("acc1", items, true);
    expect(entries.map((e) => [e.subject, e.count])).toEqual([
      ["Einladung", 1],
      ["Jahresabrechnung 2025", 3],
    ]);
    const t = entries[1];
    expect(t.keys).toEqual(["k3", "k2", "k1"]);
    expect(t.folders.sort()).toEqual(["Brain", "Brain/Rechnungen"]);
    expect(t.hasAttachments).toBe(true);
    expect(t.size).toBe(3000);
    expect(t.date).toEqual(day(3));
    expect(t.senders).toEqual(["Verwaltung", "Anna"]);
    expect(parseThreadRef(t.ref)?.mails).toHaveLength(3);
    // Einzelne Mail: Kennung wie bisher.
    expect(entries[0].ref).toBe(items[3].ref);
    expect(inboxEntries("acc1", items, false)).toHaveLength(4);
  });
});

describe("Kennung eines Verlaufs", () => {
  it("eine Mail = bisherige Kennung; mehrere Ordner; Rundweg", () => {
    expect(threadRef("acc1", [{ folder: "Brain", uidValidity: "7", uid: 5 }]).ref).toBe(mailRef("acc1", "Brain", "7", 5));
    const locs = [
      { folder: "Brain", uidValidity: "7", uid: 5 },
      { folder: "Brain/Rechnungen", uidValidity: "9", uid: 2 },
      { folder: "Brain", uidValidity: "7", uid: 3 },
    ];
    const { ref, included } = threadRef("acc1", locs);
    expect(included).toBe(3);
    expect(parseThreadRef(ref)).toEqual({ accountId: "acc1", mails: [locs[0], locs[2], locs[1]] });
  });

  it("begrenzt Zahl und Länge; lange Ordnernamen; Unbrauchbares wird abgelehnt", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ folder: "Brain", uidValidity: "1", uid: i + 1 }));
    const r = threadRef("acc1", many);
    expect(r.included).toBe(MAIL_THREAD_MAX);
    const long = Array.from({ length: 20 }, (_, i) => ({ folder: `Brain/${"Sehr langer Labelname ".repeat(10)}${i}`, uidValidity: "1712345678", uid: 4000000000 + i }));
    const l = threadRef("cmx81927x000eqd07h0gsvqf9", long);
    expect(l.ref.length).toBeLessThanOrEqual(MAIL_THREAD_REF_MAX);
    expect(l.included).toBeLessThan(20);
    expect(parseThreadRef(l.ref)?.mails).toHaveLength(l.included);
    expect(parseThreadRef("acc1")).toBeNull();
    expect(parseThreadRef("acc1.QnJhaW4.7-0")).toBeNull();
    expect(parseThreadRef("acc1.QnJhaW4.7-5.QnJhaW4")).toBeNull();
    expect(parseThreadRef("ac c.QnJhaW4.7-5")).toBeNull();
    expect(parseThreadRef(`acc1.QnJhaW4.7-${Array.from({ length: 60 }, (_, i) => i + 1).join("_")}`)).toBeNull();
  });

  it("Eingabeprüfung der Übernahme: lange Verlaufs-Kennung ja, überlange/kaputte nein", () => {
    const locs = Array.from({ length: 30 }, (_, i) => ({ folder: i % 2 ? "Brain/Immobilien/Gartenstraße 2+4 – Versicherung" : "[Gmail]/Alle Nachrichten", uidValidity: "1712345678", uid: 48213 + i }));
    const { ref } = threadRef("cmx81927x000eqd07h0gsvqf9", locs);
    expect(ref.length).toBeGreaterThan(300);
    expect(mailImportInput.safeParse({ ref, target: "p:abc", attachments: ["0123456789abcdef0123456789abcdef", 1] }).success).toBe(true);
    const tooLong = mailImportInput.safeParse({ ref: `${ref}${"_1".repeat(3000)}`, target: "p:abc" });
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) expect(tooLong.error.issues[0]?.message).toContain("Kennung der E-Mail");
    expect(mailImportInput.safeParse({ ref: "kaputt", target: "p:abc" }).success).toBe(false);
    expect(mailImportInput.safeParse({ ref, attachments: ["../../etc"] }).success).toBe(false);
    expect(mailImportInput.safeParse({ ref, mode: "append", noteId: "n1" }).success).toBe(true);
  });
});

describe("Zitierter Vortext", () => {
  it("erkennt „Am … schrieb …:“ (auch zweizeilig) und „On … wrote:“", () => {
    const de = "Danke, passt.\n\nAm 01.12.2026 um 10:00 schrieb Verwaltung <verwaltung@example.org>:\n> Anbei die Abrechnung.\n> Grüße";
    expect(splitQuotedText(de)).toEqual({ body: "Danke, passt.", quoted: "Am 01.12.2026 um 10:00 schrieb Verwaltung <verwaltung@example.org>:\n> Anbei die Abrechnung.\n> Grüße" });
    const wrapped = "Ok!\n\nAm Mo., 1. Dez. 2026 um 10:00 Uhr\nschrieb Anna <anna@example.org>:\n> Frage";
    expect(splitQuotedText(wrapped).body).toBe("Ok!");
    const en = "Thanks\n\nOn Mon, Dec 1, 2026 at 10:00 AM Anna <anna@example.org> wrote:\n> Hi";
    expect(splitQuotedText(en).body).toBe("Thanks");
  });

  it("erkennt Outlook-Trenner und -Köpfe", () => {
    const sep = "Siehe unten.\n\n-----Ursprüngliche Nachricht-----\nVon: Anna\nGesendet: Montag\nBetreff: X\n\nText";
    expect(splitQuotedText(sep).body).toBe("Siehe unten.");
    const head = "Gerne.\n\n________________________________\nVon: Verwaltung <verwaltung@example.org>\nGesendet: Montag, 1. Dezember 2026 10:00\nAn: Anna\nBetreff: Jahresabrechnung\n\nAnbei.";
    const r = splitQuotedText(head);
    expect(r.body).toBe("Gerne.");
    expect(r.quoted?.startsWith("____")).toBe(true);
    const bold = "Ja.\n\n**From:** Anna\n**Sent:** Monday\n**To:** Bernd\n\nHallo";
    expect(splitQuotedText(bold).body).toBe("Ja.");
  });

  it("`>`-Zitat am Ende; eingestreute Antworten und reine Weiterleitungen bleiben ganz", () => {
    expect(splitQuotedText("Oben meine Antwort.\n\n> alter Text\n> noch mehr").body).toBe("Oben meine Antwort.");
    const inline = "> Frage 1\nAntwort 1\n> Frage 2\nAntwort 2";
    expect(splitQuotedText(inline)).toEqual({ body: inline, quoted: null });
    const forward = "---------- Forwarded message ---------\nVon: Anna\nText der Weiterleitung";
    expect(splitQuotedText(forward)).toEqual({ body: forward, quoted: null });
    const plain = "Von: hier aus fahren wir los.\nAn: der Ecke links.";
    expect(splitQuotedText(plain).quoted).toBeNull();
    expect(splitQuotedText("Nur Text.")).toEqual({ body: "Nur Text.", quoted: null });
  });

  it("Zitat gilt nur als Wiederholung, wenn es eine frühere Mail des Verlaufs enthält", () => {
    const earlier = "Anbei die Jahresabrechnung 2025.\nBitte bis Monatsende prüfen.";
    expect(quotesEarlierMail("Am … schrieb V:\n> Anbei die Jahresabrechnung 2025.\n> Bitte bis Monatsende prüfen.", [earlier])).toBe(true);
    expect(quotesEarlierMail("-----Ursprüngliche Nachricht-----\nGanz anderer Inhalt einer fremden Mail", [earlier])).toBe(false);
    expect(quotesEarlierMail("> x", [""])).toBe(false);
  });
});

describe("Anhänge des Verlaufs", () => {
  const pdf = Buffer.from("%PDF-1.4 Abrechnung");
  const fixed = Buffer.from("%PDF-1.4 Abrechnung korrigiert");
  const logo = Buffer.alloc(2000, 1);
  const att = (name: string, content: Buffer, index: number, over: Partial<{ inline: boolean; contentType: string }> = {}) => ({
    name,
    content,
    index,
    contentType: over.contentType ?? "application/pdf",
    size: content.length,
    inline: over.inline ?? false,
    hash: attachmentHash(content),
  });

  it("gleicher Inhalt nur einmal (erste Fundstelle), gleicher Name mit anderem Inhalt zweimal; Signaturbilder gekennzeichnet", () => {
    const { list, more } = collectThreadAttachments(
      [
        { mail: "m1", attachments: [att("abrechnung.pdf", pdf, 0), att("image001.png", logo, 1, { inline: true, contentType: "image/png" })] },
        { mail: "m2", attachments: [att("abrechnung.pdf", pdf, 0), att("image001.png", logo, 1, { inline: true, contentType: "image/png" })] },
        { mail: "m3", attachments: [att("Abrechnung (Kopie).pdf", pdf, 0), att("abrechnung.pdf", fixed, 1)] },
      ],
      60,
    );
    expect(more).toBe(0);
    expect(list.map((a) => [a.name, a.mail, a.occurrences, a.signature])).toEqual([
      ["abrechnung.pdf", "m1", 3, false],
      ["image001.png", "m1", 2, true],
      ["abrechnung.pdf", "m3", 1, false],
    ]);
  });

  it("Obergrenze: weitere werden gezählt", () => {
    const mails = [{ mail: "m", attachments: Array.from({ length: 5 }, (_, i) => att(`a${i}.pdf`, Buffer.from(`x${i}`), i)) }];
    const r = collectThreadAttachments(mails, 3);
    expect(r.list).toHaveLength(3);
    expect(r.more).toBe(2);
  });
});

describe("Notiz aus einem Verlauf", () => {
  const anna = { name: "Anna Beispiel", address: "anna@example.org" };
  const verwaltung = { name: "Verwaltung", address: "verwaltung@example.org" };
  const base = { to: [anna], cc: [], textTruncated: false, quoteOmitted: false };

  it("Kopf mit Betreff, Teilnehmern, Zeitraum; je Mail eine Zwischenüberschrift; Datum als Code; Anhänge einmal", () => {
    const md = buildThreadNoteMarkdown({
      subject: "Jahresabrechnung 2025",
      participants: [verwaltung, anna],
      mails: [
        { ...base, from: [verwaltung], date: new Date("2026-11-20T09:00:00Z"), subject: "Jahresabrechnung 2025", text: "Anbei die Abrechnung." },
        { ...base, from: [anna], to: [verwaltung], date: new Date("2026-11-21T09:00:00Z"), subject: "AW: Jahresabrechnung 2025", text: "Danke!", quoteOmitted: true },
        { ...base, from: [verwaltung], date: new Date("2026-11-22T09:00:00Z"), subject: "Korrektur", text: "![x](https://tracker.example.org/p.gif) Korrigiert." },
      ],
      attachments: [{ name: "abrechnung.pdf", fileId: "f1", size: 2048 }],
      skipped: [{ name: "Mail vom 23.11.2026", reason: "nicht übernommen (nicht mehr im Ordner)" }],
    });
    expect(md).toContain("**Betreff:** Jahresabrechnung 2025");
    expect(md).toContain("**Teilnehmer:** Verwaltung \\(verwaltung@example.org\\), Anna Beispiel \\(anna@example.org\\)");
    expect(md).toContain("**Zeitraum:** `20.11.2026, 10:00` – `22.11.2026, 10:00`");
    expect(md).toContain("**Mails:** 3");
    expect(md).toContain("## `20.11.2026, 10:00` — Verwaltung \\(verwaltung@example.org\\)");
    expect(md).toContain(QUOTE_OMITTED_NOTE);
    // Betreff nur, wenn er vom Verlauf abweicht.
    expect(md).not.toContain("**Betreff:** AW");
    expect(md).toContain("**Betreff:** Korrektur");
    expect(md).toContain("!\\[x]");
    expect(md.match(/\/verweis\/datei\/f1/g)).toHaveLength(1);
    expect(md).toContain("nicht mehr im Ordner");
    expect(md.indexOf("Anbei die Abrechnung.")).toBeLessThan(md.indexOf("Danke!"));
  });

  it("Anhängen: neue Mails mit Hinweis und weiteren Anhängen", () => {
    const md = buildThreadAppendMarkdown({
      subject: "Jahresabrechnung 2025",
      participants: [],
      mails: [{ ...base, from: [verwaltung], date: new Date("2026-11-25T09:00:00Z"), subject: "AW: Jahresabrechnung 2025", text: "Noch ein Nachtrag." }],
      attachments: [{ name: "nachtrag.pdf", fileId: "f2", size: 10 }],
      addedAt: new Date("2026-11-26T12:00:00Z"),
    });
    expect(md.startsWith("---")).toBe(true);
    expect(md).toContain("**Verlauf fortgesetzt:** 1 neue Mail, hinzugefügt `26.11.2026, 13:00`");
    expect(md).toContain("Noch ein Nachtrag.");
    expect(md).toContain("**Weitere Anhänge:**");
  });
});
