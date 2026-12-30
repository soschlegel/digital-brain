import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";
import { CACHE_PREFIX, cacheVersion, PRECACHE_URLS, serviceWorkerSource, SW_REVISION } from "@/lib/pwa/service-worker";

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
    expect(m.shortcuts?.map((s) => s.url)).toEqual(["/suche", "/transfer", "/?schnellnotiz=1", "/?schnellnotiz=1&sprache=1"]);
    // Die frühere „Sprachnotiz“ heißt jetzt „Diktieren“ — Adresse unverändert, angeheftete Verknüpfungen gehen weiter.
    expect(m.shortcuts?.map((s) => s.name)).toEqual(["Suche", "Transfer", "Neu", "Diktieren"]);
    expect(m.share_target).toMatchObject({ action: "/api/teilen", method: "POST", enctype: "multipart/form-data" });
  });
  it("verwendet ein offenes App-Fenster wieder (launch_handler)", () => {
    expect(m.launch_handler).toEqual({ client_mode: ["navigate-existing", "auto"] });
    expect(m.id).toBe("/");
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
    // HTML-Vorschau eines Teilen-Links: auch die Navigation eines Rahmens wird nie gespeichert (die angemeldete liegt unter /api/).
    const preview = await runWorker({ url: "/s/vorschau/ticket", mode: "navigate" }, { online: true });
    expect([...preview.store.keys()].some((k) => k.startsWith("/s/"))).toBe(false);
    const off = await runWorker({ url: "/projekte/geheim", mode: "navigate" }, { online: false });
    expect(await off.res!.text()).toBe("vorab"); // aus dem Vorab-Cache: /offline.html
  });

  it("statische Build-Dateien werden gecacht, API/Git/Range/POST nicht angefasst", async () => {
    const stat = await runWorker({ url: "/_next/static/chunks/a-123.js" }, { online: true });
    expect(stat.store.has("/_next/static/chunks/a-123.js")).toBe(true);
    for (const r of [
      { url: "/api/drops", mode: "navigate" },
      { url: "/api/files/x/content?download=1" },
      { url: "/api/files/x/vorschau?version=1", mode: "navigate" },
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

describe("Service Worker: Push-Mitteilungen", () => {
  /** Worker mit nachgebildeten registration/clients laden. */
  function load(windows: Array<{ url: string; focused?: boolean; uncontrolled?: boolean }> = []) {
    const listeners: Record<string, (e: unknown) => void> = {};
    const shown: Array<{ title: string; options: { body: string; tag: string; data: { url: string } } }> = [];
    const actions: string[] = [];
    const clientList = windows.map((w) => ({
      url: w.url,
      focused: w.focused ?? false,
      visibilityState: "visible",
      focus: async function () {
        actions.push(`focus ${w.url}`);
        return this;
      },
      // Wie im Browser: navigate() gibt bei ungesteuerten Fenstern null bzw. scheitert.
      navigate: async function (u: string) {
        if (w.uncontrolled) throw new TypeError("not controlled");
        actions.push(`navigate ${u}`);
        return this;
      },
      postMessage: (m: { type: string; url: string }) => void actions.push(`message ${m.type} ${m.url}`),
    }));
    const self = {
      location: new URL("https://brain.example.test/"),
      addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] = fn),
      skipWaiting: async () => undefined,
      registration: { showNotification: async (title: string, options: never) => void shown.push({ title, options }) },
      clients: {
        claim: async () => undefined,
        matchAll: async () => clientList,
        openWindow: async (u: string) => void actions.push(`open ${u}`),
      },
    };
    new Function("self", "caches", "fetch", "Response", "Request", "URL", serviceWorkerSource("t"))(self, {}, fetch, Response, Request, URL);
    const fire = async (type: string, event: Record<string, unknown>) => {
      let done: Promise<unknown> = Promise.resolve();
      listeners[type]({ ...event, waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
    };
    return { fire, shown, actions };
  }
  const data = (v: unknown) => ({ json: () => (typeof v === "string" ? JSON.parse(v) : v) });

  it("zeigt die Mitteilung mit Titel, Text und Ziel", async () => {
    const w = load();
    await w.fire("push", { data: data({ title: "Zahnarzt anrufen", body: "heute 15:00 Uhr", url: "/projekte/a/notizen/n#aufgabe-z2", tag: "db-aufgabe-1" }) });
    expect(w.shown).toEqual([{ title: "Zahnarzt anrufen", options: { body: "heute 15:00 Uhr", tag: "db-aufgabe-1", icon: "/icons/icon-192.png", data: { url: "/projekte/a/notizen/n#aufgabe-z2" } } }]);
  });

  it("kaputte oder fremde Nutzlast: neutrale Mitteilung, nur interne Ziele", async () => {
    const w = load();
    await w.fire("push", { data: { json: () => JSON.parse("{kaputt") } });
    await w.fire("push", { data: data({ title: "x", url: "https://evil.example.org/" }) });
    await w.fire("push", { data: data({ title: "y", url: "//evil.example.org/x" }) });
    await w.fire("push", { data: null });
    expect(w.shown.map((s) => [s.title, s.options.data.url])).toEqual([
      ["Digital Brain", "/"],
      ["x", "/"],
      ["y", "/"],
      ["Digital Brain", "/"],
    ]);
  });

  it("Klick: offenes Fenster nach vorn und an die Stelle, sonst neues Fenster", async () => {
    const close = () => undefined;
    const open = load([{ url: "https://brain.example.test/suche" }]);
    await open.fire("notificationclick", { notification: { close, data: { url: "/projekte/a/aufgaben" } } });
    expect(open.actions).toEqual(["focus https://brain.example.test/suche", "navigate /projekte/a/aufgaben"]);
    const none = load([{ url: "https://anders.example.test/" }]);
    await none.fire("notificationclick", { notification: { close, data: { url: "https://evil.example.org/" } } });
    expect(none.actions).toEqual(["open /"]);
  });

  it("Klick: fokussiertes Fenster zuerst; ungesteuertes Fenster navigiert per Nachricht selbst", async () => {
    const close = () => undefined;
    const two = load([{ url: "https://brain.example.test/a" }, { url: "https://brain.example.test/b", focused: true }]);
    await two.fire("notificationclick", { notification: { close, data: { url: "/transfer" } } });
    expect(two.actions).toEqual(["focus https://brain.example.test/b", "navigate /transfer"]);
    const unc = load([{ url: "https://brain.example.test/a", uncontrolled: true }]);
    await unc.fire("notificationclick", { notification: { close, data: { url: "/transfer" } } });
    expect(unc.actions).toEqual(["focus https://brain.example.test/a", "message db-navigate /transfer"]);
  });

  it("Caching unverändert, neue Fassung des Workers", () => {
    const src = serviceWorkerSource("t");
    expect(src).toContain(`Fassung ${SW_REVISION}`);
    expect(SW_REVISION).toBeGreaterThanOrEqual(2);
    const push = src.slice(src.indexOf('addEventListener("push"'));
    expect(push).not.toContain("cache");
  });
});
