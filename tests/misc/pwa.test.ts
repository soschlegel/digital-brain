import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";
import { CACHE_PREFIX, cacheVersion, PRECACHE_URLS, serviceWorkerSource } from "@/lib/pwa/service-worker";

describe("Web-App-Manifest", () => {
  const m = manifest();
  it("ist installierbar (Name, Start, Anzeige, Icons 192/512 inkl. maskable)", () => {
    expect(m.name).toBe("Digital Brain");
    expect(m.short_name).toBeTruthy();
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("standalone");
    const sizes = (purpose: string) => (m.icons ?? []).filter((i) => i.purpose === purpose).map((i) => i.sizes);
    expect(sizes("any")).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(sizes("maskable")).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  });
  it("hat Verknüpfungen und ein Teilen-Ziel per POST", () => {
    expect(m.shortcuts?.map((s) => s.url)).toEqual(["/suche", "/transfer", "/?schnellnotiz=1"]);
    expect(m.share_target).toMatchObject({ action: "/api/teilen", method: "POST", enctype: "multipart/form-data" });
  });
});

describe("Service Worker", () => {
  const src = serviceWorkerSource("abc-123");
  it("ist gültiges JavaScript", () => {
    expect(() => new Function(src)).not.toThrow();
  });
  it("hat je Build einen eigenen Cache", () => {
    expect(src).toContain(JSON.stringify(`${CACHE_PREFIX}abc-123`));
    expect(cacheVersion('x";alert(1)//')).toBe("xalert1");
    expect(cacheVersion(undefined)).toBe("dev");
  });
  it("fasst API, Git, Range und Nicht-GET nicht an und cacht keine Seiten", () => {
    expect(src).toContain('p.startsWith("/api/")');
    expect(src).toContain('p.startsWith("/git/")');
    expect(src).toContain('request.headers.has("range")');
    expect(src).toContain('request.method !== "GET"');
    // Navigationen: nur fetch, kein cache.put in diesem Zweig.
    const nav = src.slice(src.indexOf('request.mode === "navigate"'), src.indexOf('url.pathname.startsWith("/_next/static/")'));
    expect(nav).not.toContain("put(");
    expect(PRECACHE_URLS.every((u) => u === "/offline.html" || u.startsWith("/icons/"))).toBe(true);
  });

  /** Den Worker in einer kleinen Nachbildung der Worker-Umgebung ausführen. */
  async function runWorker(request: { url: string; mode?: string; method?: string; headers?: Record<string, string> }, opts: { online: boolean }) {
    const listeners: Record<string, (e: unknown) => void> = {};
    const store = new Map<string, Response>();
    const fetched: string[] = [];
    const self = {
      location: new URL("https://brain.example.test/"),
      addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] = fn),
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
    };
    const cacheObj = {
      match: async (r: Request | string) => store.get(typeof r === "string" ? r : new URL(r.url).pathname)?.clone(),
      put: async (r: Request, res: Response) => void store.set(new URL(r.url).pathname, res),
      addAll: async (reqs: Request[]) => reqs.forEach((r) => store.set(new URL(r.url).pathname, new Response("vorab"))),
    };
    const caches = {
      open: async () => cacheObj,
      match: async (u: string) => store.get(u)?.clone(),
      keys: async () => [],
      delete: async () => true,
    };
    const fakeFetch = async (r: Request) => {
      fetched.push(new URL(r.url).pathname);
      if (!opts.online) throw new TypeError("offline");
      const res = new Response("netz", { status: 200 });
      // Eigene Antworten derselben Herkunft sind im Browser vom Typ "basic".
      Object.defineProperty(res, "type", { value: "basic" });
      return res;
    };
    // Im Worker lösen sich relative Adressen gegen dessen Herkunft auf.
    class WorkerRequest extends Request {
      constructor(input: string | Request, init?: RequestInit) {
        super(typeof input === "string" ? new URL(input, self.location).href : input, init);
      }
    }
    new Function("self", "caches", "fetch", "Response", "Request", "URL", serviceWorkerSource("t"))(self, caches, fakeFetch, Response, WorkerRequest, URL);
    await new Promise<void>((resolve) => listeners.install({ waitUntil: (p: Promise<void>) => void p.then(() => resolve()) }));
    // Wird im Rückruf gesetzt — `as`, sonst engt TypeScript auf null ein.
    let responded = null as Promise<Response> | null;
    const req = new Request(new URL(request.url, "https://brain.example.test").href, { method: request.method ?? "GET", headers: request.headers });
    Object.defineProperty(req, "mode", { value: request.mode ?? "cors" });
    listeners.fetch({ request: req, respondWith: (p: Promise<Response>) => (responded = p), waitUntil: () => undefined });
    const res: Response | null = responded ? await responded : null;
    return { res, store, fetched };
  }

  it("Navigation: Netz, Antwort wird nicht gespeichert; offline → Offline-Seite", async () => {
    const on = await runWorker({ url: "/projekte/geheim", mode: "navigate" }, { online: true });
    expect(await on.res!.text()).toBe("netz");
    expect([...on.store.keys()].some((k) => k.startsWith("/projekte"))).toBe(false);
    const off = await runWorker({ url: "/projekte/geheim", mode: "navigate" }, { online: false });
    expect(await off.res!.text()).toBe("vorab"); // aus dem Vorab-Cache: /offline.html
  });

  it("statische Build-Dateien werden gecacht, API/Git/Range/POST nicht angefasst", async () => {
    const stat = await runWorker({ url: "/_next/static/chunks/a-123.js" }, { online: true });
    expect(stat.store.has("/_next/static/chunks/a-123.js")).toBe(true);
    for (const r of [
      { url: "/api/drops", mode: "navigate" },
      { url: "/api/files/x/content?download=1" },
      { url: "/git/p/r.git/info/refs" },
      { url: "/_next/static/media/v.mp4", headers: { range: "bytes=0-1" } },
      { url: "/api/teilen", method: "POST", mode: "navigate" },
      { url: "https://anders.example.test/x.js" },
    ]) {
      const out = await runWorker(r, { online: true });
      expect(out.res, r.url).toBeNull();
    }
  });
});
