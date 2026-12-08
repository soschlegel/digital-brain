// Schein-IMAP-Server für Tests des Posteingangs (lib/mail) — kein echter
// Mailanbieter wird je angesprochen.
//
//   const fake = await startImapFake({ users: { "anna@example.org": { password: "…", mailboxes: { Brain: [rohMail, …] } } } });
//   fake.port, fake.ca (PEM des selbst ausgestellten Zertifikats), fake.log, fake.close()
//
// - TLS von Anfang an (wie Port 993) mit einem beim Start erzeugten,
//   selbst ausgestellten Zertifikat für 127.0.0.1 und imap.example.test
//   (eigene kleine DER-Kodierung — keine Zusatzpakete). Die App vertraut ihm
//   nur über MAIL_IMAP_TEST_CA und nur mit einer *_e2e/*_test-Datenbank.
// - Versteht genau, was imapflow für den Posteingang schickt: CAPABILITY,
//   ID, LOGIN, LIST/LSUB, STATUS, EXAMINE/SELECT, (UID) FETCH mit UID,
//   RFC822.SIZE, INTERNALDATE, FLAGS, BODY.PEEK[HEADER.FIELDS (…)], BODY.PEEK[]<0.n>,
//   NOOP, CLOSE, LOGOUT.
// - Alles, was ein Postfach ändern würde (STORE, COPY, MOVE, EXPUNGE, APPEND,
//   DELETE, CREATE, RENAME, SELECT, FETCH ohne PEEK …), wird abgelehnt und in
//   `fake.writes` vermerkt — die Tests prüfen, dass die App nie so etwas sendet.
//
// Auch von scripts/e2e.mjs genutzt (feste Testdaten E2E_MAIL_*).
import { createPrivateKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import tls from "node:tls";

// ---------------------------------------------------------------------------
// Selbst ausgestelltes Zertifikat (X.509 v3, ECDSA P-256) ohne Zusatzpaket
// ---------------------------------------------------------------------------

function derLen(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag, ...content) => {
  const body = Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
};
const seq = (...c) => tlv(0x30, ...c);
const set = (...c) => tlv(0x31, ...c);
const int = (buf) => tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
const bool = (v) => tlv(0x01, Buffer.from([v ? 0xff : 0]));
const octets = (buf) => tlv(0x04, buf);
const bits = (buf) => tlv(0x03, Buffer.from([0]), buf);
const utf8 = (s) => tlv(0x0c, Buffer.from(s, "utf8"));
function oid(s) {
  const parts = s.split(".").map(Number);
  const out = [40 * parts[0] + parts[1]];
  for (const p of parts.slice(2)) {
    const stack = [p & 0x7f];
    let v = p >> 7;
    while (v > 0) {
      stack.unshift((v & 0x7f) | 0x80);
      v >>= 7;
    }
    out.push(...stack);
  }
  return tlv(0x06, Buffer.from(out));
}
function utcTime(d) {
  const p = (n) => String(n).padStart(2, "0");
  return tlv(0x17, Buffer.from(`${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`));
}

/** Zertifikat + Schlüssel als PEM für die angegebenen Namen und IPv4-Adressen. */
export function makeSelfSignedCert({ dnsNames = ["imap.example.test"], ips = ["127.0.0.1"], commonName = "imap.example.test" } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const sigAlg = seq(oid("1.2.840.10045.4.3.2")); // ecdsa-with-SHA256
  const name = seq(set(seq(oid("2.5.4.3"), utf8(commonName))));
  const now = Date.now();
  const san = seq(
    ...dnsNames.map((n) => tlv(0x82, Buffer.from(n, "ascii"))),
    ...ips.map((ip) => tlv(0x87, Buffer.from(ip.split(".").map(Number)))),
  );
  const extensions = tlv(
    0xa3,
    seq(
      seq(oid("2.5.29.19"), bool(true), octets(seq(bool(true)))), // basicConstraints: CA (selbst ausgestellt, direkt vertraut)
      seq(oid("2.5.29.17"), octets(san)), // subjectAltName
    ),
  );
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))), // v3
    int(randomBytes(12)),
    sigAlg,
    name,
    seq(utcTime(new Date(now - 60 * 60_000)), utcTime(new Date(now + 2 * 24 * 60 * 60_000))),
    name,
    publicKey.export({ type: "spki", format: "der" }),
    extensions,
  );
  const signature = sign("sha256", tbs, privateKey);
  const der = seq(tbs, sigAlg, bits(signature));
  const b64 = der.toString("base64").replace(/.{64}/g, "$&\n");
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`.replace(/\n\n/g, "\n"),
    key: createPrivateKey(privateKey.export({ type: "pkcs8", format: "pem" })).export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

// ---------------------------------------------------------------------------
// Testmails
// ---------------------------------------------------------------------------

function b64lines(buf) {
  return buf.toString("base64").replace(/.{76}/g, "$&\r\n");
}

/**
 * Baut eine Mail (CRLF). `html` ohne `text` ergibt eine reine HTML-Mail;
 * Anhänge base64-kodiert in multipart/mixed.
 *
 * @param {{ from?: string, to?: string, subject?: string, date?: Date, text?: string, html?: string,
 *   attachments?: Array<{ filename: string, contentType?: string, content: string | Buffer }>,
 *   messageId?: string | null, extraHeaders?: string[] }} [opts]
 * @returns {string}
 */
export function buildMail({ from = "Anna Beispiel <anna@example.org>", to = "postfach@example.test", subject = "Test", date = new Date(), text, html, attachments = [], messageId = `<${randomBytes(8).toString("hex")}@example.org>`, extraHeaders = [] } = {}) {
  const head = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Date: ${date.toUTCString().replace("GMT", "+0000")}`,
    ...(messageId ? [`Message-ID: ${messageId}`] : []),
    "MIME-Version: 1.0",
    ...extraHeaders,
  ];
  const bodyPart = html && !text
    ? ["Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "", b64lines(Buffer.from(html, "utf8"))]
    : ["Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", b64lines(Buffer.from(text ?? "", "utf8"))];
  if (attachments.length === 0) return [...head, ...bodyPart, ""].join("\r\n");
  const boundary = `grenze-${randomBytes(6).toString("hex")}`;
  const parts = [`--${boundary}`, ...bodyPart];
  for (const a of attachments) {
    parts.push(
      `--${boundary}`,
      `Content-Type: ${a.contentType ?? "application/octet-stream"}; name="${a.filename}"`,
      `Content-Disposition: attachment; filename="${a.filename}"`,
      "Content-Transfer-Encoding: base64",
      "",
      b64lines(Buffer.isBuffer(a.content) ? a.content : Buffer.from(String(a.content), "utf8")),
    );
  }
  parts.push(`--${boundary}--`, "");
  return [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", ...parts].join("\r\n");
}

/** Feste Daten für den E2E-Lauf (e2e/posteingang.spec.ts). */
export const E2E_MAIL_USER = "postfach@example.test";
export const E2E_MAIL_PASSWORD = "app-passwort-e2e";
export const E2E_MAIL_SUBJECT_HTML = "Rechnung Gartenbau Dezember";
export const E2E_MAIL_SUBJECT_TEXT = "Einladung Elternabend";
export function e2eMailboxes() {
  // Dieselbe Mail (gleiche Message-ID) in zwei Labels — die Liste zeigt sie einmal.
  const invoice = buildMail({
    subject: E2E_MAIL_SUBJECT_HTML,
    from: "Gartenbau Beispiel <rechnung@example.org>",
    html: '<html><head><style>p{color:red}</style><script>alert(1)</script></head><body><p>Hallo,</p><p>anbei die <b>Rechnung</b> für Dezember.</p><img src="https://tracker.example.org/pixel.gif" alt="Logo"><p><a href="https://example.org/konto">Zum Kundenkonto</a> <a href="javascript:alert(2)">Klick</a></p></body></html>',
    attachments: [{ filename: "rechnung-dezember.pdf", contentType: "application/pdf", content: Buffer.from("%PDF-1.4\n% Schein-PDF für den Test\n%%EOF\n") }],
    date: new Date("2026-12-02T10:30:00Z"),
  });
  return {
    INBOX: [buildMail({ subject: "Nur im Posteingang", text: "Diese Mail liegt nicht im Ordner Brain." })],
    Brain: [
      buildMail({ subject: E2E_MAIL_SUBJECT_TEXT, from: "Schule Beispiel <schule@example.org>", text: "Liebe Eltern,\r\n\r\nder Elternabend ist im Raum 12.\r\nMehr unter https://example.org/elternabend\r\n", date: new Date("2026-12-01T09:00:00Z") }),
      invoice,
    ],
    "Brain/Rechnungen": [invoice],
    "[Gmail]": [],
    "[Gmail]/Alle Nachrichten": [],
  };
}

/** Zweites Postfach für den E2E-Lauf (mehrere Postfächer je Person). */
export const E2E_MAIL_USER2 = "arbeit@example.test";
export const E2E_MAIL_PASSWORD2 = "app-passwort-arbeit";
export const E2E_MAIL_SUBJECT_WORK = "Angebot Fenstertausch";
export const E2E_MAIL_SUBJECT_THREAD = "Jahresabrechnung 2025";
export const THREAD_ATTACHMENT_NAME = "jahresabrechnung-2025.pdf";
export const THREAD_CORRECTION_NAME = "heizkosten-korrektur.pdf";

/**
 * Ein Verlauf aus drei Mails (Antworten mit In-Reply-To/References und
 * zitiertem Vortext), in dem dieselbe PDF in jeder Mail erneut mitkommt und
 * die letzte Mail eine zweite Datei bringt — für Verlaufsbildung und
 * Dubletten der Anhänge. `prefix` macht die Message-IDs je Test eindeutig;
 * `me` ist die Adresse des Postfachs.
 */
export function buildThreadMails({ prefix = "ja", me = "postfach@example.test", subject = E2E_MAIL_SUBJECT_THREAD } = {}) {
  const pdf = Buffer.from("%PDF-1.4\n% Schein-PDF Jahresabrechnung\n%%EOF\n");
  const correction = Buffer.from("%PDF-1.4\n% Schein-PDF Korrektur Heizkosten\n%%EOF\n");
  const verwaltung = "Hausverwaltung Beispiel <verwaltung@example.org>";
  const id = (n) => `<${prefix}-${n}@example.org>`;
  const first = buildMail({
    subject,
    from: verwaltung,
    to: me,
    messageId: id(1),
    text: "Guten Tag,\r\n\r\nanbei die Jahresabrechnung 2025.\r\nBitte bis Monatsende prüfen.\r\n",
    attachments: [{ filename: THREAD_ATTACHMENT_NAME, contentType: "application/pdf", content: pdf }],
    date: new Date("2026-11-20T09:00:00Z"),
  });
  const reply = buildMail({
    subject: `AW: ${subject}`,
    from: `Anna Beispiel <${me}>`,
    to: verwaltung,
    messageId: id(2),
    extraHeaders: [`In-Reply-To: ${id(1)}`, `References: ${id(1)}`],
    text: "Danke, eine Frage zu den Heizkosten.\r\n\r\nAm 20.11.2026 um 10:00 schrieb Hausverwaltung Beispiel <verwaltung@example.org>:\r\n> Guten Tag,\r\n>\r\n> anbei die Jahresabrechnung 2025.\r\n> Bitte bis Monatsende prüfen.\r\n",
    attachments: [{ filename: THREAD_ATTACHMENT_NAME, contentType: "application/pdf", content: pdf }],
    date: new Date("2026-11-21T09:00:00Z"),
  });
  const answer = buildMail({
    subject: `AW: AW: ${subject}`,
    from: verwaltung,
    to: me,
    messageId: id(3),
    extraHeaders: [`In-Reply-To: ${id(2)}`, `References: ${id(1)} ${id(2)}`],
    text: "Die Heizkosten sind korrigiert, siehe Anhang.\r\n\r\nAm 21.11.2026 um 10:00 schrieb Anna Beispiel:\r\n> Danke, eine Frage zu den Heizkosten.\r\n",
    attachments: [
      { filename: THREAD_ATTACHMENT_NAME, contentType: "application/pdf", content: pdf },
      { filename: THREAD_CORRECTION_NAME, contentType: "application/pdf", content: correction },
    ],
    date: new Date("2026-11-22T09:00:00Z"),
  });
  return { first, reply, answer, later: (n = 4) => buildMail({ subject: `AW: ${subject}`, from: verwaltung, to: me, messageId: id(n), extraHeaders: [`In-Reply-To: ${id(3)}`, `References: ${id(1)} ${id(2)} ${id(3)}`], text: "Nachtrag: Die Frist verlängert sich.\r\n", date: new Date("2026-11-25T09:00:00Z") }) };
}

export function e2eMailboxes2() {
  const thread = buildThreadMails({ prefix: "e2e-ja", me: E2E_MAIL_USER2 });
  return {
    INBOX: [],
    Brain: [
      buildMail({ subject: E2E_MAIL_SUBJECT_WORK, from: "Fensterbau Beispiel <angebot@example.org>", text: "Anbei unser Angebot.", date: new Date("2026-12-03T08:00:00Z") }),
      thread.first,
      thread.reply,
      thread.answer,
    ],
  };
}

/** Ordner ohne Inhalt (wie `[Gmail]`), im LIST als \Noselect. */
export const E2E_NOSELECT = ["[Gmail]"];

// ---------------------------------------------------------------------------
// IMAP
// ---------------------------------------------------------------------------

function parseSeqSet(set, max) {
  const out = new Set();
  for (const part of set.split(",")) {
    const [a, b] = part.split(":");
    const from = a === "*" ? max : Number(a);
    const to = b === undefined ? from : b === "*" ? max : Number(b);
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) out.add(i);
  }
  return out;
}

