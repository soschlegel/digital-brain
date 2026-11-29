/**
 * Web-Push ohne Datenbank: erlaubte Push-Dienste (SSRF-Schutz), Test-
 * Ausnahme, und der echte Versand an einen Schein-Push-Dienst
 * (scripts/push-fake.mjs), der die VAPID-Signatur prüft und die Nutzlast
 * mit dem Schlüssel des Abos entschlüsselt (aes128gcm, RFC 8291).
 */
import http from "node:http";

import { generateVAPIDKeys } from "web-push";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkPushEndpoint, isKnownPushHost, testPushOrigins } from "@/lib/push/hosts";
import { sendPush, PUSH_PAYLOAD_MAX } from "@/lib/push/send";

import { startPushFake } from "../../scripts/push-fake.mjs";

describe("Erlaubte Push-Dienste", () => {
  it("bekannte Hosts der Browser", () => {
    for (const h of ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "wns2-par02p.notify.windows.com", "web.push.apple.com", "api.push.apple.com"]) {
      expect(isKnownPushHost(h), h).toBe(true);
    }
    for (const h of ["android.googleapis.com", "googleapis.com", "notify.windows.com", "push.apple.com", "evilfcm.googleapis.com.example.org", "fcm.googleapis.com.evil.test", "x.push.apple.com.evil.test", "localhost", "127.0.0.1"]) {
      expect(isKnownPushHost(h), h).toBe(false);
    }
  });
  it("nur https, Standard-Port, ohne Zugangsdaten", () => {
    expect(checkPushEndpoint("https://fcm.googleapis.com/fcm/send/abc:123")).toBe("https://fcm.googleapis.com/fcm/send/abc:123");
    expect(checkPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/gAAA")).not.toBeNull();
    expect(checkPushEndpoint("http://fcm.googleapis.com/fcm/send/x")).toBeNull();
    expect(checkPushEndpoint("https://fcm.googleapis.com:8443/fcm/send/x")).toBeNull();
    expect(checkPushEndpoint("https://user:pw@fcm.googleapis.com/fcm/send/x")).toBeNull();
    expect(checkPushEndpoint("https://192.168.1.1/push")).toBeNull();
    expect(checkPushEndpoint("https://intern.example.lan/push")).toBeNull();
    expect(checkPushEndpoint("file:///etc/passwd")).toBeNull();
    expect(checkPushEndpoint("keine adresse")).toBeNull();
    expect(checkPushEndpoint(`https://fcm.googleapis.com/${"x".repeat(1100)}`)).toBeNull();
  });
  it("Test-Ursprung nur mit Test-Datenbank und nur 127.0.0.1 mit Port", () => {
    const db = "postgresql://u:p@localhost:5433/digitalbrain_test";
    expect(testPushOrigins({ PUSH_TEST_ORIGIN: "http://127.0.0.1:4567", DATABASE_URL: db })).toEqual(["http://127.0.0.1:4567"]);
    expect(testPushOrigins({ PUSH_TEST_ORIGIN: "http://127.0.0.1:4567", DATABASE_URL: "postgresql://u:p@localhost:5433/digitalbrain" })).toEqual([]);
    expect(testPushOrigins({ PUSH_TEST_ORIGIN: "http://10.0.0.1:4567", DATABASE_URL: db })).toEqual([]);
    expect(testPushOrigins({ PUSH_TEST_ORIGIN: "http://localhost:4567", DATABASE_URL: db })).toEqual([]);
    expect(checkPushEndpoint("http://127.0.0.1:4567/push/x")).toBeNull();
    expect(checkPushEndpoint("http://127.0.0.1:4567/push/x", { allowOrigins: ["http://127.0.0.1:4567"] })).toBe("http://127.0.0.1:4567/push/x");
  });
});

