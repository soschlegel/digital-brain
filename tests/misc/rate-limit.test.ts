import type { IncomingMessage } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { clientIpFromIncoming, clientIpFromRequest, pickClientIp, REMOTE_ADDR_HEADER, stampRemoteAddress, trustedProxyHops } from "@/lib/client-ip";
import { checkRate, RATE_RULES, RateLimiter, rateLimitEnabled, rateLimitResponse, resetRateLimits } from "@/lib/rate-limit";

describe("Begrenzung", () => {
  afterEach(() => resetRateLimits());

  it("festes Fenster je Schlüssel", () => {
    const l = new RateLimiter();
    const rule = { limit: 3, windowMs: 1000 };
    expect([1, 2, 3].map(() => l.hit("a", rule, 0).ok)).toEqual([true, true, true]);
    const fourth = l.hit("a", rule, 500);
    expect(fourth).toEqual({ ok: false, retryAfter: 1 });
    expect(l.hit("b", rule, 500).ok).toBe(true);
    expect(l.hit("a", rule, 1000).ok).toBe(true);
  });

  it("Zurückgeben: ein Erfolg verbraucht die Grenze nicht; nach Fensterende ohne Wirkung", () => {
    const l = new RateLimiter();
    const rule = { limit: 2, windowMs: 1000 };
    for (let i = 0; i < 5; i++) {
      expect(l.hit("a", rule, 0).ok).toBe(true);
      l.release("a", 0);
    }
    expect(l.hit("a", rule, 0).ok).toBe(true);
    expect(l.hit("a", rule, 0).ok).toBe(true);
    expect(l.hit("a", rule, 0).ok).toBe(false);
    l.release("unbekannt", 0);
    l.release("a", 2000);
    expect(l.exceeded("a", rule, 500)).toBe(true);
  });

  it("Regeln je Bereich, 429 mit Retry-After, abschaltbar", async () => {
    for (let i = 0; i < RATE_RULES.search.limit; i++) expect(checkRate("search", "u1").ok).toBe(true);
    expect(checkRate("search", "u1").ok).toBe(false);
    expect(checkRate("search", "u2").ok).toBe(true);
    expect(checkRate("upload", "u1").ok).toBe(true);
    const res = rateLimitResponse("search", "u1")!;
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await res.json()).error).toMatch(/Zu viele Anfragen/);
    expect(rateLimitEnabled({ RATE_LIMIT: "off" })).toBe(false);
    expect(rateLimitEnabled({})).toBe(true);
  });
});

describe("Client-Adresse", () => {
  it("TRUST_PROXY: Anzahl vertrauenswürdiger Proxys, GIT_TRUST_PROXY gilt weiter", () => {
    expect(trustedProxyHops({})).toBe(0);
    expect(trustedProxyHops({ TRUST_PROXY: "1" })).toBe(1);
    expect(trustedProxyHops({ TRUST_PROXY: "true" })).toBe(1);
    expect(trustedProxyHops({ TRUST_PROXY: "2" })).toBe(2);
    expect(trustedProxyHops({ TRUST_PROXY: "0", GIT_TRUST_PROXY: "1" })).toBe(0);
    expect(trustedProxyHops({ GIT_TRUST_PROXY: "1" })).toBe(1);
    expect(trustedProxyHops({ TRUST_PROXY: "quatsch" })).toBe(0);
  });

  it("ohne Vertrauen zählt die Verbindung; mit Vertrauen der vom Proxy angehängte Eintrag (nicht der vom Client)", () => {
    // Client schickt eine gefälschte Adresse, der Proxy hängt die echte an.
    const xff = "6.6.6.6, 203.0.113.7";
    expect(pickClientIp("10.0.0.2", xff, 0)).toBe("10.0.0.2");
    expect(pickClientIp("10.0.0.2", xff, 1)).toBe("203.0.113.7");
    expect(pickClientIp("10.0.0.2", "198.51.100.1, 203.0.113.7, 10.0.0.9", 2)).toBe("203.0.113.7");
    expect(pickClientIp("10.0.0.2", "203.0.113.7", 3)).toBe("203.0.113.7");
    expect(pickClientIp("10.0.0.2", "", 1)).toBe("10.0.0.2");
    expect(pickClientIp(null, null, 0)).toBe("unbekannt");
  });

  it("Server trägt die Verbindungsadresse ein und überschreibt eine mitgeschickte", () => {
    const req = { headers: { [REMOTE_ADDR_HEADER]: "1.2.3.4", "x-forwarded-for": "6.6.6.6, 203.0.113.7" }, socket: { remoteAddress: "10.0.0.2" } } as unknown as IncomingMessage;
    stampRemoteAddress(req);
    expect(req.headers[REMOTE_ADDR_HEADER]).toBe("10.0.0.2");
    expect(clientIpFromIncoming(req, {})).toBe("10.0.0.2");
    expect(clientIpFromIncoming(req, { TRUST_PROXY: "1" })).toBe("203.0.113.7");
    const web = new Request("http://x/", { headers: { [REMOTE_ADDR_HEADER]: "10.0.0.2", "x-forwarded-for": "6.6.6.6" } });
    expect(clientIpFromRequest(web, {})).toBe("10.0.0.2");
    expect(clientIpFromRequest(web, { TRUST_PROXY: "1" })).toBe("6.6.6.6");
  });
});
