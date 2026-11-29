import { notFound, redirect } from "next/navigation";

import { requirePageActor } from "@/lib/auth/session";
import { REFERENCE_SEGMENT, type ReferenceType } from "@/lib/content/reference-parse";
import { referenceTarget } from "@/lib/content/references";

const BY_SEGMENT = new Map(Object.entries(REFERENCE_SEGMENT).map(([type, seg]) => [seg, type as ReferenceType]));

/**
 * Stabile Verweise aus Notizen: /verweis/<notiz|datei|link|grafik>/<id>.
 * Leitet auf die aktuelle Detailseite um — der Verweis überlebt so
 * Umbenennen und Verschieben (auch in ein anderes Topic). Was der Nutzer
 * nicht lesen darf oder was es nicht mehr gibt, ergibt die normale 404-Seite
 * (lib/content/references.ts → readableWhere); nichts verrät einen Titel.
 */
export default async function ReferencePage({ params }: { params: Promise<{ art: string; id: string }> }) {
  const actor = await requirePageActor();
  const { art, id } = await params;
  const type = BY_SEGMENT.get(art);
  if (!type || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) notFound();
  const href = await referenceTarget(actor, { type, id });
  if (!href) notFound();
  redirect(href);
}