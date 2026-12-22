import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { ProjectTile } from "@/components/shell/project-color";
import { TagChips } from "@/components/tags/tag-chips";
import { listVisibleProjects } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { TAG_SOURCE_TYPES, tagKey, type TagSourceType } from "@/lib/tags/normalize";
import { getVisibleTag, listTaggedSources } from "@/lib/tags/service";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<TagSourceType, string> = { NOTE: "Notiz", BOOKMARK: "Link", FILE: "Datei" };
const TYPE_FILTER: Record<TagSourceType, string> = { NOTE: "Notizen", BOOKMARK: "Links", FILE: "Dateien" };

/** Höchstens so viele Einträge je Seite (Rest über „Weitere“). */
const PAGE = 100;

/** Schlüssel aus der Adresse (je nach Weg noch kodiert oder schon dekodiert). */
function decodeKey(raw: string): string {
  let s = raw;
  try {
    s = decodeURIComponent(raw);
  } catch {
    // Schon dekodiert und mit „%“ darin: so lassen.
  }
  return tagKey(s).slice(0, 200);
}

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  // Nur der Schlüssel aus der Adresse — kein Nachschlagen, ob es das Stichwort für jemanden gibt.
  return { title: `Stichwort: ${decodeKey((await params).key)}` };
}

/**
 * Alles zu einem Stichwort: Notizen, Links und Dateien über alle Projekte
 * und Topics, die ich lesen darf (lib/tags/service.ts), neueste Änderung
 * zuerst, mit Ort. Sieht man das Stichwort nirgends, sagt die Seite nur
 * „nichts gefunden“ — ob es anderswo existiert, verrät sie nicht.
 */
export default async function TagPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ typ?: string; seite?: string }> }) {
  const actor = await requirePageActor();
  const key = decodeKey((await params).key);
  const sp = await searchParams;
  const type = (TAG_SOURCE_TYPES as readonly string[]).includes(sp.typ ?? "") ? (sp.typ as TagSourceType) : null;
  const pageNo = Math.max(1, Math.min(1000, Number.parseInt(sp.seite ?? "1", 10) || 1));
  const tag = key ? await getVisibleTag(actor, key) : null;

  const [result, all, projects] = tag
    ? await Promise.all([
        listTaggedSources(actor, { tags: [key], types: type ? [type] : undefined, limit: PAGE, offset: (pageNo - 1) * PAGE }),
        type ? listTaggedSources(actor, { tags: [key], limit: 500 }) : null,
        listVisibleProjects(actor),
      ])
    : [{ items: [], total: 0 }, null, []];
  const counts = new Map<TagSourceType, number>();
  for (const i of (all ?? result).items) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
  const colors = new Map<string, ProjectColor>(projects.map((v) => [v.project.id, projectColorOf(v.project)]));
  const base = `/stichworte/${encodeURIComponent(key)}`;
  const filterHref = (t: TagSourceType | null) => (t ? `${base}?typ=${t}` : base);
  const more = result.total > pageNo * PAGE;

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm">
            <Link href="/stichworte" className="link">
              ← Alle Stichworte
            </Link>
          </p>
          <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="tag-title">
            {tag ? tag.name : key || "Stichwort"}
          </h1>
        </div>
        <HelpLink to="stichworte" />
      </div>
      {!tag ? (
        <p className="muted" data-testid="tag-empty">
          Nichts mit diesem Stichwort gefunden.{" "}
          <Link href="/stichworte" className="link">
            Alle Stichworte ansehen
          </Link>
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <span className="text-muted" data-testid="tag-count">
              {tag.count === 1 ? "1 Eintrag" : `${tag.count} Einträge`}
            </span>
            {counts.size > 1 || type ? (
              <nav aria-label="Art" className="flex flex-wrap items-center gap-1">
                <Link href={filterHref(null)} aria-current={!type ? "page" : undefined} className="rounded-full px-2.5 py-1 ring-1 ring-line aria-[current=page]:bg-accent-50 aria-[current=page]:font-medium">
                  Alle
                </Link>
                {TAG_SOURCE_TYPES.filter((t) => counts.has(t)).map((t) => (
                  <Link
                    key={t}
                    href={filterHref(t)}
                    aria-current={type === t ? "page" : undefined}
                    className="rounded-full px-2.5 py-1 ring-1 ring-line aria-[current=page]:bg-accent-50 aria-[current=page]:font-medium"
                  >
                    {TYPE_FILTER[t]} {counts.get(t)}
                  </Link>
                ))}
              </nav>
            ) : null}
            <Link href={`/suche?stichwort=${encodeURIComponent(key)}`} className="link ml-auto" data-testid="tag-search-link">
              Darin suchen
            </Link>
          </div>
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface" data-testid="tag-items">
            {result.items.map((i) => (
              <li key={`${i.type}:${i.id}`} className="flex min-w-0 flex-col gap-1 px-4 py-3" data-testid="tag-item">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <Link href={i.href} className="link min-w-0 font-medium [overflow-wrap:anywhere]" data-testid="tag-item-title">
                    {i.title}
                  </Link>
                  <span className="text-xs text-muted">{TYPE_LABEL[i.type]}</span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted">
                  <ProjectTile color={colors.get(i.projectId) ?? "graublau"} size="dot" />
                  <span className="min-w-0 truncate" data-testid="tag-item-place">
                    {i.projectName}
                    {i.topicName ? ` › ${i.topicName}` : ""}
                  </span>
                  {i.archived && <span className="rounded-full px-1.5 ring-1 ring-line">archiviert</span>}
                  <span aria-hidden="true">·</span>
                  <span>{formatDateTime(i.updatedAt)}</span>
                </div>
                <TagChips tags={i.tags.filter((t) => t.key !== key)} compact max={5} />
              </li>
            ))}
          </ul>
          {(pageNo > 1 || more) && (
            <nav aria-label="Seiten" className="flex items-center gap-3 text-sm">
              {pageNo > 1 && (
                <Link href={`${filterHref(type)}${type ? "&" : "?"}seite=${pageNo - 1}`} className="link">
                  ← Neuere
                </Link>
              )}
              {more && (
                <Link href={`${filterHref(type)}${type ? "&" : "?"}seite=${pageNo + 1}`} className="link">
                  Ältere →
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
