import { randomUUID } from "node:crypto";

import type { UserRole } from "@/lib/generated/prisma/client";

import type { Actor } from "@/lib/access/types";
import { prisma } from "@/lib/prisma";

/** DB-Tests nur mit Testdatenbank (siehe vitest.config.ts). */
export const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

export async function makeUser(role: UserRole = "USER") {
  const email = `u-${randomUUID()}@test.invalid`;
  const user = await prisma.user.create({ data: { email, role, status: "ACTIVE" } });
  const actor: Actor = { kind: "session", userId: user.id, userRole: role };
  return { user, actor };
}

export async function makeProject(ownerId: string, topics: string[] = []) {
  const slug = `p-${randomUUID().slice(0, 8)}`;
  return prisma.project.create({
    data: {
      slug,
      name: slug,
      ownerId,
      topics: { create: topics.map((t) => ({ slug: t, name: t })) },
    },
    include: { topics: { orderBy: { slug: "asc" } } },
  });
}
