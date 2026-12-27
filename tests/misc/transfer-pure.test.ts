import { describe, expect, it } from "vitest";

import { deviceLabel } from "@/lib/drops/device";
import { splitLinks } from "@/lib/drops/links";
import { titleFromText } from "@/lib/drops/service";
import { audienceOf } from "@/lib/realtime/audience";
import { isAllowedOrigin } from "@/lib/http/origin";
import { parseClientMessage } from "@/lib/realtime/protocol";

describe("deviceLabel", () => {
  it("leitet Betriebssystem und Browser grob ab", () => {
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36")).toBe(
      "Windows · Chrome",
    );
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0")).toBe(
      "Windows · Edge",
    );
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe(
      "iPhone · Safari",
    );
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36")).toBe(
      "Android · Chrome",
    );
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:130.0) Gecko/20100101 Firefox/130.0")).toBe("macOS · Firefox");
    expect(deviceLabel("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36")).toBe("Linux · Chrome");
    expect(deviceLabel("curl/8.9.1")).toBe("curl");
    expect(deviceLabel("")).toBeNull();
    expect(deviceLabel("irgendwas")).toBe("Unbekanntes Gerät");
  });
});

describe("splitLinks", () => {
  it("macht nur http/https zu Links und schneidet Satzzeichen ab", () => {
    const parts = splitLinks("Siehe https://example.org/a?b=1. Und javascript:alert(1) sowie http://x.test/(klammer)!");
    expect(parts).toEqual([
      { kind: "text", text: "Siehe " },
      { kind: "link", text: "https://example.org/a?b=1", href: "https://example.org/a?b=1" },
      { kind: "text", text: ". Und javascript:alert(1) sowie " },
      { kind: "link", text: "http://x.test/(klammer)", href: "http://x.test/(klammer)" },
      { kind: "text", text: "!" },
    ]);
  });

  it("lässt HTML als Text stehen", () => {
    expect(splitLinks("<img src=x onerror=alert(1)>")).toEqual([{ kind: "text", text: "<img src=x onerror=alert(1)>" }]);
  });
});

describe("titleFromText", () => {
  it("nimmt die erste nicht leere Zeile ohne Markdown-Raute", () => {
    expect(titleFromText("\n\n# Einkauf\n- Milch", "x")).toBe("Einkauf");
    expect(titleFromText("   \n", "Rückfall")).toBe("Rückfall");
    expect(titleFromText("a".repeat(200), "x")).toHaveLength(80);
  });
});

describe("isAllowedOrigin", () => {
  const ctx = { host: "localhost:3450", authUrl: "https://brain.example.test" };
  it("erlaubt nur die eigene Herkunft", () => {
    expect(isAllowedOrigin("https://brain.example.test", ctx)).toBe(true);
    expect(isAllowedOrigin("http://localhost:3450", ctx)).toBe(true);
    expect(isAllowedOrigin("https://evil.example", ctx)).toBe(false);
    expect(isAllowedOrigin("https://brain.example.test.evil.example", ctx)).toBe(false);
    expect(isAllowedOrigin("http://brain.example.test", ctx)).toBe(false);
    expect(isAllowedOrigin("null", ctx)).toBe(false);
    expect(isAllowedOrigin(undefined, ctx)).toBe(false);
    expect(isAllowedOrigin("file:///x", ctx)).toBe(false);
  });

  it("vergleicht den Host normalisiert (Standardport, X-Forwarded-Host)", () => {
    expect(isAllowedOrigin("https://app.example.test", { host: "app.example.test:443" })).toBe(true);
    expect(isAllowedOrigin("https://app.example.test", { host: "intern:3000", forwardedHost: "app.example.test, proxy" })).toBe(true);
    expect(isAllowedOrigin("https://app.example.test", { host: "intern:3000" })).toBe(false);
  });
});

describe("parseClientMessage", () => {
  it("kennt nur ping", () => {
    expect(parseClientMessage('{"type":"ping"}')).toEqual({ type: "ping" });
    expect(parseClientMessage('{"type":"ping","x":1}')).toBeNull();
    expect(parseClientMessage('{"type":"subscribe"}')).toBeNull();
    expect(parseClientMessage("kein json")).toBeNull();
    expect(parseClientMessage("[]")).toBeNull();
  });
});

describe("audienceOf", () => {
  it("nutzerbezogen, inhaltsbezogen, intern", async () => {
    expect(await audienceOf({ type: "drop.created", data: { userId: "u1", dropId: "d1" } })).toEqual({ userId: "u1" });
    expect(await audienceOf({ type: "x.changed" as never, data: { projectId: "p1", topicId: "t1", id: "n" } as never })).toEqual({
      scope: { projectId: "p1", topicId: "t1" },
    });
    expect(await audienceOf({ type: "x.changed" as never, data: { projectId: "p1" } as never })).toEqual({ scope: { projectId: "p1", topicId: null } });
    // Zwei Orte: beide zählen; fehlt einer, geht nichts hinaus (nie nur der andere).
    const linked = { noteId: "n", projectId: "p1", topicId: "t1", targetProjectId: "p2", targetTopicId: null };
    expect(await audienceOf({ type: "task.linked", data: linked })).toEqual({ scope: { projectId: "p1", topicId: "t1" }, alsoScope: { projectId: "p2", topicId: null } });
    for (const missing of ["projectId", "targetProjectId"]) expect(await audienceOf({ type: "task.linked", data: { ...linked, [missing]: undefined } })).toBeNull();
    expect(await audienceOf({ type: "job.enqueued", data: { jobType: "rag.index" } })).toBeNull();
    expect(await audienceOf({ type: "x.unknown" as never, data: { foo: 1 } as never })).toBeNull();
  });
});
