/**
 * Sammelprüfungen der öffentlichen Teilen-Links (Regel 8, lib/access):
 * `stillEntitledPublicShareIds` muss für jede Zeile genau dasselbe ergeben
 * wie die Einzelprüfung `publicShareStillEntitled`, und
 * `manageablePublicShares` dasselbe wie `filterManageablePublicShares` plus
 * `filterPublicSharesWithVisibleAddress`. Abgedeckt: Ersteller mit Recht,
 * Recht verloren (nur noch Leser), gesperrt, nur Topic-Recht (eigenes und
 * fremdes Topic), privates Projekt (Eigentümer ja, Mitglied nein), Admin
 * (offen ja, privat nein), unbekannter Ersteller bzw. unbekanntes Projekt.
 */
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  filterManageablePublicShares,
  filterPublicSharesWithVisibleAddress,
  manageablePublicShares,
  publicShareStillEntitled,
  stillEntitledPublicShareIds,
  type Actor,
} from "@/lib/access";
import type { PublicShareKind } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

type Ref = { id: string; kind: PublicShareKind; createdById: string; projectId: string; topicId: string | null };

/** Zeile direkt in der Datenbank (ohne Rechteprüfung beim Anlegen — geprüft wird hier nur die Bewertung). */
async function share(createdById: string, projectId: string, topicId: string | null): Promise<Ref> {
  const note = await prisma.note.create({ data: { projectId, topicId, title: "geteilt" }, select: { id: true } });
  return prisma.publicShare.create({
    data: { kind: "NOTE", noteId: note.id, projectId, topicId, createdById, tokenHash: randomUUID() },
    select: { id: true, kind: true, createdById: true, projectId: true, topicId: true },
  });
}

/** Dasselbe für ein ganzes Topic (Art TOPIC, verlangt MANAGER). */
async function shareTopic(createdById: string, projectId: string, topicId: string): Promise<Ref> {
  return prisma.publicShare.create({
    data: { kind: "TOPIC", projectId, topicId, createdById, tokenHash: randomUUID() },
    select: { id: true, kind: true, createdById: true, projectId: true, topicId: true },
  });
}

describe.skipIf(!hasTestDb)("Teilen-Links: Sammelprüfung wie Einzelprüfung", () => {
  it("noch berechtigt: gleiches Ergebnis wie publicShareStillEntitled je Zeile", async () => {
    const owner = await makeUser();
    const editor = await makeUser();
    const demoted = await makeUser();
    const blocked = await makeUser();
    const topicOnly = await makeUser();
    const admin = await makeUser("ADMIN");
    const project = await makeProject(owner.user.id, ["alpha", "beta"]);
    const [alpha, beta] = project.topics;
    for (const u of [editor, demoted, blocked]) await prisma.projectMember.create({ data: { projectId: project.id, userId: u.user.id, role: "EDITOR" } });
    await prisma.topicMember.create({ data: { topicId: alpha.id, userId: topicOnly.user.id, role: "EDITOR" } });

    const privOwner = await makeUser();
    const priv = await makeProject(privOwner.user.id, ["intern"]);
    await prisma.project.update({ where: { id: priv.id }, data: { isPrivate: true } });
    await prisma.projectMember.create({ data: { projectId: priv.id, userId: editor.user.id, role: "EDITOR" } });

    const rows = [
      await share(owner.user.id, project.id, null),
      await share(editor.user.id, project.id, alpha.id),
      await share(editor.user.id, project.id, beta.id),
      await share(demoted.user.id, project.id, alpha.id),
      await share(blocked.user.id, project.id, null),
      await share(topicOnly.user.id, project.id, alpha.id),
      await share(topicOnly.user.id, project.id, beta.id),
      await share(admin.user.id, project.id, null),
      await share(privOwner.user.id, priv.id, priv.topics[0].id),
      await share(editor.user.id, priv.id, null),
      await share(admin.user.id, priv.id, null),
      // Ganzes Topic: Eigentümer ja, Editor nein.
      await shareTopic(owner.user.id, project.id, alpha.id),
      await shareTopic(editor.user.id, project.id, alpha.id),
    ];
    // Recht verloren und gesperrt NACH dem Anlegen.
    await prisma.projectMember.update({ where: { projectId_userId: { projectId: project.id, userId: demoted.user.id } }, data: { role: "VIEWER" } });
    await prisma.user.update({ where: { id: blocked.user.id }, data: { status: "BLOCKED" } });
    // Ersteller gelöscht bzw. Projekt weg: nur als Verweis (die Zeilen verschwänden per Kaskade).
    const refs: Ref[] = [
      ...rows,
      { id: "geist-1", kind: "NOTE", createdById: "gibt-es-nicht", projectId: project.id, topicId: null },
      { id: "geist-2", kind: "NOTE", createdById: owner.user.id, projectId: "gibt-es-nicht", topicId: null },
    ];

    const single = await Promise.all(refs.map((r) => publicShareStillEntitled(r)));
    const batch = await stillEntitledPublicShareIds(refs);
    expect(refs.map((r) => batch.has(r.id))).toEqual(single);
    // Und inhaltlich die erwarteten Antworten (Reihenfolge wie `refs`).
    expect(single).toEqual([true, true, true, false, false, true, false, true, true, false, false, true, false, false, false]);
    expect(await stillEntitledPublicShareIds([])).toEqual(new Set());
  });

  it("verwalten und Adresse: Sammelprüfung wie die beiden Einzelfilter", async () => {
    const owner = await makeUser();
    const editor = await makeUser();
    const viewer = await makeUser();
    const project = await makeProject(owner.user.id, ["alpha"]);
    const other = await makeProject(owner.user.id);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: editor.user.id, role: "EDITOR" } });
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const rows = [
      await share(editor.user.id, project.id, null),
      await share(owner.user.id, project.id, project.topics[0].id),
      await share(viewer.user.id, project.id, null),
      await share(owner.user.id, other.id, null),
    ];
    const apiKey: Actor = { kind: "apiKey", userId: owner.user.id, userRole: "USER", apiKeyId: "k", scopes: [] } as unknown as Actor;
    for (const actor of [owner.actor, editor.actor, viewer.actor, apiKey]) {
      const { manageable, addressIds } = await manageablePublicShares(actor, rows);
      expect(manageable.map((r) => r.id)).toEqual((await filterManageablePublicShares(actor, rows)).map((r) => r.id));
      expect([...addressIds].sort()).toEqual((await filterPublicSharesWithVisibleAddress(actor, manageable)).map((r) => r.id).sort());
    }
    // Stichproben: Eigentümer verwaltet alles im Projekt, sieht aber nur eigene Adressen.
    const own = await manageablePublicShares(owner.actor, rows);
    expect(own.manageable.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect([...own.addressIds].sort()).toEqual([rows[1].id, rows[3].id].sort());
  });
});
