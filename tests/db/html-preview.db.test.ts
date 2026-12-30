/**
 * HTML-Vorschau (docs/komponenten/dateien.md#html-vorschau) mit Datenbank: die
 * echten Route-Handler, angemeldet und über einen Teilen-Link — Kopfzeilen,
 * Rechte, Ablehnung von Nicht-HTML und zu großen Dateien, Ticket ohne Token.
 * Was das HTML im Browser darf, prüft e2e/html-vorschau.spec.ts.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Actor } from "@/lib/access/types";

const h = vi.hoisted(() => ({ actor: null as unknown, cookie: undefined as string | undefined }));
vi.mock("@/lib/auth/session", async (orig) => {
  const { UnauthenticatedError } = await import("@/lib/errors");
  return {
    ...(await orig<typeof import("@/lib/auth/session")>()),
    requireActor: async () => {
      if (!h.actor) throw new UnauthenticatedError();
      return h.actor;
    },
  };
});
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (h.cookie && name === "db_share_access" ? { name, value: h.cookie } : undefined) }),
  headers: async () => new Headers(),
}));

import { GET as contentGet } from "@/app/api/files/[fileId]/content/route";
import { GET as previewGet } from "@/app/api/files/[fileId]/vorschau/route";
import { GET as shareStart } from "@/app/s/[token]/vorschau/[fileId]/route";
import { GET as shareGet } from "@/app/s/vorschau/[ticket]/route";
import { HtmlPreview } from "@/components/content/html-preview";
import { createFile, replaceFile } from "@/lib/content/files";
import { HTML_PREVIEW_MAX_BYTES, htmlPreviewOffer } from "@/lib/content/html-preview";
import { HTML_PREVIEW_HEADERS } from "@/lib/csp";
import { prisma } from "@/lib/prisma";
import { setProjectMember } from "@/lib/projects/service";
import { resetRateLimits } from "@/lib/rate-limit";
import { createPublicShare, revokePublicShare } from "@/lib/shares/service";
import { isPublicSharingEnabled, setPublicSharingEnabled } from "@/lib/shares/settings";
import { SHARE_PREVIEW_TTL_MS, signShareAccess, signSharePreview } from "@/lib/shares/token";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const HTML = "<!doctype html><p>Grüße</p>";
const BASE = "http://localhost:3000";

async function fixture() {
  const owner = await makeUser();
  const viewer = await makeUser();
  const stranger = await makeUser();
  const project = await makeProject(owner.user.id, ["alpha", "beta"]);
  await setProjectMember(owner.actor, project.id, viewer.user.id, "VIEWER");
  const place = { projectId: project.id, topicId: project.topics[0].id };
  const add = (name: string, content: string | Buffer, topicId = place.topicId) => createFile(owner.actor, { ...place, topicId, name, content: Buffer.from(content) });
  return { owner, viewer, stranger, project, add, file: await add("seite.html", HTML) };
}

const call = (get: typeof previewGet, actor: Actor | null, fileId: string, query = "") => {
  h.actor = actor;
  return get(new Request(`${BASE}/api/files/${fileId}/x${query}`), { params: Promise.resolve({ fileId }) });
};
const preview = (actor: Actor | null, fileId: string, query = "") => call(previewGet, actor, fileId, query);

function expectPreviewHeaders(res: Response) {
  for (const [name, value] of Object.entries(HTML_PREVIEW_HEADERS)) expect(res.headers.get(name), name).toBe(value);
  for (const name of ["etag", "accept-ranges", "set-cookie"]) expect(res.headers.has(name), name).toBe(false);
}

describe.skipIf(!hasTestDb)("HTML-Vorschau, angemeldet", () => {
  it("Leser bekommen das HTML mit Sandbox-Kopfzeilen; die Inhaltsroute bleibt bei text/plain", async () => {
    const f = await fixture();
    const res = await preview(f.viewer.actor, f.file.id);
    expect(res.status).toBe(200);
    expectPreviewHeaders(res);
    expect(await res.text()).toBe(HTML);
    const content = await call(contentGet, f.viewer.actor, f.file.id);
    expect(content.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    await content.body?.cancel();
  });

  it("ohne Leserecht, unbekannt: dieselbe Antwort, auch wie die Inhaltsroute ohne Leserecht; ohne Sitzung 401", async () => {
    const f = await fixture();
    const answer = async (res: Response) => ({ status: res.status, body: await res.json() });
    const denied = await answer(await preview(f.stranger.actor, f.file.id));
    expect(denied.status).toBe(404);
    expect(denied).toEqual(await answer(await preview(f.stranger.actor, "gibtesnicht")));
    expect(denied).toEqual(await answer(await call(contentGet, f.stranger.actor, f.file.id)));
    expect((await preview(null, f.file.id)).status).toBe(401);
  });

  it("ältere Fassung über ?version; Windows-1252 kommt als UTF-8", async () => {
    const f = await fixture();
    await replaceFile(f.owner.actor, f.file.id, { content: Buffer.from("<p>f\xfcnf</p>", "latin1") });
    expect(await (await preview(f.viewer.actor, f.file.id)).text()).toBe("<p>fünf</p>");
    expect(await (await preview(f.viewer.actor, f.file.id, "?version=1")).text()).toBe(HTML);
    expect((await preview(f.viewer.actor, f.file.id, "?version=9")).status).toBe(404);
  });

  it("Nicht-HTML 415, über 5 MB 413, genau 5 MB geht", async () => {
    const f = await fixture();
    for (const name of ["bild.svg", "seite.xhtml", "text.txt", "html"]) expect((await preview(f.owner.actor, (await f.add(name, HTML)).id)).status, name).toBe(415);
    expect((await preview(f.owner.actor, (await f.add("ALT.HTM", HTML)).id)).status).toBe(200);
    expect((await preview(f.owner.actor, (await f.add("binaer.html", Buffer.from([0, 1, 2, 0, 0, 0, 3]))).id)).status).toBe(415);
    expect((await preview(f.owner.actor, (await f.add("grenze.html", Buffer.alloc(HTML_PREVIEW_MAX_BYTES, "a"))).id)).status).toBe(200);
    expect((await preview(f.owner.actor, (await f.add("gross.html", Buffer.alloc(HTML_PREVIEW_MAX_BYTES + 1, "a"))).id)).status).toBe(413);
  });
});

describe.skipIf(!hasTestDb)("HTML-Vorschau über Teilen-Links", () => {
  let before = false;
  let admin: Awaited<ReturnType<typeof makeUser>>;
  beforeAll(async () => {
    admin = await makeUser("ADMIN");
    before = await isPublicSharingEnabled();
    await setPublicSharingEnabled(admin.actor, true);
  });
  afterAll(async () => {
    await setPublicSharingEnabled(admin.actor, before);
  });
  beforeEach(() => {
    resetRateLimits();
    h.cookie = undefined;
  });
  const start = (token: string, fileId: string) => shareStart(new Request(`${BASE}/s/${token}/vorschau/${fileId}`), { params: Promise.resolve({ token, fileId }) });
  const open = (ticket: string) => shareGet(new Request(`${BASE}/s/vorschau/${ticket}`), { params: Promise.resolve({ ticket }) });
  const ticketOf = (res: Response) => /^\/s\/vorschau\/([A-Za-z0-9._-]+)$/.exec(res.headers.get("location") ?? "")?.[1] ?? "";

  async function expect404(res: Response) {
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Nicht gefunden.");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  }

  async function sharedFile(extra: Partial<Parameters<typeof createPublicShare>[1]> = {}) {
    const f = await fixture();
    const share = await createPublicShare(f.owner.actor, { kind: "FILE", targetId: f.file.id, validity: "7", ...extra });
    return { ...f, share, token: share.path.slice("/s/".length) };
  }

  it("gültig: Weiterleitung auf eine Adresse ohne Token, dort das HTML mit denselben Kopfzeilen", async () => {
    const f = await sharedFile();
    const first = await start(f.token, f.file.id);
    expect(first.status).toBe(303);
    expect(first.headers.get("location")).not.toContain(f.token);
    expect(first.headers.get("referrer-policy")).toBe("no-referrer");
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    const res = await open(ticketOf(first));
    expect(res.status).toBe(200);
    expectPreviewHeaders(res);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(await res.text()).toBe(HTML);
  });

  it("widerrufen, abgelaufen, ausgeschaltet: 404 am Start und mit schon ausgestelltem Ticket", async () => {
    const revoked = await sharedFile();
    const t1 = ticketOf(await start(revoked.token, revoked.file.id));
    await revokePublicShare(revoked.owner.actor, revoked.share.id);
    await expect404(await start(revoked.token, revoked.file.id));
    await expect404(await open(t1));

    const expired = await sharedFile();
    const t2 = ticketOf(await start(expired.token, expired.file.id));
    await prisma.publicShare.update({ where: { id: expired.share.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect404(await start(expired.token, expired.file.id));
    await expect404(await open(t2));

    const off = await sharedFile();
    const t3 = ticketOf(await start(off.token, off.file.id));
    await setPublicSharingEnabled(admin.actor, false);
    try {
      await expect404(await start(off.token, off.file.id));
      await expect404(await open(t3));
    } finally {
      await setPublicSharingEnabled(admin.actor, true);
    }
  });

  it("mit Passwort nur mit gültigem Zugangs-Cookie", async () => {
    const f = await sharedFile({ password: "sehr-geheim-1" });
    await expect404(await start(f.token, f.file.id));
    h.cookie = signShareAccess(f.share.id, "scrypt$falsch");
    await expect404(await start(f.token, f.file.id));
    const { passwordHash } = await prisma.publicShare.findUniqueOrThrow({ where: { id: f.share.id } });
    h.cookie = signShareAccess(f.share.id, passwordHash!);
    expect((await start(f.token, f.file.id)).status).toBe(303);
  });

  it("Ticket: abgelaufen, verändert, für eine fremde Datei oder als Cookie-Wert ungültig", async () => {
    const f = await sharedFile();
    const other = await f.add("andere.html", HTML);
    const good = signSharePreview(f.share.id, f.file.id);
    expect((await open(good)).status).toBe(200);
    await expect404(await open(signSharePreview(f.share.id, f.file.id, Date.now() - SHARE_PREVIEW_TTL_MS - 1)));
    await expect404(await open(good.replace(f.file.id, other.id)));
    await expect404(await open(`${good}x`));
    await expect404(await open("quatsch"));
    // Echt signiert, aber die Freigabe zeigt diese Datei nicht.
    await expect404(await open(signSharePreview(f.share.id, other.id)));
    await expect404(await open(signShareAccess(f.share.id, "")));
  });

  it("Topic: nur HTML-Dateien des Topics bis 5 MB; außerhalb, SVG und zu Großes 404", async () => {
    const f = await fixture();
    const share = await createPublicShare(f.owner.actor, { kind: "TOPIC", targetId: f.project.topics[0].id, validity: "7" });
    const token = share.path.slice("/s/".length);
    expect((await start(token, f.file.id)).status).toBe(303);
    await expect404(await start(token, (await f.add("fremd.html", HTML, f.project.topics[1].id)).id));
    await expect404(await start(token, (await f.add("bild.svg", "<svg/>")).id));
    await expect404(await start(token, (await f.add("gross.html", Buffer.alloc(HTML_PREVIEW_MAX_BYTES + 1, "a"))).id));
  });

});

describe("HTML-Vorschau: was die Seite anbietet", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("Knopf statt Rahmen; über 5 MB nur ein Hinweis", () => {
    const render = (src: string | null) => renderToStaticMarkup(createElement(HtmlPreview, { src, fileName: "a.html", limit: "5 MB" } as Parameters<typeof HtmlPreview>[0], "QUELLTEXT"));
    const ok = render("/api/files/a/vorschau");
    expect(ok).toContain(">Vorschau</button>");
    expect(ok).toContain("QUELLTEXT");
    expect(ok).not.toContain("<iframe");
    const big = render(null);
    expect(big).toContain("Zu groß für die Vorschau (höchstens 5 MB)");
    expect(big).toContain("QUELLTEXT");
    expect(big).not.toContain("<button");
  });

  it("nur für HTML und nur mit wirksamer Seiten-Richtlinie (CSP_MODE)", () => {
    vi.stubEnv("CSP_MODE", "");
    const at = (name: string, size = 10) => htmlPreviewOffer({ name, size });
    expect([at("a.html"), at("A.HTM"), at("a.html", HTML_PREVIEW_MAX_BYTES + 1), at("a.svg"), at("a.md")]).toEqual(["ok", "ok", "too-large", "none", "none"]);
    for (const mode of ["off", "report-only"]) {
      vi.stubEnv("CSP_MODE", mode);
      expect(at("a.html"), mode).toBe("none");
    }
  });
});
