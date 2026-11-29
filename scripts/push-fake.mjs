// Schein-Push-Dienst für Tests (Vitest und E2E): nimmt Web-Push-Nachrichten
// an wie fcm.googleapis.com & Co., prüft die VAPID-Signatur (RFC 8292) und
// ENTSCHLÜSSELT die Nutzlast mit dem privaten Schlüssel des Abos
// (aes128gcm, RFC 8291/8188) — so ist geprüft, dass der Server wirklich
// standardgemäß verschlüsselt. Die App spricht ihn nur an, wenn
// PUSH_TEST_ORIGIN genau auf ihn zeigt UND die Datenbank auf _e2e/_test
// endet (lib/push/hosts.ts).
//
//   POST /abo                 → { endpoint, keys: { p256dh, auth } } (neues Abo, Schlüssel bleiben hier)
//   POST /push/<id>           → 201 (Nachricht gespeichert); Abo „weg-…“ → 410
//   GET  /nachrichten?abo=<id> → [{ payload, ttl, urgency, topic, vapid }]
import { createECDH, createHmac, createDecipheriv, createPublicKey, randomBytes, verify } from "node:crypto";
import http from "node:http";

/** Neues Schlüsselpaar eines Abos (wie es der Browser erzeugt). */
export function createSubscriptionKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, auth, p256dh: ecdh.getPublicKey().toString("base64url"), authB64: auth.toString("base64url") };
}

function hmac(key, data) {
  return createHmac("sha256", key).update(data).digest();
}

/** aes128gcm-Inhalt (ein Datensatz) mit den Schlüsseln des Abos entschlüsseln. */
export function decryptPush(body, { ecdh, auth }) {
  const salt = body.subarray(0, 16);
  const idlen = body.readUInt8(20);
  const senderPublic = body.subarray(21, 21 + idlen);
  const cipher = body.subarray(21 + idlen);
  const shared = ecdh.computeSecret(senderPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), senderPublic, Buffer.from([1])]);
  const ikm = hmac(hmac(auth, shared), keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(cipher.subarray(cipher.length - 16));
  const plain = Buffer.concat([d.update(cipher.subarray(0, cipher.length - 16)), d.final()]);
  // Letzter Datensatz: Polsterung 0x02 gefolgt von Nullen.
  let end = plain.length - 1;
  while (end >= 0 && plain[end] === 0) end--;
  if (plain[end] !== 2) throw new Error("Polsterung ungültig");
  return plain.subarray(0, end).toString("utf8");
}

/** VAPID-Kopfzeile prüfen: Signatur (ES256), Audience, Ablauf, Kontakt. */
export function verifyVapid(header, audience) {
  const m = /^vapid t=([^,\s]+),\s*k=([A-Za-z0-9_-]+)$/.exec(header ?? "");
  if (!m) throw new Error("Authorization ist kein VAPID");
  const [h, p, s] = m[1].split(".");
  const raw = Buffer.from(m[2], "base64url");
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33, 65).toString("base64url") }, format: "jwk" });
  const ok = verify("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
  if (!ok) throw new Error("VAPID-Signatur falsch");
  const claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  if (claims.aud !== audience) throw new Error(`aud falsch: ${claims.aud}`);
  const now = Math.floor(Date.now() / 1000);
  if (!(claims.exp > now && claims.exp <= now + 24 * 3600)) throw new Error("exp ungültig");
  if (!/^(mailto:|https:)/.test(claims.sub)) throw new Error("sub ungültig");
  return { publicKey: m[2], sub: claims.sub };
}

export async function startPushFake() {
  const subs = new Map();
  const messages = new Map();
  let origin = "";
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const send = (status, obj) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(obj === undefined ? "" : JSON.stringify(obj));
      };
      if (req.method === "POST" && url.pathname === "/abo") {
        const gone = url.searchParams.get("weg") === "1";
        const id = `${gone ? "weg-" : ""}${randomBytes(8).toString("hex")}`;
        const keys = createSubscriptionKeys();
        subs.set(id, keys);
        return send(200, { id, endpoint: `${origin}/push/${id}`, keys: { p256dh: keys.p256dh, auth: keys.authB64 } });
      }
      const pm = /^\/push\/([a-z0-9-]+)$/.exec(url.pathname);
      if (req.method === "POST" && pm) {
        const id = pm[1];
        if (id.startsWith("weg-")) return send(410, { error: "gone" });
        const keys = subs.get(id);
        if (!keys) return send(404, { error: "unknown" });
        try {
          const vapid = verifyVapid(req.headers.authorization, origin);
          if (req.headers["content-encoding"] !== "aes128gcm") throw new Error("Content-Encoding fehlt");
          const payload = decryptPush(Buffer.concat(chunks), { ecdh: keys.ecdh, auth: keys.auth });
          const list = messages.get(id) ?? [];
          list.push({ payload: JSON.parse(payload), ttl: req.headers.ttl, urgency: req.headers.urgency, topic: req.headers.topic, vapid });
          messages.set(id, list);
          return send(201);
        } catch (err) {
          return send(400, { error: String(err) });
        }
      }
      if (req.method === "GET" && url.pathname === "/nachrichten") return send(200, messages.get(url.searchParams.get("abo") ?? "") ?? []);
      send(404, { error: "not found" });
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    url: origin,
    /** Abo direkt (ohne HTTP) anlegen — für Vitest. */
    subscribe(gone = false) {
      const id = `${gone ? "weg-" : ""}${randomBytes(8).toString("hex")}`;
      const keys = createSubscriptionKeys();
      subs.set(id, keys);
      return { id, endpoint: `${origin}/push/${id}`, keys: { p256dh: keys.p256dh, auth: keys.authB64 } };
    },
    messages: (id) => messages.get(id) ?? [],
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
