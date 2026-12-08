/**
 * Automatisch erzeugte Kurzfassung und Stichworte einer Quelle (Notiz,
 * Datei, Link) auf deren Detailseite. Der Text stammt von einem Sprachmodell
 * oder aus der Erstauswertung ohne KI (lib/insights; KI hat Vorrang) und wird
 * deshalb nur als schlichter Text gezeigt (kein Markdown, kein HTML),
 * deutlich als „automatisch erzeugt“ bzw. „regelbasiert“ gekennzeichnet. Stichworte
 * führen zur Suche. Löschen und Neu erzeugen ab Bearbeitungsrecht.
 */
import Link from "next/link";

import { deleteSummaryAction, regenerateSummaryAction } from "@/app/(app)/projekte/llm-actions";
import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { formatDateTime } from "@/components/labels";
import type { Actor } from "@/lib/access";
import { getSourceSummary, type SummarySourceType } from "@/lib/llm/summary";

export async function SourceSummaryPanel({ actor, sourceType, sourceId }: { actor: Actor; sourceType: SummarySourceType; sourceId: string }) {
  const s = await getSourceSummary(actor, sourceType, sourceId);
  if (!s.summary && !s.pending && !s.available) return null;
  return (
    <section className="card flex flex-col gap-2" data-testid="llm-summary" data-state={s.summary ? "done" : s.pending ? "pending" : "none"}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Kurzfassung</h2>
        <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted" data-testid="llm-summary-badge">
          {s.origin === "RULES" ? "regelbasiert, ohne KI" : "automatisch erzeugt"}
        </span>
        <HelpLink to={s.origin === "RULES" ? "erstauswertung" : "kiKurzfassung"} compact label="Was ist die automatische Kurzfassung?" className="ml-auto" />
      </div>
      {s.summary ? (
        <>
          <p className="whitespace-pre-line text-sm" data-testid="llm-summary-text">
            {s.summary}
          </p>
          {s.keywords.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Stichworte" data-testid="llm-summary-keywords">
              {s.keywords.map((k) => (
                <li key={k}>
                  <Link href={`/suche?q=${encodeURIComponent(k)}`} className="inline-flex min-h-8 items-center rounded-full bg-bg px-2 text-xs text-accent-700 hover:underline max-md:min-h-11">
                    {k}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted" data-testid="llm-summary-origin">
            {s.origin === "RULES" ? "Regelbasiert aus dem Text gewonnen: erste aussagekräftige Sätze und häufige Begriffe" : `Erzeugt von ${s.endpointName ?? "unbekannt"}${s.model ? ` (Modell ${s.model})` : ""}`}, {formatDateTime(s.generatedAt)}. Kann Fehler enthalten.
          </p>
        </>
      ) : s.pending ? (
        <p className="text-sm text-muted" data-testid="llm-summary-pending">
          {s.waiting ? "Wartet, bis der KI-Endpunkt wieder erreichbar ist — wird dann nachgeholt." : "Wird erstellt …"}
        </p>
      ) : (
        <p className="text-sm text-muted">{s.error ? `Keine Kurzfassung: ${s.error}` : "Noch keine Kurzfassung — sie entsteht nach dem nächsten Speichern."}</p>
      )}
      {s.canEdit && (s.available || s.canDelete) && (
        <div className="flex flex-wrap gap-2">
          {s.available && !s.pending && (
            <ActionForm action={regenerateSummaryAction.bind(null, sourceType, sourceId)} submitLabel={s.summary ? "Neu erzeugen" : "Jetzt erzeugen"} submitClassName="btn" className="inline-flex">
              {null}
            </ActionForm>
          )}
          {s.canDelete && (
            <ActionForm action={deleteSummaryAction.bind(null, sourceType, sourceId)} submitLabel="Kurzfassung löschen" submitClassName="btn" className="inline-flex" confirm="Automatische Kurzfassung löschen?">
              {null}
            </ActionForm>
          )}
        </div>
      )}
      <AutoRefresh active={s.pending && !s.waiting} intervalMs={4000} />
    </section>
  );
}
