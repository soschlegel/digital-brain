/**
 * Liste offener öffentlicher Links (Teilen-Seite eines Inhalts, Freigaben,
 * Mitglieder-Seite eines Orts) mit Widerrufen. Die Adresse samt QR-Code
 * steht nur bei Links, für die der Dienst sie liefert (`address`: nur der
 * Ersteller, Regel 8 in lib/access) — Verwalter sehen fremde Links ohne.
 * Passwörter nie.
 */
import Link from "next/link";

import { revokePublicShareAction } from "@/app/(app)/oeffentlich-teilen/actions";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { bookmarkHref, noteHref } from "@/lib/content/links";
import type { ShareListItem } from "@/lib/shares/service";
import { publicBaseUrl } from "@/mcp/context";

import { ShareAddress, ShareAddressMissing } from "./share-address";

export function shareContentHref(s: ShareListItem): string {
  const place = { projectSlug: s.project.slug, topicSlug: s.topic?.slug ?? null };
  return s.kind === "NOTE" ? noteHref(place, s.targetId) : bookmarkHref(place, s.targetId);
}

export function ShareList({ items, showContent, empty }: { items: ShareListItem[]; showContent?: boolean; empty: string }) {
  const baseUrl = publicBaseUrl();
  if (items.length === 0) {
    return (
      <p className="muted" data-testid="share-list-empty">
        {empty}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-surface" data-testid="share-list">
      {items.map((s) => (
        <li key={s.id} className="flex min-w-0 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start" data-testid="share-item">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
            {showContent && (
              <p className="min-w-0 [overflow-wrap:anywhere]">
                <span className="text-xs text-muted">{s.kind === "NOTE" ? "Notiz" : "Link"}: </span>
                <Link href={shareContentHref(s)} className="link font-medium">
                  {s.title}
                </Link>
                <span className="text-xs text-muted">
                  {" "}
                  · {s.project.name}
                  {s.topic ? ` › ${s.topic.name}` : ""}
                </span>
              </p>
            )}
            <p className="text-xs text-muted" data-testid="share-item-meta">
              {s.expiresAt ? `gültig bis ${formatDateTime(s.expiresAt)}` : "ohne Ablauf"} · {s.hasPassword ? "mit Passwort" : "ohne Passwort"} · angelegt{" "}
              {formatDateTime(s.createdAt)}
              {s.mine ? "" : ` von ${s.createdBy}`} · {s.accessCount === 1 ? "1 Abruf" : `${s.accessCount} Abrufe`}
              {s.lastAccessAt ? `, zuletzt ${formatDateTime(s.lastAccessAt)}` : ""}
            </p>
            {s.dormant && (
              <p className="text-xs font-medium text-danger" data-testid="share-item-dormant">
                Ruht: Wer den Link angelegt hat, darf hier nicht mehr teilen — er liefert „nicht gefunden“.
              </p>
            )}
            {s.address?.state === "available" && (
              <div className="mt-1">
                <ShareAddress path={s.address.path} baseUrl={baseUrl} title={s.title} />
              </div>
            )}
            {s.address && s.address.state !== "available" && <ShareAddressMissing state={s.address.state} />}
          </div>
          <ActionForm
            action={revokePublicShareAction.bind(null, s.id)}
            submitLabel="Widerrufen"
            submitClassName="btn-danger"
            confirm="Diesen öffentlichen Link widerrufen? Er funktioniert danach sofort nicht mehr."
          >
            {null}
          </ActionForm>
        </li>
      ))}
    </ul>
  );
}
