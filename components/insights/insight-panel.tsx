/**
 * Erstauswertung ohne KI auf der Detailseite einer Datei bzw. eines Links:
 * Eckdaten, Stand der Texterkennung, hervorgehobene Beträge und IBANs und
 * erkannte Termine (Eintragen nur nach Bestätigung im Dialog, wie bei
 * Notizen). Alles stammt aus der Datei bzw. der fremden Seite und wird nur
 * als Text gezeigt. Kurzauszug und Stichworte stehen im Abschnitt
 * „Kurzfassung“ (SourceSummaryPanel).
 *
 * Wo am Ort eingeschaltet, ergänzen KI-Vorschläge (lib/llm/suggest.ts) die
 * Termine und schlagen Aufgaben vor; Scans und Fotos lassen sich mit dem
 * Bildmodell lesen (lib/llm/vision.ts, „Mit KI lesen“). Konnte die
 * Texterkennung keine Seite lesen, startet „Erneut lesen“ sie neu (lib/ocr/run.ts).
 */
import { readWithAiAction, retryOcrAction } from "@/app/(app)/projekte/llm-actions";
import { ActionForm } from "@/components/action-form";
import { AiDateRow, AiFootnote, AiTaskRow } from "@/components/llm/ai-suggestions";
import { CalendarDialog } from "@/components/calendar/calendar-dialog";
import { directWayFor } from "@/components/calendar/direct-way";
import { DismissButton } from "@/components/calendar/dismiss-button";
import { dialogEvent, markLabel, suggestionsSummary, whenLabel } from "@/components/calendar/note-dates";
import { HelpLink } from "@/components/HelpLink";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { Badge, badgeClass } from "@/components/ui/badge";
import type { Actor } from "@/lib/access";
import { sourceAbsoluteUrl, subjectOf } from "@/lib/calendar/source-entries";
import type { InsightFacts } from "@/lib/insights/service";
import { ANALYZE_MAX_CHARS } from "@/lib/insights/analyze";
import { getSourceInsight, type InsightView } from "@/lib/insights/view";
import { getAiSuggestions } from "@/lib/llm/suggest";

const MAX_DATES_SHOWN = 5;

const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const LANGUAGE: Record<string, string> = { de: "Deutsch", en: "Englisch", fr: "Französisch", es: "Spanisch", it: "Italienisch", nl: "Niederländisch" };

function day(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : dateFmt.format(d);
}

