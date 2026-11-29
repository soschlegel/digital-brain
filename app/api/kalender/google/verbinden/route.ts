/**
 * Google-Konto für den Kalender verbinden: leitet zur Zustimmungsseite von
 * Google weiter (eigener OAuth-Ablauf mit PKCE und `state`, getrennt von der
 * Anmeldung). Eine Navigation, kein Abruf durch den Server.
 */
import { NextResponse } from "next/server";

import { getSessionActor } from "@/lib/auth/session";
import { startGoogleConnect } from "@/lib/calendar/google/service";
import { relativeRedirect } from "@/lib/http/relative-redirect";

export const dynamic = "force-dynamic";

export async function GET() {
  const actor = await getSessionActor();
  if (!actor) return relativeRedirect("/login?ziel=%2Feinstellungen%2Fkalender");
  try {
    const url = await startGoogleConnect(actor);
    return new NextResponse(null, { status: 303, headers: { Location: url, "Cache-Control": "no-store" } });
  } catch {
    return relativeRedirect("/einstellungen/kalender?fehler=unbekannt", 303);
  }
}
