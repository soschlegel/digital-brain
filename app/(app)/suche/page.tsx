import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { listVisibleProjects } from "@/lib/access";
import { errorMessage } from "@/lib/action";
import { requirePageActor } from "@/lib/auth/session";
import { SearchAnswer } from "@/components/llm/search-answer";
import { PAGE_CONTENT_HEADING } from "@/lib/bookmarks/source";
import { effectiveLlmMany } from "@/lib/llm/placement";
import { endpointFor } from "@/lib/llm/rules";
import { isSummaryHeading } from "@/lib/llm/summary-index";
import { formatPosition, search, SOURCE_TYPES, type SearchHit } from "@/lib/rag/search";
import { listSources } from "@/lib/rag/sources";

export const metadata: Metadata = { title: "Suche" };

type Params = { q?: string; projekt?: string; topic?: string; typ?: string | string[] };

const TYPE_LABEL: Record<string, string> = { NOTE: "Notizen", FILE: "Dateien", DIAGRAM: "Grafiken", REPO: "Repos", BOOKMARK: "Links" };

/**
 * Suche über alles, was der Nutzer lesen darf (lib/rag/search.ts): nach
 * Bedeutung (Embeddings) und Wortlaut (Volltext). Formular per GET, damit
 * Treffer verlinkbar sind.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const actor = await requirePageActor();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const projects = await listVisibleProjects(actor);
  const available = listSources().map((s) => s.type);
  const typeOptions = SOURCE_TYPES.filter((t) => available.includes(t));
  const selectedTypes = (Array.isArray(sp.typ) ? sp.typ : sp.typ ? [sp.typ] : []).filter((t): t is (typeof SOURCE_TYPES)[number] =>
    (typeOptions as readonly string[]).includes(t),
  );

  // Topic-Auswahl als "projektId:topicId", damit ein Topic sein Projekt mitbringt.
  const [topicProject, topicId] = (sp.topic ?? "").split(":");
  const projectId = topicId ? topicProject : sp.projekt || undefined;

  let hits: SearchHit[] = [];
  let error: string | null = null;
  if (q) {
    try {
      hits = await search(actor, {
        query: q,
        projectId,
        topicId: topicId || undefined,
        sourceTypes: selectedTypes.length ? selectedTypes : undefined,
        limit: 20,
      });
    } catch (err) {
      const msg = errorMessage(err);
      if (msg === null) throw err;
      error = msg;
    }
  }

  // „Antwort erzeugen“ nur, wenn mindestens ein Treffer an einem Ort liegt,
  // an dem „Fragen beantworten“ eingeschaltet ist (lib/llm, Datenschutz-Zusage).
  const answerable = hits.length > 0 && [...(await effectiveLlmMany(hits)).values()].some((e) => endpointFor(e, "answers"));

  const names = new Map<string, string>();
  for (const v of projects) {
    names.set(v.project.id, v.project.name);
    for (const t of v.topics) names.set(t.id, t.name);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Suche</h1>
        <HelpLink to="suche" />
      </div>
      <form method="get" className="card flex flex-col gap-3" role="search">
        <div className="flex gap-2">
          <label htmlFor="search-q" className="sr-only">
            Suchanfrage
          </label>
          <input
            id="search-q"
            name="q"
            type="search"
            className="input"
            defaultValue={q}
            placeholder="Frage oder Stichworte, z. B. „Wie war das mit der Datensicherung?“"
            maxLength={500}
            enterKeyHint="search"
          />
          <button type="submit" className="btn-primary">
            Suchen
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <div>
            <label htmlFor="search-project" className="label">
              Projekt
            </label>
            <select id="search-project" name="projekt" className="input" defaultValue={sp.projekt ?? ""}>
              <option value="">Alle Projekte</option>
              {projects.map((v) => (
                <option key={v.project.id} value={v.project.id}>
                  {v.project.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="search-topic" className="label">
              Topic
            </label>
            <select id="search-topic" name="topic" className="input" defaultValue={sp.topic ?? ""}>
              <option value="">Alle Topics</option>
              {projects
                .filter((v) => v.topics.length > 0)
                .map((v) => (
                  <optgroup key={v.project.id} label={v.project.name}>
                    {v.topics.map((t) => (
                      <option key={t.id} value={`${v.project.id}:${t.id}`}>
                        {t.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
            </select>
          </div>
          <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <legend className="label">Quellart</legend>
            {typeOptions.map((t) => (
              <label key={t} className="flex items-center gap-1">
                <input type="checkbox" name="typ" value={t} defaultChecked={selectedTypes.includes(t)} />
                {TYPE_LABEL[t] ?? t}
              </label>
            ))}
          </fieldset>
        </div>
      </form>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {q && !error && hits.length === 0 && (
        <p className="muted" data-testid="search-empty">
          Keine Treffer.
        </p>
      )}
      {answerable && <SearchAnswer key={`${q}|${projectId ?? ""}|${topicId ?? ""}|${selectedTypes.join(",")}`} query={q} projectId={projectId} topicId={topicId || undefined} sourceTypes={selectedTypes} />}
      {hits.length > 0 && (
        <ol className="flex flex-col gap-3" data-testid="search-results">
          {hits.map((h) => {
            // Treffer aus dem abgerufenen Text einer Zielseite (fremder Inhalt) eigens benennen.
            const fromPage = h.sourceType === "BOOKMARK" && h.position.heading?.[0] === PAGE_CONTENT_HEADING;
            const fromSummary = isSummaryHeading(h.position.heading);
            const pos = fromPage ? "Aus dem Text der abgerufenen Zielseite" : fromSummary ? "Aus der automatisch erzeugten Kurzfassung" : formatPosition(h.position);
            return (
              <li key={h.chunkId} className="card flex flex-col gap-1" data-testid="search-hit">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <Link href={h.href} className="link font-medium">
                    {h.title}
                  </Link>
                  <span className="text-xs text-muted">
                    {TYPE_LABEL[h.sourceType] ?? h.sourceType} · {names.get(h.projectId) ?? "Projekt"}
                    {h.topicId ? ` › ${names.get(h.topicId) ?? "Topic"}` : ""}
                  </span>
                </div>
                {pos && (
                  <p className="text-xs text-muted" data-testid={fromPage ? "search-hit-from-page" : undefined}>
                    {pos}
                  </p>
                )}
                <p className="text-sm">{h.snippet}</p>
                <p className="text-xs text-muted">
                  Relevanz {(h.score * 1000).toFixed(1)}
                  {h.vectorRank !== null ? ` · Bedeutung #${h.vectorRank}` : ""}
                  {h.textRank !== null ? ` · Wortlaut #${h.textRank}` : ""}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
