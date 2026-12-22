/**
 * Bausteine „Eingang durchsehen“ (lib/inbox, docs/komponenten/schnelleingang.md):
 * Etikett „neu“, Umschalter „Neu (n) | Alle“ über den Listen und der
 * Abschnitt unter „Mehr“ der Detailseiten. Erscheinen nur an Orten, die ein
 * Eingang sind — sonst rendern sie nichts. Bewusst ruhig: kein roter Zähler.
 */
import Link from "next/link";

import { setInboxReviewedAction } from "@/app/(app)/projekte/inbox-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { MoreMenuSection } from "@/components/content/more-menu";
import type { InboxStatus, InboxType } from "@/lib/inbox/service";

/** Parameter der Listen-Adresse für den Filter „Neu“. */
export const INBOX_PARAM = "eingang";
export const INBOX_PARAM_NEW = "neu";

/** `?eingang=neu` gesetzt? */
export function wantsInboxNew(v: string | string[] | undefined): boolean {
  return (Array.isArray(v) ? v[0] : v) === INBOX_PARAM_NEW;
}

export function InboxNewBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full bg-accent-50 px-1.5 text-[0.6875rem] font-medium text-accent-700 ring-1 ring-accent-100 ${className}`}
      title="Neu im Eingang: noch nicht gesichtet"
      data-testid="inbox-new-badge"
    >
      neu
    </span>
  );
}

/**
 * Umschalter über einer Liste am Eingang. Links statt Knöpfe: geht ohne
 * JavaScript, und die Ansicht steht in der Adresse (Zurück, Neuladen).
 */
export function InboxFilter({ newCount, showingNew, hrefNew, hrefAll }: { newCount: number; showingNew: boolean; hrefNew: string; hrefAll: string }) {
  const base = "inline-flex min-h-11 items-center px-3 text-sm sm:min-h-9";
  const on = "bg-accent-50 font-semibold text-accent-700";
  const off = "text-muted hover:bg-surface-2";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="inbox-filter">
      <nav aria-label="Eingang" className="inline-flex overflow-hidden rounded-lg border border-line bg-surface">
        <Link href={hrefNew} className={`${base} ${showingNew ? on : off}`} aria-current={showingNew ? "page" : undefined} data-testid="inbox-filter-new">
          Neu ({newCount})
        </Link>
        <Link href={hrefAll} className={`${base} border-l border-line ${showingNew ? off : on}`} aria-current={showingNew ? undefined : "page"} data-testid="inbox-filter-all">
          Alle
        </Link>
      </nav>
      <HelpLink to="eingangDurchsehen" label="Eingang durchsehen" className="text-sm" />
    </div>
  );
}

/** Abschnitt unter „Mehr“: gesichtet bzw. wieder neu (nur im Eingang, nur mit Bearbeitungsrecht). */
export function InboxMenuSection({ type, id, state, canEdit }: { type: InboxType; id: string; state: InboxStatus | undefined; canEdit: boolean }) {
  if (!state || !canEdit) return null;
  return (
    <MoreMenuSection title="Eingang">
      <p className="text-xs text-muted" data-testid="inbox-state">
        {state === "new"
          ? "Liegt neu im Eingang. Gesichtet bleibt es hier liegen, zählt aber nicht mehr als neu — auch für einen verbundenen KI-Assistenten."
          : "Im Eingang schon gesichtet. Verschieben an einen anderen Ort sortiert es ein."}
      </p>
      <ActionForm action={setInboxReviewedAction.bind(null, type, id, state === "new")} submitLabel={state === "new" ? "Als gesichtet markieren" : "Wieder als neu"} submitClassName="btn">
        {null}
      </ActionForm>
    </MoreMenuSection>
  );
}
