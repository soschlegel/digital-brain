/**
 * Abschnitt „Wieder da“ der Übersicht (docs/komponenten/wiedervorlage.md):
 * eigene Wiedervorlagen, deren Tag erreicht ist — ruhig, ohne Zähler und ohne
 * „überfällig“. Je Eintrag „Gesehen“ (weg) und „Später“ (neuer Tag). Das
 * Öffnen des Eintrags allein legt ihn NICHT weg: Wer nur kurz hineinschaut,
 * soll ihn nicht versehentlich verlieren. Höchstens `VISIBLE` sichtbar, der
 * Rest hinter „n weitere“. Ohne fällige Einträge erscheint nichts.
 */
import Link from "next/link";

import { clearResurfaceAction, laterResurfaceAction } from "@/app/(app)/resurface-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { MenuDetails } from "@/components/menu-details";
import { KindIcon } from "@/components/shell/kind-icon";
import { ProjectTile } from "@/components/shell/project-color";
import { RowIcon, RowList } from "@/components/ui/rows";
import { zonedDate } from "@/lib/dates/zone";
import type { ResurfaceItem } from "@/lib/resurface/service";
import { calmSinceLabel, sinceLabel } from "@/lib/resurface/when";

import { ResurfaceForm } from "./resurface-form";
import { ResurfaceItemRow } from "./resurface-item";

const VISIBLE = 5;

const KIND_LABEL = { NOTE: "Notiz", BOOKMARK: "Link", FILE: "Datei" } as const satisfies Record<ResurfaceItem["type"], string>;

/** Eine Zeile „Wieder da“ — auch unter „Heute“ der ruhigen Startansicht (components/overview/calm-overview.tsx). */
export function ResurfaceRow({ it, now, calm = false }: { it: ResurfaceItem; now: Date; /** Ruhige Startansicht: Datum statt „seit 3 Tagen“. */ calm?: boolean }) {
  const kind = KIND_LABEL[it.type];
  return (
    <ResurfaceItemRow id={it.id}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2">
        <span role="img" aria-label={kind} title={kind}>
          <RowIcon>
            <KindIcon kind={it.type} name={it.title} />
          </RowIcon>
        </span>
        <div className="flex min-w-[10rem] flex-1 basis-0 flex-col gap-0.5">
          <Link href={it.href} className="line-clamp-2 min-w-0 text-[0.9375rem] font-medium text-ink [overflow-wrap:anywhere] hover:underline" data-testid="resurface-title">
            {it.title}
          </Link>
          {/* Eine Zeile: „seit …“ vorn, der Ort (oft lang) wird gekürzt, ganz im Tooltip. */}
          <span className="flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-muted">
            <span className="shrink-0 whitespace-nowrap">{(calm ? calmSinceLabel : sinceLabel)(it.showFrom, zonedDate(now))}</span>
            <span aria-hidden="true">·</span>
            <ProjectTile color={it.projectColor} size="dot" />
            <span className="min-w-0 truncate" title={`${it.projectName}${it.topicName ? ` › ${it.topicName}` : ""}`}>
              {it.projectName}
              {it.topicName ? ` › ${it.topicName}` : ""}
            </span>
          </span>
        </div>
        <div className="ml-auto flex shrink-0 items-start gap-2">
          <ActionForm action={clearResurfaceAction.bind(null, it.type, it.id, true)} submitLabel="Gesehen" submitClassName="btn" className="flex flex-col">
            {null}
          </ActionForm>
          <MenuDetails
            testId="resurface-later"
            fitWindow
            summaryClassName="btn"
            summary="Später"
            panelClassName="menu-panel-clear-nav absolute right-0 top-full z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-3 shadow-lg"
          >
            <ResurfaceForm action={laterResurfaceAction.bind(null, it.type, it.id)} later testId="resurface-later-form" />
          </MenuDetails>
        </div>
      </div>
    </ResurfaceItemRow>
  );
}

export function ResurfaceSection({ items, now }: { items: ResurfaceItem[]; now: Date }) {
  if (items.length === 0) return null;
  const shown = items.slice(0, VISIBLE);
  const rest = items.slice(VISIBLE);
  return (
    <section className="flex min-w-0 scroll-mt-20 flex-col gap-2.5" id="wieder-da" data-testid="overview-resurface">
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
        <h2 className="section-label">Wieder da</h2>
        <HelpLink to="wiederDa" compact />
      </div>
      {/* Bewusst ohne Beschnitt: das Menü „Später“ darf über die Liste hinausragen. */}
      <RowList clip={false} testId="resurface-list">
        {shown.map((it) => (
          <ResurfaceRow key={`${it.type}:${it.id}`} it={it} now={now} />
        ))}
      </RowList>
      {rest.length > 0 && (
        <details className="group" data-testid="resurface-more">
          <summary className="link inline-flex min-h-11 cursor-pointer list-none items-center text-sm sm:min-h-0 [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">{rest.length === 1 ? "1 weiterer" : `${rest.length} weitere`}</span>
            <span className="hidden group-open:inline">Weniger zeigen</span>
          </summary>
          <RowList clip={false} className="mt-2">
            {rest.map((it) => (
              <ResurfaceRow key={`${it.type}:${it.id}`} it={it} now={now} />
            ))}
          </RowList>
        </details>
      )}
    </section>
  );
}
