/**
 * Bleibende Meldung nach dem Verschieben einer Notiz: Anhänge, die nicht
 * mitgewandert sind, mit Grund — das Gegenstück zu `MoveFailures` beim
 * Sammel-Verschieben. Steht auf der Seite am neuen Ort, bis jemand sie
 * schließt oder die Anhänge nachgezogen sind.
 */
import Link from "next/link";

import type { Actor } from "@/lib/access";
import type { Place } from "@/lib/content/move";
import { leftAttachments } from "@/lib/content/move-many";
import { LEFT_ATTACHMENT_TEXT } from "@/lib/content/move-text";

export async function LeftAttachmentsNotice({ actor, note, ids, closeHref }: { actor: Actor; note: Place & { id: string }; ids: string[]; closeHref: string }) {
  const left = await leftAttachments(actor, note, ids);
  if (left.length === 0) return null;
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100" role="status" data-testid="left-attachments">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-medium">{left.length === 1 ? "Notiz verschoben, ein Anhang blieb am alten Ort:" : `Notiz verschoben, ${left.length} Anhänge blieben am alten Ort:`}</p>
        <Link href={closeHref} replace scroll={false} className="-my-2 -mr-2 inline-flex min-h-11 shrink-0 items-center rounded-md px-2 underline">
          Schließen
        </Link>
      </div>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
        {left.map((a) => (
          <li key={a.id} className="[overflow-wrap:anywhere]">
            <Link href={a.href} className="font-medium underline">
              {a.name}
            </Link>{" "}
            — {LEFT_ATTACHMENT_TEXT[a.why]}
          </li>
        ))}
      </ul>
      <p className="mt-1">Wer nur den neuen Ort lesen darf, sieht {left.length === 1 ? "ihn" : "sie"} in der Notiz nicht.</p>
    </div>
  );
}
