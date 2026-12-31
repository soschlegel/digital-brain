import type { Metadata } from "next";
import Link from "next/link";

import { ProjectTile } from "@/components/shell/project-color";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";

import { HelpLink } from "@/components/HelpLink";
import { SearchFilters } from "@/components/search/search-filters";
import { SearchPlaceFilter } from "@/components/search/search-place-filter";
import { listVisibleProjects } from "@/lib/access";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { demoteQuiet } from "@/lib/navigation/switcher";
import { loadReadableChoices } from "@/lib/places/choices";
import { errorMessage } from "@/lib/action";
import { requirePageActor } from "@/lib/auth/session";
import { SearchAnswer } from "@/components/llm/search-answer";
import { Badge, badgeClass } from "@/components/ui/badge";
import { PAGE_CONTENT_HEADING } from "@/lib/bookmarks/source";
import { effectiveLlmMany } from "@/lib/llm/placement";
import { endpointFor } from "@/lib/llm/rules";
import { isSummaryHeading } from "@/lib/llm/summary-index";
import { headingAnchor } from "@/lib/content/heading-anchor";
import { activeSearchFilters } from "@/lib/rag/filter-summary";
import { groupHits, highlightParts, isMarkdownSource, readableExcerpt } from "@/lib/rag/excerpt";
import { queryTokens } from "@/lib/rag/query";
import { keepHits, meaningMin, splitGroups } from "@/lib/rag/relevance";
import { formatPosition, search, SOURCE_TYPES, type SearchHit } from "@/lib/rag/search";
import { listSources } from "@/lib/rag/sources";
import { tagHref, tagKey } from "@/lib/tags/normalize";
import { getVisibleTag, type VisibleTag } from "@/lib/tags/service";

export const metadata: Metadata = { title: "Suche" };

type Params = { q?: string; projekt?: string; topic?: string; typ?: string | string[]; archiv?: string; f?: string; stichwort?: string };

const TYPE_LABEL: Record<string, string> = { NOTE: "Notizen", FILE: "Dateien", DIAGRAM: "Grafiken", REPO: "Repos", BOOKMARK: "Links" };

/** Wo in der Quelle der Treffer steht (Abschnitt, Seite, Zeilen — oder Zielseite/Kurzfassung). */
function hitPlace(h: SearchHit): { label: string | null; fromPage: boolean; fromSummary: boolean } {
  // Treffer aus dem abgerufenen Text einer Zielseite (fremder Inhalt) eigens benennen.
  const fromPage = h.sourceType === "BOOKMARK" && h.position.heading?.[0] === PAGE_CONTENT_HEADING;
  const fromSummary = isSummaryHeading(h.position.heading);
  const label = fromPage ? "Aus dem Text der abgerufenen Zielseite" : fromSummary ? "Aus der automatisch erzeugten Kurzfassung" : h.remark ? `Aus der Anmerkung zur Aufgabe „${h.remark.taskText}“` : formatPosition(h.position);
  return { label, fromPage, fromSummary };
}

/** Sprungziel: bei Notizen der Abschnitt (Anker der Überschrift), in einer Anmerkung deren Aufgabe, sonst die Adresse des Treffers. */
function jumpHref(h: SearchHit): string {
  const heading = h.position.heading?.at(-1);
  const where = hitPlace(h);
  if (h.sourceType !== "NOTE" || !heading || where.fromSummary || h.remark || h.href.includes("#")) return h.href;
  return `${h.href}#${headingAnchor(heading)}`;
}

function excerptOf(h: SearchHit, tokens: string[], max?: number): string {
  return readableExcerpt(h.content, tokens, { markdown: isMarkdownSource(h.sourceType, h.title), max });
}

