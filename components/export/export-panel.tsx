"use client";

import { useState } from "react";

import { HelpLink } from "@/components/HelpLink";
import { DownloadIcon } from "@/components/shell/icons";
import { Row, RowIcon } from "@/components/ui/rows";

type Counts = { notes: number; files: number; bookmarks: number; diagrams: number; tasks: number; repos: number; topics: number };
type Summary = {
  scope: "project" | "topic";
  fileName: string;
  counts: Counts;
  estimatedSize: string;
  rootOmitted: boolean;
  problem: string | null;
};

/**
 * Abschnitt „Exportieren“ auf der Übersicht eines Projekts bzw. Topics
 * (docs/komponenten/export.md): erst eine kurze Übersicht (Zahlen, Größe,
 * was fehlt), dann der Download als gewöhnlicher Link — der Browser lädt
 * das gestreamte ZIP selbst herunter (kein Puffern im Seitenspeicher).
 */
export function ExportPanel({ projectId, topicId, kind }: { projectId: string; topicId?: string; kind: "Projekt" | "Topic" }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const query = new URLSearchParams({ projectId, ...(topicId ? { topicId } : {}) }).toString();

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/export/vorschau?${query}`, { cache: "no-store" });
      const body = (await res.json().catch(() => ({}))) as Partial<Summary> & { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Übersicht konnte nicht geladen werden.");
      setSummary(body as Summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Übersicht konnte nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }

  const c = summary?.counts;
  // Eine Zeile der Liste „Export und Sicherung“ (Projekt-/Topic-Übersicht); die Übersicht klappt darunter auf.
  return (
    <Row
      testId="export-section"
      icon={
        <RowIcon>
          <DownloadIcon size={18} />
        </RowIcon>
      }
      title={
        <span className="flex items-center gap-2">
          <span>Als ZIP exportieren</span>
          <HelpLink to="export" compact label="Hilfe zum Export" />
        </span>
      }
      sub={
        kind === "Projekt"
          ? "Projekt mit allen Topics, die du lesen darfst: Notizen als Markdown, Dateien im Original, Links, Grafiken, Aufgaben."
          : "Das Topic: Notizen als Markdown, Dateien im Original, Links, Grafiken, Aufgaben."
      }
      aside={
        !summary && (
          <button type="button" className="btn max-md:min-h-11" onClick={load} disabled={loading} data-testid="export-summary-button">
            {loading ? "Lade Übersicht …" : "Exportieren …"}
          </button>
        )
      }
      below={(error || summary) && details()}
    />
  );

  function details() {
    return (
      <>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      {summary && c && (
        <div className="flex flex-col gap-3" data-testid="export-summary">
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
            <li data-testid="export-count-notes">{c.notes} Notizen</li>
            <li data-testid="export-count-files">{c.files} Dateien</li>
            <li data-testid="export-count-bookmarks">{c.bookmarks} Links</li>
            <li data-testid="export-count-diagrams">{c.diagrams} Grafiken</li>
            <li>{c.tasks} Aufgaben</li>
            <li>{c.repos} Repos (nur Adressen)</li>
            {summary.scope === "project" && <li data-testid="export-count-topics">{c.topics} Topics</li>}
          </ul>
          <p className="text-sm">
            Ungefähre Größe: <strong data-testid="export-size">{summary.estimatedSize}</strong>
          </p>
          <p className="muted text-sm">
            Nicht enthalten: ältere Versionen, die Git-Repositories selbst (nur ihre Clone-Adressen), abgerufener Text von Webseiten, Mitglieder und Rechte.
            {summary.scope === "project" && " Topics, die du nicht lesen darfst, fehlen."}
            {summary.rootOmitted && " Inhalte direkt am Projekt fehlen, weil du nur einzelne Topics lesen darfst."}
          </p>
          {summary.problem ? (
            <p role="alert" className="rounded border border-danger/30 bg-danger/5 p-2 text-sm" data-testid="export-problem">
              {summary.problem}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <a className="btn btn-primary max-md:min-h-11" href={`/api/export?${query}`} download={summary.fileName} data-testid="export-download">
                Als ZIP herunterladen
              </a>
              <button type="button" className="btn max-md:min-h-11" onClick={() => setSummary(null)}>
                Abbrechen
              </button>
            </div>
          )}
          <p className="muted text-xs break-all">{summary.fileName}</p>
        </div>
      )}
      </>
    );
  }
}
