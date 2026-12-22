import pg from "pg";
import { describe, expect, it, vi } from "vitest";

/**
 * Rechte je Seitendarstellung nur einmal laden (lib/access: React `cache` um
 * `listVisibleProjects` und `loadProjectContext`), ohne dass irgendwo ein
 * veralteter Stand entscheidet.
 *
 * Vitest lädt den Client-Build von React, dessen `cache` nichts merkt. Hier
 * steht deshalb ein `cache` mit derselben Regel wie im Server-Build, den
 * Next für Seiten nutzt: gemerkt wird nur innerhalb einer laufenden
 * Darstellung (React-Anfragekontext, hier `render`); außerhalb — so führt
 * Next Server Actions und Route-Handler aus, ebenso laufen MCP, Worker und
 * Git — ruft es die Funktion jedes Mal neu auf.
 */
const h = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- vi.hoisted läuft vor den Importen
  const { AsyncLocalStorage } = require("node:async_hooks") as typeof import("node:async_hooks");
  const als = new AsyncLocalStorage<Map<unknown, Map<string, unknown>>>();
  const ids = new WeakMap<object, number>();
  let next = 0;
  const keyOf = (args: unknown[]) =>
    args
      .map((a) => {
        if (typeof a !== "object" || a === null) return JSON.stringify(a);
        if (!ids.has(a)) ids.set(a, ++next);
        return `#${ids.get(a)}`;
      })
      .join("|");
  function cache<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
    return (...args: A) => {
      const store = als.getStore();
      if (!store) return fn(...args);
      let byArgs = store.get(fn);
      if (!byArgs) store.set(fn, (byArgs = new Map()));
      const key = keyOf(args);
      if (!byArgs.has(key)) byArgs.set(key, fn(...args));
      return byArgs.get(key) as R;
    };
  }
  return { als, cache, queries: { n: 0 } };
});

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), cache: h.cache }));

// Jede SQL-Anweisung zählen (Prisma spricht über `pg`).
const query = pg.Client.prototype.query;
Object.defineProperty(pg.Client.prototype, "query", {
  configurable: true,
  writable: true,
  value: function (this: pg.Client, ...args: unknown[]) {
    h.queries.n++;
    return (query as (...a: unknown[]) => unknown).apply(this, args);
  },
});

