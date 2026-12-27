/** Eingabe der Export-Routen aus der Adresse. */
import { exportInputSchema, type ExportInput } from "./service";

/** projectId/topicId aus der Abfrage, mit zod geprüft. */
export function exportInputFromUrl(url: URL): ExportInput {
  return exportInputSchema.parse({
    projectId: url.searchParams.get("projectId") ?? "",
    topicId: url.searchParams.get("topicId") || null,
  });
}