describe("Versand an einen Schein-Push-Dienst", () => {
  let fake: Awaited<ReturnType<typeof startPushFake>>;
  const vapid = generateVAPIDKeys();
  const opts = () => ({ vapid, subject: "mailto:betrieb@example.test", allowOrigins: [fake.url] });

  beforeAll(async () => {
    fake = await startPushFake();
  });
  afterAll(async () => {
    await fake.close();
  });

  it("verschlüsselt standardgemäß (aes128gcm) und signiert mit VAPID", async () => {
    const sub = fake.subscribe();
    const payload = { title: "Zahnarzt anrufen", body: "heute 15:00 Uhr · Familie", url: "/projekte/x", tag: "db-aufgabe-1" };
    const res = await sendPush({ endpoint: sub.endpoint, ...sub.keys }, JSON.stringify(payload), { ...opts(), topic: "db-aufgabe-1", urgency: "high" });
    expect(res).toEqual({ kind: "ok", status: 201 });
    const [msg] = fake.messages(sub.id);
    expect(msg.payload).toEqual(payload);
    expect(msg.vapid).toEqual({ publicKey: vapid.publicKey, sub: "mailto:betrieb@example.test" });
    expect(msg.ttl).toBe("43200");
    expect(msg.urgency).toBe("high");
    expect(msg.topic).toBe("db-aufgabe-1");
  });

  it("Umlaute und längere Texte kommen unverändert an", async () => {
    const sub = fake.subscribe();
    const body = "Größe prüfen • Ärger vermeiden — ".repeat(20);
    await sendPush({ endpoint: sub.endpoint, ...sub.keys }, JSON.stringify({ body }), opts());
    expect(fake.messages(sub.id)[0].payload.body).toBe(body);
  });

  it("410 → Abo weg", async () => {
    const sub = fake.subscribe(true);
    expect(await sendPush({ endpoint: sub.endpoint, ...sub.keys }, "{}", opts())).toEqual({ kind: "gone", status: 410 });
  });

  it("fremde Adresse: nichts gesendet", async () => {
    let called = false;
    const res = await sendPush({ endpoint: "https://evil.example.org/push", p256dh: "x", auth: "y" }, "{}", {
      ...opts(),
      fetchImpl: async () => {
        called = true;
        return new Response(null, { status: 201 });
      },
    });
    expect(res.kind).toBe("blocked");
    expect(called).toBe(false);
  });

  it("zu große Nutzlast wird nicht gesendet", async () => {
    const sub = fake.subscribe();
    const res = await sendPush({ endpoint: sub.endpoint, ...sub.keys }, "x".repeat(PUSH_PAYLOAD_MAX + 1), opts());
    expect(res).toMatchObject({ kind: "failed", transient: false });
  });

  it("Weiterleitung wird nicht verfolgt, 5xx/429 sind vorübergehend, Zeitlimit greift", async () => {
    const sub = fake.subscribe();
    const statuses: Array<[number, boolean]> = [
      [500, true],
      [429, true],
      [400, false],
    ];
    for (const [status, transient] of statuses) {
      const res = await sendPush({ endpoint: sub.endpoint, ...sub.keys }, "{}", { ...opts(), fetchImpl: async () => new Response(null, { status }) });
      expect(res).toMatchObject({ kind: "failed", status, transient });
    }
    // Echter Server mit Weiterleitung und einer, der nie antwortet.
    const target: string[] = [];
    const srv = http.createServer((req, res) => {
      target.push(req.url ?? "");
      if (req.url === "/umleitung") {
        res.writeHead(307, { location: "/ziel" });
        res.end();
      }
      // /haengt: keine Antwort
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    const redirect = await sendPush({ endpoint: `${origin}/umleitung`, ...sub.keys }, "{}", { ...opts(), allowOrigins: [origin] });
    expect(redirect).toMatchObject({ kind: "failed", status: 307, transient: false });
    expect(target).toEqual(["/umleitung"]);
    const hang = await sendPush({ endpoint: `${origin}/haengt`, ...sub.keys }, "{}", { ...opts(), allowOrigins: [origin], timeoutMs: 300 });
    expect(hang).toMatchObject({ kind: "failed", transient: true });
    srv.closeAllConnections();
    await new Promise<void>((r) => srv.close(() => r()));
  });

  it("kaputte Schlüssel im Abo: nie zustellbar", async () => {
    const res = await sendPush({ endpoint: `${fake.url}/push/x`, p256dh: "kurz", auth: "kurz" }, "{}", opts());
    expect(res.kind).toBe("blocked");
  });
});