import { listVisibleProjects, loadProjectContext, readableWhere, requireContentRole, requireProjectView } from "@/lib/access";
import type { Actor } from "@/lib/access/types";
import { AccessDeniedError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { removeProjectMember, setProjectMember } from "@/lib/projects/service";
import { isPublicSharingEnabled } from "@/lib/shares/settings";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Eine Seitendarstellung: alles darin teilt sich die gemerkten Ergebnisse. */
function render<T>(fn: () => Promise<T>): Promise<T> {
  return h.als.run(new Map(), fn);
}

async function countQueries(fn: () => Promise<unknown>): Promise<number> {
  const before = h.queries.n;
  await fn();
  return h.queries.n - before;
}

const sees = async (actor: Actor, projectId: string) => (await listVisibleProjects(actor)).some((v) => v.project.id === projectId);

describe.skipIf(!hasTestDb)("lib/access: Rechte je Seitendarstellung gemerkt, nie veraltet", () => {
  it("in einer Darstellung laden Sichten und Projektkontext nur einmal", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["a"]);
    await render(async () => {
      expect(await countQueries(() => listVisibleProjects(actor))).toBeGreaterThan(0);
      // Zweiter Aufruf und alles, was darauf aufbaut, ohne Datenbank.
      expect(await countQueries(() => Promise.all([listVisibleProjects(actor), readableWhere(actor), sees(actor, project.id)]))).toBe(0);
      expect(await countQueries(() => requireProjectView(actor, project.id))).toBeGreaterThan(0);
      expect(await countQueries(() => requireContentRole(actor, { projectId: project.id, topicId: project.topics[0].id }, "EDITOR"))).toBe(0);
      // Die Liste ist je Aufruf eine eigene Kopie (Sortieren beim Aufrufer verändert nichts Gemerktes).
      const first = await listVisibleProjects(actor);
      first.reverse().length = 0;
      expect(await sees(actor, project.id)).toBe(true);
    });
  });

  it("gemerkt wird je Akteur-Objekt: ein API-Key mit Scopes teilt nichts mit der Sitzung", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const other = await makeProject(user.id);
    const key: Actor = { kind: "apiKey", userId: user.id, userRole: "USER", apiKeyId: "k", scopes: [{ projectId: project.id, access: "READ" }] };
    await render(async () => {
      expect(await sees(actor, other.id)).toBe(true);
      expect(await sees(key, other.id)).toBe(false);
      expect(await sees(key, project.id)).toBe(true);
    });
  });

  it("Server Action: nach einer Rechteänderung entscheidet sofort der neue Stand", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { user: member, actor: memberActor } = await makeUser();
    const project = await makeProject(owner.id, ["t"]);
    const place = { projectId: project.id, topicId: project.topics[0].id };

    // Wie Next eine Action ausführt: außerhalb einer Darstellung, dasselbe Akteur-Objekt durchgehend.
    await setProjectMember(ownerActor, project.id, member.id, "EDITOR");
    await expect(requireContentRole(memberActor, place, "EDITOR")).resolves.toBe("EDITOR");
    expect(await sees(memberActor, project.id)).toBe(true);

    await setProjectMember(ownerActor, project.id, member.id, "VIEWER");
    await expect(requireContentRole(memberActor, place, "EDITOR")).rejects.toBeInstanceOf(AccessDeniedError);

    await removeProjectMember(ownerActor, project.id, member.id);
    expect(await sees(memberActor, project.id)).toBe(false);
    await expect(requireContentRole(memberActor, place, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);
    await expect(requireProjectView(memberActor, project.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await readableWhere(memberActor)).OR[0]).toMatchObject({ projectId: { in: [] } });
  });

  it("die Darstellung nach der Action sieht den neuen Stand; Transaktionen werden nie gemerkt", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { user: member, actor: memberActor } = await makeUser();
    const project = await makeProject(owner.id);
    await setProjectMember(ownerActor, project.id, member.id, "VIEWER");
    expect(await render(() => sees(memberActor, project.id))).toBe(true);

    await removeProjectMember(ownerActor, project.id, member.id);
    expect(await render(() => sees(memberActor, project.id))).toBe(false);

    await render(async () => {
      expect((await loadProjectContext(memberActor, project.id))?.ctx.projectRole).toBeNull();
      await prisma.$transaction(async (tx) => {
        await tx.projectMember.create({ data: { projectId: project.id, userId: member.id, role: "EDITOR" } });
        expect((await loadProjectContext(memberActor, project.id, tx))?.ctx.projectRole).toBe("EDITOR");
        throw new Error("zurückrollen");
      }).catch((err: unknown) => {
        if (!(err instanceof Error && err.message === "zurückrollen")) throw err;
      });
    });
  });
});

describe.skipIf(!hasTestDb)("Schalter „Öffentliche Teilen-Links“ je Seitendarstellung gemerkt", () => {
  // Schaltet bewusst nichts um: Der Schalter gilt für die ganze Test-Datenbank.
  it("in einer Darstellung einmal gelesen, außerhalb und in Transaktionen jedes Mal", async () => {
    await render(async () => {
      const first = await isPublicSharingEnabled();
      expect(await countQueries(() => isPublicSharingEnabled())).toBe(0);
      expect(await isPublicSharingEnabled()).toBe(first);
      await prisma.$transaction(async (tx) => {
        expect(await countQueries(() => isPublicSharingEnabled(tx))).toBeGreaterThan(0);
      });
    });
    expect(await countQueries(() => isPublicSharingEnabled())).toBeGreaterThan(0);
    expect(await countQueries(() => isPublicSharingEnabled())).toBeGreaterThan(0);
  });
});
