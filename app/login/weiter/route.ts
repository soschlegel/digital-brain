/**
 * Weiche nach der Anmeldung (OAuth-Rückkehr und Dev-Login): Erst jetzt ist
 * bekannt, ob die Sitzung noch den zweiten Faktor braucht. Das Ziel
 * (`?ziel=`, nur interne Pfade — lib/auth/redirect.ts) reist durch die
 * MFA-Seiten mit; ohne Sitzung zurück zur Anmeldung.
 */
import type { NextRequest } from "next/server";

import { safeInternalPath } from "@/lib/auth/redirect";
import { relativeRedirect } from "@/lib/http/relative-redirect";
import { getSessionState, pathForGate } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const target = safeInternalPath(req.nextUrl.searchParams.get("ziel"));
  const state = await getSessionState();
  let path: string;
  if (!state) {
    path = target === "/" ? "/login" : `/login?callbackUrl=${encodeURIComponent(target)}`;
  } else {
    path = pathForGate(state.gate, target);
  }
  return relativeRedirect(path, 303);
}
