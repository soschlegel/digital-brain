import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import type { Actor } from "@/lib/access";
import { startPrefsOfRender } from "@/lib/preferences/service";
import { findSimilar, type SimilarItem, type SimilarSourceType } from "@/lib/rag/similar";

export const SIMILAR_KIND_LABEL: Record<SimilarSourceType, string> = { NOTE: "Notiz", FILE: "Datei", BOOKMARK: "Link", DIAGRAM: "Grafik" };
const KIND_ICON: Record<SimilarSourceType, string> = { NOTE: "📝", FILE: "📄", BOOKMARK: "🔗", DIAGRAM: "📊" };

function mark(item: SimilarItem): string | null {
  return item.archived ? "archiviert" : item.hidden ? "ausgeblendet" : null;
}

/**
 * „Ähnliches“ auf den Detailseiten: höchstens drei Einträge, die dem
 * geöffneten sehr ähnlich sind (lib/rag/similar.ts — gespeicherte Vektoren,
 * Rechtefilter im SQL). Erscheint nur, wenn es etwas gibt; solange die
 * Quelle noch nicht durchsuchbar ist, nichts (die Seite lädt sich danach
 * selbst neu). Die Seite bettet ihn in `<Suspense>` ein, damit er sie nicht
 * aufhält; ein Fehler hier darf die Seite nie kaputt machen.
 */
export async function Similar({ actor, type, id }: { actor: Actor; type: SimilarSourceType; id: string }) {
  let items: SimilarItem[];
  try {
    // Persönlich abgeschaltet (Einstellungen → Darstellung): gar nicht erst suchen.
    if (!(await startPrefsOfRender(actor.userId)).similarShown) return null;
    const res = await findSimilar(actor, { type, id });
    items = res.items;
  } catch (err) {
    console.error("[aehnliches]", err instanceof Error ? err.message : err);
    return null;
  }
  return items.length === 0 ? null : <SimilarSection items={items} />;
}

/**
 * Der Abschnitt selbst — bewusst ohne `id`: Beim Einstreamen steht er kurz
 * zweimal im Dokument (versteckt angeliefert, dann an seinem Platz), eine id
 * wäre so lange doppelt. Der Name kommt deshalb aus `aria-label`.
 */
export function SimilarSection({ items }: { items: SimilarItem[] }) {
  return (
    <section className="flex flex-col gap-2" data-testid="similar" aria-label="Ähnliches">
      <h3 className="flex items-center gap-2 font-semibold">
        Ähnliches
        <HelpLink to="aehnliches" compact />
      </h3>
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-sm">
        {items.map((it) => (
          <li key={`${it.sourceType}:${it.sourceId}`} className="flex min-w-0 flex-col px-3 py-2" data-testid="similar-item">
            <span className="flex min-w-0 items-baseline gap-2">
              <span aria-hidden>{KIND_ICON[it.sourceType]}</span>
              <Link href={it.href} className="link min-w-0 font-medium [overflow-wrap:anywhere]" data-testid="similar-link">
                {it.title}
              </Link>
            </span>
            <span className="pl-6 text-xs text-muted [overflow-wrap:anywhere]">
              {SIMILAR_KIND_LABEL[it.sourceType]}
              {it.place ? ` · ${it.place}` : ""}
              {mark(it) ? ` · ${mark(it)}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