/** Zerlegt eine Befehlszeile in Wörter, "Zeichenketten", Literale und (Listen). */
function tokenize(s) {
  const tokens = [];
  let i = 0;
  const readList = () => {
    const list = [];
    i++; // (
    while (i < s.length && s[i] !== ")") {
      if (s[i] === " ") i++;
      else list.push(readOne());
    }
    i++; // )
    return list;
  };
  const readOne = () => {
    if (s[i] === "(") return readList();
    if (s[i] === '"') {
      let out = "";
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === "\\") i++;
        out += s[i++];
      }
      i++;
      return out;
    }
    if (s[i] === "\u0000") {
      // Platzhalter für ein Literal: \0<index>\0
      const end = s.indexOf("\u0000", i + 1);
      const idx = Number(s.slice(i + 1, end));
      i = end + 1;
      return { literal: idx };
    }
    let start = i;
    let depth = 0;
    while (i < s.length && (depth > 0 || (s[i] !== " " && s[i] !== ")"))) {
      if (s[i] === "[") depth++;
      if (s[i] === "]") depth--;
      if (depth > 0 && s[i] === "(") {
        // Abschnittsangaben wie BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)] gehören zum Wort.
      }
      i++;
    }
    return s.slice(start, i);
  };
  while (i < s.length) {
    if (s[i] === " ") i++;
    else tokens.push(readOne());
  }
  return tokens;
}

