import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { TAG_CHIP_CLASS } from "@/components/tags/tag-chips";
import { requirePageActor } from "@/lib/auth/session";
import { tagHref } from "@/lib/tags/normalize";
import { listVisibleTags } from "@/lib/tags/service";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Stichworte" };

/**
 * Alle Stichworte, die ich sehe — nur über Notizen, Links und Dateien, die
 * ich lesen darf (lib/tags/service.ts, Lesefilter aus lib/access). Erreichbar
 * aus der Suche und dem Schnellwechsler, bewusst ohne eigenen Punkt in der
 * Hauptnavigation.
 */
export default async function TagsPage({ searchParams }: { searchParams: Promise<{ q?: string; sort?: string }> }) {
  const actor = await requirePageActor();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const byName = sp.sort === "name";
  const tags = await listVisibleTags(actor, { query: q || undefined, limit: 1000 });
  if (byName) tags.sort((a, b) => a.name.localeCompare(b.name, "de", { sensitivity: "base" }));
  const sortHref = (name: boolean) => `/stichworte?${new URLSearchParams({ ...(q ? { q } : {}), ...(name ? { sort: "name" } : {}) }).toString()}`;
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Stichworte</h1>
        <HelpLink to="stichworte" />
      </div>
      <p className="muted text-sm">Ein Stichwort führt zu allem, was es trägt — über alle Projekte und Topics, die du sehen darfst.</p>
      <form method="get" role="search" className="flex gap-2" data-testid="tags-filter">
        <label htmlFor="tags-q" className="sr-only">
          Stichworte filtern
        </label>
        <input id="tags-q" name="q" type="search" className="input" defaultValue={q} placeholder="Stichwort filtern" maxLength={100} enterKeyHint="search" />
        {byName && <input type="hidden" name="sort" value="name" />}
        <button type="submit" className="btn">
          Filtern
        </button>
      </form>
      {tags.length > 0 && (
        <nav aria-label="Sortierung" className="flex items-center gap-3 text-sm">
          <span className="text-muted">Sortiert:</span>
          <Link href={sortHref(false)} aria-current={!byName ? "page" : undefined} className="link aria-[current=page]:font-semibold aria-[current=page]:no-underline">
            häufigste zuerst
          </Link>
          <Link href={sortHref(true)} aria-current={byName ? "page" : undefined} className="link aria-[current=page]:font-semibold aria-[current=page]:no-underline">
            nach Name
          </Link>
        </nav>
      )}
      {tags.length === 0 ? (
        <p className="muted" data-testid="tags-empty">
          {q
            ? `Kein Stichwort enthält „${q}“.`
            : "Noch keine Stichworte. Vergib sie an einer Notiz, einem Link oder einer Datei mit „+ Stichwort“ — oder schreib „#wort“ in eine Notiz."}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2" data-testid="tags-list">
          {tags.map((t) => (
            <li key={t.key}>
              <Link href={tagHref(t.key)} className={`${TAG_CHIP_CLASS} min-h-9 gap-1.5 px-3 text-sm`} data-testid="tags-list-item">
                <span className="[overflow-wrap:anywhere]">{t.name}</span>
                <span className="text-xs text-muted" aria-label={`${t.count} Einträge`}>
                  {t.count}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