/** Auszug mit hervorgehobenen Suchwörtern — nur Textknoten, kein HTML aus dem Inhalt. */
function Highlighted({ text, tokens }: { text: string; tokens: string[] }) {
  return (
    <>
      {highlightParts(text, tokens).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-sm bg-amber-200/70 px-0.5 text-inherit dark:bg-amber-400/25">
            {p.text}
          </mark>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

/**
 * Suche über alles, was der Nutzer lesen darf (lib/rag/search.ts): nach
 * Bedeutung (Embeddings) und Wortlaut (Volltext). Formular per GET, damit
 * Treffer verlinkbar sind.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const actor = await requirePageActor();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  // Stichwort-Filter (lib/tags): nur sichtbare Stichworte — ein fremdes verhält sich wie keins.
  const tagParam = tagKey(sp.stichwort ?? "").slice(0, 200);
  const [projects, choices, hidden, tagFilter, tagOfQuery] = await Promise.all([
    listVisibleProjects(actor),
    loadReadableChoices(actor),
    hiddenProjectIds(actor.userId),
    tagParam ? getVisibleTag(actor, tagParam) : Promise.resolve<VisibleTag | null>(null),
    // Suchtext ist genau ein Stichwort: Abkürzung zur Stichwort-Seite anbieten.
    q && q.length <= 41 && !tagParam ? getVisibleTag(actor, q).catch(() => null) : Promise.resolve<VisibleTag | null>(null),
  ]);
  const tagKeys = tagParam ? [tagParam] : undefined;
  // „Archiv einschließen“: Standard ja (Wissen bleibt auffindbar), Treffer aus archivierten
  // Projekten und Topics und archivierte Notizen/Links stehen aber hinter den aktiven
  // (`hit.archived`, lib/rag/search.ts). Nur ein abgeschicktes Formular ohne Haken schließt aus.
  const includeArchive = !sp.f || sp.archiv === "1";
  const available = listSources().map((s) => s.type);
  const typeOptions = SOURCE_TYPES.filter((t) => available.includes(t));
  const selectedTypes = (Array.isArray(sp.typ) ? sp.typ : sp.typ ? [sp.typ] : []).filter((t): t is (typeof SOURCE_TYPES)[number] =>
    (typeOptions as readonly string[]).includes(t),
  );

  // Topic-Auswahl als "projektId:topicId", damit ein Topic sein Projekt mitbringt.
  const [topicProject, topicId] = (sp.topic ?? "").split(":");
  const projectId = topicId ? topicProject : sp.projekt || undefined;

  let hits: SearchHit[] = [];
  // Bedeutungssuche ausgefallen: nur Volltext-Treffer (Hinweis unter dem Formular).
  let textOnly = false;
  let error: string | null = null;
  // Reine Bedeutungstreffer unter der Schwelle fallen weg (sonst findet auch
  // „qwertzuiop“ etwas), schwache stehen unter „Weniger passend“ (lib/rag/relevance.ts).
  const minMeaning = meaningMin();
  if (q) {
    try {
      const found = await search(actor, {
        query: q,
        projectId,
        topicId: topicId || undefined,
        sourceTypes: selectedTypes.length ? selectedTypes : undefined,
        excludeArchived: !includeArchive,
        tags: tagKeys,
        limit: 20,
      });
      hits = keepHits(found.hits, minMeaning);
      textOnly = found.textOnly;
    } catch (err) {
      const msg = errorMessage(err);
      if (msg === null) throw err;
      error = msg;
    }
  }

  // „Antwort erzeugen“ nur, wenn mindestens ein Treffer an einem Ort liegt,
  // an dem „Fragen beantworten“ eingeschaltet ist (lib/llm, Datenschutz-Zusage).
  const answerable = hits.length > 0 && [...(await effectiveLlmMany(hits)).values()].some((e) => endpointFor(e, "answers"));

  const tokens = queryTokens(q);
  const names = new Map<string, string>();
  const colors = new Map<string, ProjectColor>();
  for (const v of projects) {
    names.set(v.project.id, v.project.name);
    colors.set(v.project.id, projectColorOf(v.project));
    for (const t of v.topics) names.set(t.id, t.name);
  }

  // Gesetzte Filter als Kurztext (am Handy neben dem eingeklappten Knopf „Filter“).
  const activeFilters = activeSearchFilters({
    project: projectId ? (names.get(projectId) ?? "Projekt") : null,
    topic: topicId ? (names.get(topicId) ?? "Topic") : null,
    includeArchive,
    types: selectedTypes.map((t) => TYPE_LABEL[t] ?? t),
    tag: tagParam ? (tagFilter?.name ?? tagParam) : null,
  });

  const { strong, weak } = splitGroups(
    demoteQuiet(groupHits(hits, (h) => isSummaryHeading(h.position.heading)), (g) => g.best.archived || hidden.has(g.best.projectId)),
    minMeaning,
  );

  // Je Quelle eine Karte: bester Treffer oben, weitere Fundstellen als
  // kurze Zeilen mit eigenem Sprungziel. Auszüge ohne Markdown-Zeichen,
  // Suchwörter hervorgehoben; Rangangaben hinter „Details“.
  const renderGroup = ({ key, best, more }: (typeof strong)[number]) => {
    const where = hitPlace(best);
    const mark = best.archived ? "archiviert" : hidden.has(best.projectId) ? "ausgeblendet" : null;
    return (
      <li key={key} className="card flex flex-col gap-1" data-testid="search-hit">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <Link href={jumpHref(best)} className="link font-medium [overflow-wrap:anywhere]" data-testid="search-hit-title">
            {best.title}
          </Link>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            {TYPE_LABEL[best.sourceType] ?? best.sourceType} ·
            <ProjectTile color={colors.get(best.projectId) ?? "graublau"} size="dot" />
            {names.get(best.projectId) ?? "Projekt"}
            {best.topicId ? ` › ${names.get(best.topicId) ?? "Topic"}` : ""}
          </span>
          {mark && (
            <Badge tone="outline" size="sm" data-testid="search-hit-mark">
              {mark}
            </Badge>
          )}
        </div>
        {where.label && (
          <p className="text-xs text-muted" data-testid={where.fromPage ? "search-hit-from-page" : best.remark ? "search-hit-from-remark" : undefined}>
            {where.label}
          </p>
        )}
        <p className="text-sm [overflow-wrap:anywhere]" data-testid="search-hit-excerpt">
          <Highlighted text={excerptOf(best, tokens)} tokens={tokens} />
        </p>
        {more.length > 0 && (
          <ul className="mt-1 flex flex-col gap-1 border-l-2 border-line pl-3 text-sm" aria-label="Weitere Fundstellen" data-testid="search-hit-more">
            {more.map((h) => (
              <li key={h.chunkId} className="min-w-0">
                <Link href={jumpHref(h)} className="link text-xs">
                  {hitPlace(h).label ?? `Abschnitt ${h.position.index + 1}`}
                </Link>
                <span className="block truncate text-xs text-muted">
                  <Highlighted text={excerptOf(h, tokens, 140)} tokens={tokens} />
                </span>
              </li>
            ))}
          </ul>
        )}
        <details className="text-xs text-muted">
          <summary className="w-fit cursor-pointer select-none hover:text-ink">Details</summary>
          <ul className="mt-1 flex flex-col gap-0.5" data-testid="search-hit-details">
            {[best, ...more].map((h) => (
              <li key={h.chunkId}>
                {more.length > 0 && `${hitPlace(h).label ?? `Abschnitt ${h.position.index + 1}`}: `}
                Relevanz {(h.score * 1000).toFixed(1)}
                {h.vectorRank !== null ? ` · Bedeutung #${h.vectorRank}` : ""}
                {h.textRank !== null ? ` · Wortlaut #${h.textRank}` : ""}
              </li>
            ))}
          </ul>
        </details>
      </li>
    );
  };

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
            // Über „Suchen oder springen …“, „/“ oder Strg+K hierher: gleich lostippen.
            autoFocus={!q}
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
        {tagParam && (
          <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="search-tag-filter">
            <input type="hidden" name="stichwort" value={tagParam} />
            <span className="text-muted">Nur mit Stichwort</span>
            <Link href={tagHref(tagParam)} className={badgeClass({ tone: "accent", link: true })}>
              {tagFilter?.name ?? tagParam}
            </Link>
            <Link href={`/suche${q ? `?q=${encodeURIComponent(q)}` : ""}`} className="link text-xs" aria-label="Stichwort-Filter entfernen">
              Filter entfernen
            </Link>
          </div>
        )}
        <SearchFilters active={activeFilters}>
          <SearchPlaceFilter
            projects={choices}
            value={sp.topic ? sp.topic : sp.projekt ? `p:${sp.projekt}` : ""}
            fallback={
              // So hoch wie die Ortswahl, zwei gleich breite Spalten statt Breite nach Inhalt: Mit einem langen Projektnamen brachen
              // die Felder um, und beim Wechsel zur Ortswahl sprangen die Treffer unter dem Zeiger weg (Issue #196).
              <div className="grid grid-cols-2 items-end gap-3">
                <div className="min-w-0">
                  <label htmlFor="search-project" className="label">
                    Projekt
                  </label>
                  <select id="search-project" name="projekt" className="input min-h-11 sm:min-h-10" defaultValue={sp.projekt ?? ""}>
                    <option value="">Alle Projekte</option>
                    {projects.map((v) => (
                      <option key={v.project.id} value={v.project.id}>
                        {v.project.name}
                        {v.archived ? " (archiviert)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label htmlFor="search-topic" className="label">
                    Topic
                  </label>
                  <select id="search-topic" name="topic" className="input min-h-11 sm:min-h-10" defaultValue={sp.topic ?? ""}>
                    <option value="">Alle Topics</option>
                    {projects
                      .filter((v) => v.topics.length > 0)
                      .map((v) => (
                        <optgroup key={v.project.id} label={v.project.name}>
                          {v.topics.map((t) => (
                            <option key={t.id} value={`${v.project.id}:${t.id}`}>
                              {t.name}
                              {t.archivedAt ? " (archiviert)" : ""}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                  </select>
                </div>
              </div>
            }
          />
          <div className="flex min-h-10 items-center gap-2">
            {/* Merker, dass das Formular abgeschickt wurde: dann zählt ein fehlender Haken als „ohne Archiv“. */}
            <input type="hidden" name="f" value="1" />
            <label className="flex items-center gap-1.5">
              <input type="checkbox" name="archiv" value="1" defaultChecked={includeArchive} data-testid="search-include-archive" />
              Archiv einschließen
            </label>
          </div>
          <fieldset className="min-w-0">
            <legend className="label">Art</legend>
            {/* So hoch wie das Feld „Ort“: Alle drei Filter stehen auf einer Grundlinie. */}
            <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
            {typeOptions.map((t) => (
              <label key={t} className="flex items-center gap-1">
                <input type="checkbox" name="typ" value={t} defaultChecked={selectedTypes.includes(t)} />
                {TYPE_LABEL[t] ?? t}
              </label>
            ))}
            </div>
          </fieldset>
        </SearchFilters>
      </form>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {textOnly && (
        <p role="status" className="text-sm text-muted" data-testid="search-text-only">
          Nur Wortsuche: Die Bedeutungssuche ist gerade nicht verfügbar. Such in einem Moment noch einmal, dann ist sie meist wieder da.
        </p>
      )}
      {tagOfQuery && (
        <p className="card flex flex-wrap items-center gap-x-2 text-sm" data-testid="search-tag-hint">
          <span className="text-muted">Stichwort</span>
          <Link href={tagHref(tagOfQuery.key)} className="link font-medium">
            {tagOfQuery.name}
          </Link>
          <span className="text-muted">— {tagOfQuery.count === 1 ? "1 Eintrag" : `${tagOfQuery.count} Einträge`}</span>
          <Link href="/stichworte" className="link ml-auto text-xs">
            Alle Stichworte
          </Link>
        </p>
      )}
      {!q && tagParam && (
        <p className="muted text-sm" data-testid="search-tag-noquery">
          {tagFilter ? (
            <>
              Gib einen Suchtext ein, um nur in Einträgen mit diesem Stichwort zu suchen — oder{" "}
              <Link href={tagHref(tagParam)} className="link">
                zeig alle {tagFilter.count === 1 ? "1 Eintrag" : `${tagFilter.count} Einträge`} mit „{tagFilter.name}“
              </Link>
              .
            </>
          ) : (
            "Dieses Stichwort gibt es hier nicht."
          )}
        </p>
      )}
      {!q && !tagParam && (
        <p className="text-sm text-muted">
          <Link href="/stichworte" className="link" data-testid="search-tags-link">
            Stichworte ansehen
          </Link>{" "}
          — alles zu einem Stichwort, über alle Projekte.
        </p>
      )}
      {q && !error && hits.length === 0 && (
        <p className="muted" data-testid="search-empty">
          Keine Treffer. Versuch es mit anderen Wörtern{activeFilters.length > 0 ? " oder weniger Filtern" : ""}.
        </p>
      )}
      {answerable && <SearchAnswer key={`${q}|${projectId ?? ""}|${topicId ?? ""}|${selectedTypes.join(",")}|${tagParam}`} query={q} projectId={projectId} topicId={topicId || undefined} sourceTypes={selectedTypes} tags={tagKeys} />}
      {strong.length > 0 && (
        <ol className="flex flex-col gap-3" data-testid="search-results">
          {strong.map(renderGroup)}
        </ol>
      )}
      {weak.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="search-weak-heading" data-testid="search-results-weak">
          <h2 id="search-weak-heading" className="section-label mt-2">
            Weniger passend
          </h2>
          <p className="text-sm text-muted">
            {strong.length === 0 ? "Nichts passt genau. " : ""}Diese Treffer haben nur eine entfernte Ähnlichkeit, deine Wörter kommen darin nicht vor.
          </p>
          <ol className="flex flex-col gap-3">{weak.map(renderGroup)}</ol>
        </section>
      )}
    </div>
  );
}