function headerFields(raw, names) {
  const end = raw.indexOf("\r\n\r\n");
  const head = end >= 0 ? raw.slice(0, end) : raw;
  const lines = head.split("\r\n");
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  const out = [];
  let keep = false;
  for (const line of lines) {
    if (/^[ \t]/.test(line)) {
      if (keep) out.push(line);
      continue;
    }
    keep = wanted.has(line.slice(0, line.indexOf(":")).trim().toLowerCase());
    if (keep) out.push(line);
  }
  return `${out.join("\r\n")}\r\n\r\n`;
}

function imapDate(d) {
  const m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}-${m}-${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`;
}

const WRITE_COMMANDS = new Set(["STORE", "COPY", "MOVE", "EXPUNGE", "APPEND", "DELETE", "CREATE", "RENAME", "SUBSCRIBE", "UNSUBSCRIBE", "SELECT"]);

/**
 * Startet den Server auf 127.0.0.1 (freier Port). `users`: Benutzername →
 * { password, mailboxes: { Name: [rohMail (string), …] } }.
 */
/**
 * @param {{ users?: Record<string, { password: string, mailboxes?: Record<string, string[]> }>, uidValidity?: number, noselect?: string[] }} [opts]
 */
export async function startImapFake({ users = {}, uidValidity = 4711, noselect = [] } = {}) {
  const noSelect = new Set(noselect);
  const { cert, key } = makeSelfSignedCert();
  /** @type {Map<string, { password: string, boxes: Map<string, Array<{ uid: number, raw: string, date: Date, seen: boolean }>> }>} */
  const accounts = new Map();
  const log = [];
  const writes = [];
  let nextUid = 1;
  const addUser = (name, { password, mailboxes = {} }) => {
    const boxes = new Map();
    for (const [box, mails] of Object.entries(mailboxes)) boxes.set(box, mails.map((raw) => ({ uid: nextUid++, raw, date: new Date(), seen: false })));
    if (!boxes.has("INBOX")) boxes.set("INBOX", []);
    accounts.set(name, { password, boxes });
  };
  for (const [name, u] of Object.entries(users)) addUser(name, u);

  const server = tls.createServer({ cert, key, minVersion: "TLSv1.2" }, (socket) => {
    let user = null;
    let box = null;
    let buffer = Buffer.alloc(0);
    const literals = [];
    let pendingLine = "";
    let need = 0;
    const send = (s) => {
      if (!socket.destroyed) socket.write(s);
    };
    send("* OK [CAPABILITY IMAP4rev1 ID] Schein-IMAP bereit\r\n");
    socket.on("error", () => undefined);

    const handle = (line) => {
      const tokens = tokenize(line);
      const tag = String(tokens[0] ?? "*");
      let cmd = String(tokens[1] ?? "").toUpperCase();
      let args = tokens.slice(2);
      let uidMode = false;
      if (cmd === "UID") {
        uidMode = true;
        cmd = String(args[0] ?? "").toUpperCase();
        args = args.slice(1);
      }
      const val = (t) => (t && typeof t === "object" && "literal" in t ? literals[t.literal] : t);
      log.push({ cmd: uidMode ? `UID ${cmd}` : cmd, user });
      if (WRITE_COMMANDS.has(cmd)) writes.push(uidMode ? `UID ${cmd}` : cmd);
      switch (cmd) {
        case "CAPABILITY":
          send(`* CAPABILITY IMAP4rev1 ID\r\n${tag} OK CAPABILITY erledigt\r\n`);
          return;
        case "ID":
          send(`* ID NIL\r\n${tag} OK ID erledigt\r\n`);
          return;
        case "NOOP":
        case "CLOSE":
        case "UNSELECT":
          send(`${tag} OK ${cmd} erledigt\r\n`);
          return;
        case "LOGOUT":
          send(`* BYE Tschüss\r\n${tag} OK LOGOUT erledigt\r\n`);
          socket.end();
          return;
        case "LOGIN": {
          const name = String(val(args[0]) ?? "");
          const pass = String(val(args[1]) ?? "");
          const acc = accounts.get(name);
          if (!acc || acc.password !== pass) {
            send(`${tag} NO [AUTHENTICATIONFAILED] Anmeldung abgelehnt\r\n`);
            return;
          }
          user = name;
          send(`${tag} OK [CAPABILITY IMAP4rev1 ID] LOGIN erledigt\r\n`);
          return;
        }
      }
      if (!user) {
        send(`${tag} BAD Erst anmelden\r\n`);
        return;
      }
      const acc = accounts.get(user);
      switch (cmd) {
        case "LIST":
        case "LSUB": {
          // LIST "" "" fragt nur das Trennzeichen ab (RFC 3501, 6.3.8).
          if (cmd === "LIST" && String(val(args[1]) ?? "") === "") send('* LIST (\\Noselect) "/" ""\r\n');
          else
            for (const name of acc.boxes.keys()) {
              const flags = [[...acc.boxes.keys()].some((n) => n.startsWith(`${name}/`)) ? "\\HasChildren" : "\\HasNoChildren"];
              if (noSelect.has(name)) flags.push("\\Noselect");
              send(`* ${cmd} (${flags.join(" ")}) "/" "${name}"\r\n`);
            }
          send(`${tag} OK ${cmd} erledigt\r\n`);
          return;
        }
        case "STATUS": {
          const name = String(val(args[0]));
          const mails = acc.boxes.get(name);
          if (!mails) return send(`${tag} NO [NONEXISTENT] Unbekannter Ordner\r\n`);
          send(`* STATUS "${name}" (MESSAGES ${mails.length} UIDNEXT ${nextUid} UIDVALIDITY ${uidValidity} UNSEEN ${mails.filter((m) => !m.seen).length})\r\n${tag} OK STATUS erledigt\r\n`);
          return;
        }
        case "EXAMINE":
        case "SELECT": {
          const name = String(val(args[0]));
          const mails = acc.boxes.get(name);
          if (!mails || noSelect.has(name)) return send(`${tag} NO [NONEXISTENT] Unbekannter Ordner\r\n`);
          box = name;
          send(
            `* ${mails.length} EXISTS\r\n* 0 RECENT\r\n* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)\r\n* OK [PERMANENTFLAGS ()] keine\r\n* OK [UIDVALIDITY ${uidValidity}] UIDs gültig\r\n* OK [UIDNEXT ${nextUid}] nächste UID\r\n${tag} OK [${cmd === "EXAMINE" ? "READ-ONLY" : "READ-WRITE"}] ${cmd} erledigt\r\n`,
          );
          return;
        }
        case "FETCH": {
          const mails = box ? acc.boxes.get(box) : null;
          if (!mails) return send(`${tag} BAD Kein Ordner geöffnet\r\n`);
          const items = Array.isArray(args[1]) ? args[1].map(String) : [String(args[1])];
          const wanted = uidMode ? parseSeqSet(String(args[0]), nextUid) : parseSeqSet(String(args[0]), mails.length);
          mails.forEach((m, i) => {
            const seqNo = i + 1;
            if (!wanted.has(uidMode ? m.uid : seqNo)) return;
            const parts = [`UID ${m.uid}`];
            const literalsOut = [];
            for (const it of items) {
              const up = it.toUpperCase();
              if (up === "UID") continue;
              if (up === "RFC822.SIZE") parts.push(`RFC822.SIZE ${Buffer.byteLength(m.raw)}`);
              else if (up === "INTERNALDATE") parts.push(`INTERNALDATE "${imapDate(m.date)}"`);
              else if (up === "FLAGS") parts.push(`FLAGS (${m.seen ? "\\Seen" : ""})`);
              else if (up.startsWith("BODY[") || up.startsWith("RFC822") || up.startsWith("BINARY[")) {
                // Ohne PEEK würde ein echter Server \Seen setzen — die App darf das nie verlangen.
                writes.push(`FETCH ${up}`);
                m.seen = true;
                parts.push(`${it.replace(/\.PEEK/i, "")} NIL`);
              } else if (up.startsWith("BODY.PEEK[")) {
                const section = /\[([^\]]*)\]/.exec(it)?.[1] ?? "";
                const partial = /<(\d+)\.(\d+)>$/.exec(it);
                let data;
                if (/^HEADER\.FIELDS/i.test(section)) {
                  const names = /\(([^)]*)\)/.exec(section)?.[1].split(/\s+/).filter(Boolean) ?? [];
                  data = Buffer.from(headerFields(m.raw, names));
                } else if (/^HEADER$/i.test(section)) {
                  const end = m.raw.indexOf("\r\n\r\n");
                  data = Buffer.from(end >= 0 ? m.raw.slice(0, end + 4) : m.raw);
                } else data = Buffer.from(m.raw);
                let key = `BODY[${section}]`;
                if (partial) {
                  data = data.subarray(Number(partial[1]), Number(partial[1]) + Number(partial[2]));
                  key += `<${partial[1]}>`;
                }
                literalsOut.push({ key, data });
              }
            }
            let head = `* ${seqNo} FETCH (${parts.join(" ")}`;
            const chunks = [];
            for (const l of literalsOut) {
              chunks.push(Buffer.from(`${head} ${l.key} {${l.data.length}}\r\n`), l.data);
              head = "";
            }
            if (chunks.length) {
              chunks.push(Buffer.from(")\r\n"));
              send(Buffer.concat(chunks));
            } else send(`${head})\r\n`);
          });
          send(`${tag} OK FETCH erledigt\r\n`);
          return;
        }
        default:
          if (WRITE_COMMANDS.has(cmd)) return send(`${tag} NO Schein-Server ändert nichts\r\n`);
          send(`${tag} BAD Unbekannter Befehl\r\n`);
      }
    };

    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (need > 0) {
          if (buffer.length < need) return;
          literals.push(buffer.subarray(0, need).toString("utf8"));
          pendingLine += `\u0000${literals.length - 1}\u0000`;
          buffer = buffer.subarray(need);
          need = 0;
          continue;
        }
        const nl = buffer.indexOf("\r\n");
        if (nl < 0) return;
        const line = buffer.subarray(0, nl).toString("utf8");
        buffer = buffer.subarray(nl + 2);
        const lit = /\{(\d+)(\+?)\}$/.exec(line);
        if (lit) {
          pendingLine += line.slice(0, lit.index);
          need = Number(lit[1]);
          if (!lit[2]) send("+ weiter\r\n");
          continue;
        }
        const full = pendingLine + line;
        pendingLine = "";
        try {
          handle(full);
        } catch {
          send("* BAD Interner Fehler\r\n");
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return {
    host: "127.0.0.1",
    port,
    origin: `127.0.0.1:${port}`,
    ca: cert,
    log,
    writes,
    addUser,
    /** Mail nachträglich in einen Ordner legen; liefert die UID. */
    addMail(name, boxName, raw) {
      const acc = accounts.get(name);
      if (!acc) throw new Error(`Unbekannter Nutzer ${name}`);
      if (!acc.boxes.has(boxName)) acc.boxes.set(boxName, []);
      const uid = nextUid++;
      acc.boxes.get(boxName).push({ uid, raw, date: new Date(), seen: false });
      return uid;
    },
    /** Mail wieder herausnehmen (Tests räumen hinter `addMail` auf). */
    removeMail(name, boxName, uid) {
      const mails = accounts.get(name)?.boxes.get(boxName);
      if (!mails) return;
      const i = mails.findIndex((m) => m.uid === uid);
      if (i >= 0) mails.splice(i, 1);
    },
    /** Gelesen-Markierungen (nur zur Prüfung: die App darf keine setzen). */
    seenCount() {
      let n = 0;
      for (const acc of accounts.values()) for (const mails of acc.boxes.values()) n += mails.filter((m) => m.seen).length;
      return n;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
