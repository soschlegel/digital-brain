import type { Metadata } from "next";
import Link from "next/link";

import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { PlacePicker } from "@/components/places/place-picker";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { requirePageActor } from "@/lib/auth/session";
import { decodeCaptureRef, describeCapture, encodeCaptureRef, type CaptureItem } from "@/lib/capture/service";
import { loadWritableChoices } from "@/lib/places/choices";
import { publiclySharedTopicIds } from "@/lib/shares/service";

import { moveSharedAction } from "../actions";

export const metadata: Metadata = { title: "Gesichert" };
export const dynamic = "force-dynamic";

const KIND_LABEL = { note: "Notiz", link: "Link", file: "Datei" } as const;

/**
 * Bestätigung nach dem Teilen mit festem Eingang (lib/capture/share.ts):
 * Das Geteilte IST schon gesichert. Zeigt wo, „Öffnen“ und „Woanders
 * ablegen“ (verschiebt über die Verschiebe-Dienste). Die Einträge kommen aus
 * der Adresse (`e=n:<id>` …) und werden mit Leserecht geladen — fremde oder
 * gelöschte fallen still weg.
 */
export default async function SharedSavedPage({ searchParams }: { searchParams: Promise<{ e?: string | string[]; schon?: string; verschoben?: string }> }) {
  const actor = await requirePageActor();
  const sp = await searchParams;
  const raw = (Array.isArray(sp.e) ? sp.e : sp.e ? [sp.e] : []).slice(0, 11);
  const items: CaptureItem[] = [];
  for (const r of raw) {
    const ref = decodeCaptureRef(r);
    if (!ref) continue;
    const item = await describeCapture(actor, ref).catch(() => null);
    if (item) items.push(item);
  }
  const duplicate = sp.schon === "1";
  const moved = sp.verschoben === "1";
  const first = items[0];
  const places = items.length > 0 && !duplicate ? await loadWritableChoices(actor, "colon", { exclude: { projectId: first.projectId, topicId: first.topicId } }) : [];

  const inPublicTopic = first ? (await publiclySharedTopicIds([first.topicId])).size > 0 : false;

  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-4`} data-testid="share-saved">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{items.length === 0 ? "Geteiltes" : moved ? "Verschoben" : duplicate ? "Schon gespeichert" : "Gesichert"}</h1>
        <HelpLink to="eingangTeilen" />
      </div>
      {items.length === 0 ? (
        <p className="card muted" role="status">
          Nicht mehr vorhanden — vielleicht schon gelöscht oder verschoben.{" "}
          <Link href="/" className="link">
            Zur Übersicht
          </Link>
        </p>
      ) : (
        <>
          <section className="card flex flex-col gap-3" aria-label="Gesichert">
            <p role="status" data-testid="share-saved-place">
              {duplicate ? (
                <>Diese Adresse war in „{first.placeLabel}“ schon gespeichert — nichts doppelt angelegt.</>
              ) : (
                <>
                  {moved ? "Jetzt in" : "Gesichert in"} „{first.placeLabel}“.
                </>
              )}
            </p>
            {inPublicTopic && (
              <p className="text-sm text-amber-900 dark:text-amber-200" data-testid="share-saved-public">
                Dieses Topic ist öffentlich geteilt: Wer den Link hat, sieht es ohne Anmeldung.
              </p>
            )}
            <ul className="flex flex-col gap-1 text-sm" data-testid="share-saved-items">
              {items.map((it) => (
                <li key={`${it.kind}:${it.id}`} className="flex min-w-0 items-baseline gap-2">
                  <span className="shrink-0 text-xs text-muted">{KIND_LABEL[it.kind]}</span>
                  <Link href={it.href} className="link min-w-0 break-words">
                    {it.title}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Link href={first.href} className="btn-primary" data-testid="share-saved-open">
                Öffnen
              </Link>
              <Link href="/" className="btn">
                Fertig
              </Link>
            </div>
          </section>
          {!duplicate && places.length > 0 && (
            <details className="card flex flex-col gap-2" data-testid="share-saved-move">
              <summary className="cursor-pointer font-semibold">Woanders ablegen</summary>
              <div className="mt-3">
                <ActionForm action={moveSharedAction.bind(null, items.map(encodeCaptureRef))} submitLabel="Hierhin verschieben" submitClassName="btn w-full sm:w-auto" resetOnSuccess={false}>
                  <PlacePicker
                    id="share-saved-target"
                    name="target"
                    label="Verschieben nach"
                    projects={places}
                    testId="share-saved-target"
                  />
                </ActionForm>
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
