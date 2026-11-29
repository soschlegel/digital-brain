/** Hilfen der Export-Routen (Eingabe aus der Adresse, Herkunft). */
import { AccessDeniedError } from "@/lib/errors";

import { exportInputSchema, type ExportInput } from "./service";

/** projectId/topicId aus der Abfrage, mit zod geprüft. */
export function exportInputFromUrl(url: URL): ExportInput {
  return exportInputSchema.parse({
    projectId: url.searchParams.get("projectId") ?? "",
    topicId: url.searchParams.get("topicId") || null,
  });
}

/**
 * Ein Export ist teuer und steht im AuditLog: Fremde Seiten sollen ihn nicht
 * per Link oder eingebettetem Aufruf mit dem Cookie der Person auslösen.
 * Browser senden `Sec-Fetch-Site`; fehlt die Kopfzeile (ältere Clients),
 * gilt die Anfrage als gleiche Herkunft.
 */
export function rejectCrossSite(req: Request): void {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new AccessDeniedError("Export nur aus der App heraus.");
}