/** Eckdaten als Paare „Bezeichnung: Wert“ (leere fallen weg). */
export function factRows(f: InsightFacts): Array<[string, string]> {
  const rows: Array<[string, string | null | undefined]> = [
    ["Website", f.site],
    ["Titel", f.kind === "pdf" ? f.title : undefined],
    ["Autor", f.author],
    ["Seiten", f.pageCount ? String(f.pageCount) : undefined],
    ["Erstellt", day(f.created)],
    ["Veröffentlicht", day(f.published)],
    ["Sprache", f.language ? (LANGUAGE[f.language] ?? f.language.toUpperCase()) : undefined],
    ["Lesedauer", f.readingMinutes ? `etwa ${f.readingMinutes} ${f.readingMinutes === 1 ? "Minute" : "Minuten"}` : undefined],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}

/** Vorbelegung des Dialogs: wie bei Notizen, Rücksprung zur Datei bzw. zum Link. */
function sourceEvent(s: Parameters<typeof dialogEvent>[0], url: string, sourceType: "FILE" | "BOOKMARK") {
  const ev = dialogEvent(s, "");
  const back = url ? `${sourceType === "FILE" ? "Datei" : "Link"}: ${url}` : null;
  return { ...ev, description: [ev.description || null, back].filter(Boolean).join("\n\n") };
}

type ReadState = Pick<InsightView, "ocr" | "facts" | "vision" | "imageProblem">;

/** Stand des Lesens (Texterkennung, Bildmodell). Beide Meldungen stehen nebeneinander, keine verdeckt die andere. */
export function ocrLine(v: ReadState): string | null {
  if (!v.vision?.pending) return readLine(v);
  if (!v.vision.waiting) return "Das Bildmodell liest die Datei …";
  // Das Warten kann Tage dauern: Was schon gelesen ist, bleibt so lange sichtbar.
  const sofar = v.ocr && v.ocr.state !== "PENDING" ? ` ${readLine(v)}` : "";
  return `Wartet, bis der KI-Endpunkt wieder erreichbar ist — dann liest das Bildmodell die Datei.${sofar}`;
}

function readLine(v: ReadState): string | null {
  const o = v.ocr;
  const ai = v.vision?.message ? ` Bildmodell: ${v.vision.message}` : "";
  if (!o) {
    if (v.imageProblem) return v.imageProblem;
    if (v.facts.scan) return `Gescannt, ohne Textebene — noch kein erkannter Text (Texterkennung wartet, ist ausgeschaltet oder nicht verfügbar).${ai}`;
    const n = v.facts.skippedPages;
    return n ? `${n === 1 ? "1 Seite ohne Text wurde" : `${n} Seiten ohne Text wurden`} nicht gelesen (eingescannt oder leer).` : null;
  }
  if (o.state === "PENDING") return "Texterkennung läuft …";
  const pages = `${o.pagesDone} ${o.pagesDone === 1 ? "Seite" : "Seiten"}`;
  // Die Meldungen enden meist selbst mit einem Punkt; die Zeile setzt ihren eigenen.
  const note = o.message ? ` — ${o.message.replace(/\.$/, "")}` : "";
  if (o.engine === "LLM" && o.found) return `Text per KI gelesen (Bildmodell ${o.endpointName ?? "unbekannt"}${o.model ? `, Modell ${o.model}` : ""}; ${pages})${note}. Kann Lesefehler enthalten.${o.ocrMessage ? ` Texterkennung davor: ${o.ocrMessage}` : ""}`;
  if (o.state === "FAILED") return `Texterkennung fehlgeschlagen${o.message ? `: ${o.message}` : "."}${ai}`;
  if (!o.found) return `Texterkennung: kein Text erkannt.${o.message ? ` ${o.message}` : ""}${ai}`;
  return `Text per Texterkennung gelesen (${pages}, regelbasiert ohne KI)${note}.${ai}`;
}

export async function SourceInsightPanel({ actor, sourceType, sourceId }: { actor: Actor; sourceType: "FILE" | "BOOKMARK"; sourceId: string }) {
  // Auch ausgeblendete Regel-Termine holen: Ein KI-Vorschlag für denselben Tag soll nicht wieder auftauchen.
  const v = await getSourceInsight(actor, sourceType, sourceId, { includeDismissed: true });
  if (!v) return null;
  const ai = await getAiSuggestions(actor, sourceType, sourceId, { ruleDates: v.dates });
  const facts = factRows(v.facts);
  const ocr = ocrLine(v);
  const dates = v.dates.filter((d) => d.mark?.way !== "DISMISSED").slice(0, MAX_DATES_SHOWN);
  const aiDates = ai.dates.slice(0, Math.max(0, MAX_DATES_SHOWN - dates.length));
  const aiTasks = ai.tasks;
  const canReadWithAi = Boolean(v.vision?.available && !v.vision.pending && v.canEdit && ai.canEdit);
  if (facts.length === 0 && !ocr && v.amounts.length === 0 && v.ibans.length === 0 && dates.length === 0 && aiDates.length === 0 && aiTasks.length === 0 && !canReadWithAi) return null;
  const subject = subjectOf(sourceType, sourceId);
  const [url, direct] = dates.length || aiDates.length ? await Promise.all([sourceAbsoluteUrl(sourceType, sourceId), directWayFor(actor, v.place)]) : ["", null];

  return (
    <section className="card flex flex-col gap-3" data-testid="insight-panel" aria-labelledby="insight-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="insight-heading" className="font-semibold">
          Erstauswertung
        </h2>
        {/* Mit KI-Anteilen (gelesener Text, Vorschläge) nicht mehr „ohne KI“ — die Einträge sind einzeln gekennzeichnet. */}
        <Badge tone="outline" data-testid="insight-badge">
          {v.ocr?.engine === "LLM" || aiDates.length > 0 || aiTasks.length > 0 ? "regelbasiert, mit KI-Ergänzungen" : "ohne KI"}
        </Badge>
        <HelpLink to="erstauswertung" compact label="Was zeigt die Erstauswertung?" className="ml-auto" />
      </div>

      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm" data-testid="insight-facts">
          {facts.map(([k, val]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]" data-testid={`insight-fact-${k}`}>
                {val}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {v.facts.partial && (
        <p className="text-sm text-muted" data-testid="insight-partial">
          Langer Text: Kurzauszug, Termine, Beträge und IBANs stammen nur aus den ersten {ANALYZE_MAX_CHARS.toLocaleString("de-DE")} Zeichen.
        </p>
      )}

      {ocr && (
        <p className="text-sm text-muted" data-testid="insight-ocr" data-state={v.vision?.pending ? "PENDING" : (v.ocr?.state ?? "NONE")} data-engine={v.ocr?.engine ?? "NONE"}>
          {ocr} <HelpLink to={v.ocr?.engine === "LLM" ? "kiBilder" : "texterkennung"} compact label="Wie funktioniert die Texterkennung?" />
        </p>
      )}
      {v.ocrRetry && (
        <ActionForm action={retryOcrAction.bind(null, sourceId)} submitLabel="Erneut lesen" submitClassName="btn self-start" resetOnSuccess={false}>
          <p className="text-xs text-muted">Die Texterkennung auf dem Server versucht es mit derselben Datei noch einmal, ohne KI.</p>
        </ActionForm>
      )}
      {canReadWithAi && (
        <ActionForm action={readWithAiAction.bind(null, sourceId)} submitLabel={v.ocr?.engine === "LLM" ? "Erneut mit KI lesen" : "Mit KI lesen"} submitClassName="btn self-start" resetOnSuccess={false}>
          <p className="text-xs text-muted">
            Das Bildmodell des KI-Endpunkts liest die Seiten neu (Seitenbilder gehen an den Endpunkt dieses Ortes). <HelpLink to="kiBilder" compact label="Scans und Fotos mit KI lesen" />
          </p>
        </ActionForm>
      )}

      {(v.amounts.length > 0 || v.ibans.length > 0) && (
        <div className="flex flex-col gap-2 text-sm">
          {v.amounts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" data-testid="insight-amounts">
              <span className="text-muted">Beträge:</span>
              {v.amounts.map((a) => (
                <mark key={`${a.currency}-${a.value}`} className={badgeClass({ tone: "accent" })} data-testid="insight-amount">
                  {a.text}
                </mark>
              ))}
            </div>
          )}
          {v.ibans.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" data-testid="insight-ibans">
              <span className="text-muted">IBAN:</span>
              {v.ibans.map((i) => (
                <mark key={i} className={`${badgeClass({ tone: "accent" })} font-mono`} data-testid="insight-iban">
                  {i}
                </mark>
              ))}
            </div>
          )}
        </div>
      )}

      {(dates.length > 0 || aiDates.length > 0 || aiTasks.length > 0) && (
        <details className="group rounded-lg border border-line bg-bg px-4 py-2 text-sm" aria-label="Erkannte Termine" data-testid="insight-dates">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-muted hover:text-ink sm:min-h-0 [&::-webkit-details-marker]:hidden" data-testid="insight-dates-summary">
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" className="shrink-0 transition-transform group-open:rotate-90">
              <path d="m8 5 5 5-5 5" />
            </svg>
            <span>{suggestionsSummary([...dates, ...aiDates], aiTasks.length)}</span>
          </summary>
          <ul className="mt-1 flex flex-col divide-y divide-line border-t border-line">
            {dates.map((s) => (
              <li key={s.key} className="flex flex-col gap-1 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3" data-testid="insight-date">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="text-muted">{s.deadline ? "Frist erkannt" : "Termin erkannt"}: </span>
                  <span className="font-medium" data-testid="insight-date-when">
                    {whenLabel(s)}
                  </span>
                  {" · "}
                  <span>{s.title}</span>
                </span>
                <span className="flex items-center gap-2">
                  {s.mark && (
                    <span className="text-xs text-muted" data-testid="insight-date-mark">
                      {s.mark.eventUrl ? (
                        <a href={s.mark.eventUrl} target="_blank" rel="noopener noreferrer" className="link">
                          {markLabel(s.mark)} ↗
                        </a>
                      ) : (
                        markLabel(s.mark)
                      )}
                    </span>
                  )}
                  <CalendarDialog
                    subject={subject}
                    suggestionKey={s.key}
                    initial={sourceEvent(s, url, sourceType)}
                    direct={direct ? direct(subject, s.key) : null}
                    canDismiss={v.canEdit && !s.mark}
                    buttonLabel={s.mark ? "Erneut" : "In den Kalender"}
                    buttonClassName={s.mark ? "link text-xs" : "btn"}
                  />
                  {!s.mark && v.canEdit && <DismissButton subject={subject} suggestionKey={s.key} />}
                </span>
              </li>
            ))}
            {aiDates.map((d) => (
              <AiDateRow
                key={d.key}
                d={d}
                subject={subject}
                backLine={url ? `${sourceType === "FILE" ? "Datei" : "Link"}: ${url}` : null}
                direct={direct ? direct(subject, d.key) : null}
                canEdit={v.canEdit && ai.canEdit}
                testId="insight-date"
              />
            ))}
            {aiTasks.map((t) => (
              <AiTaskRow key={t.key} t={t} sourceType={sourceType} sourceId={sourceId} canEdit={ai.canEdit} />
            ))}
          </ul>
          <AiFootnote ai={{ ...ai, dates: aiDates }} />
        </details>
      )}
      <AutoRefresh active={v.ocr?.state === "PENDING" || Boolean(v.vision?.pending)} intervalMs={5000} />
    </section>
  );
}
