import { redirect } from "next/navigation";

import { canAdministrate } from "@/lib/access/rules";
import type { Actor } from "@/lib/access/types";
import { AccessDeniedError, UnauthenticatedError } from "@/lib/errors";

import { auth } from "./auth";

/** Akteur der aktuellen Web-Sitzung oder null (gesperrte Nutzer gelten als abgemeldet). */
export async function getSessionActor(): Promise<Actor | null> {
  const session = await auth();
  const u = session?.user;
  if (!u?.id || u.status === "BLOCKED") return null;
  return { kind: "session", userId: u.id, userRole: u.role };
}

/** Für Seiten: Akteur oder Weiterleitung zur Anmeldung. */
export async function requirePageActor(): Promise<Actor> {
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  return actor;
}

/** Für Seiten der Verwaltung. */
export async function requireAdminPage(): Promise<Actor> {
  const actor = await requirePageActor();
  if (!canAdministrate(actor)) redirect("/projekte");
  return actor;
}

/** Für Server Actions und Route-Handler: wirft statt umzuleiten. */
export async function requireActor(): Promise<Actor> {
  const actor = await getSessionActor();
  if (!actor) throw new UnauthenticatedError();
  return actor;
}

export async function requireAdmin(): Promise<Actor> {
  const actor = await requireActor();
  if (!canAdministrate(actor)) throw new AccessDeniedError();
  return actor;
}
