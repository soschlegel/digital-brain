import { notFound, redirect } from "next/navigation";

import { requirePageActor } from "@/lib/auth/session";
import { isPublicSharingEnabled } from "@/lib/shares/settings";

/**
 * Frühere Adresse „Einstellungen → Geteilte Links“: Die Liste steht seit dem
 * 15.12.2026 als eigener Menüpunkt unter /freigaben. Ausgeschaltet bleibt es
 * bei 404 (die Funktion ist dann unsichtbar).
 */
export default async function SharedLinksRedirect() {
  await requirePageActor();
  if (!(await isPublicSharingEnabled())) notFound();
  redirect("/freigaben");
}
