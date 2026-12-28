import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/action-form";
import { PlacePicker } from "@/components/places/place-picker";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { requirePageActor, getSessionState } from "@/lib/auth/session";
import { formatBytes } from "@/lib/content/storage";
import { splitLinks } from "@/lib/drops/links";
import { listNoteTargets, QUICK_NOTE_TARGET_COOKIE } from "@/lib/overview/service";
import { loadWritableChoices } from "@/lib/places/choices";
import { markPublicTargets } from "@/lib/places/picker";
import { isLinkShare, shareLinkTitleSuggestion, shareText, shareUrl } from "@/lib/share/service";
import { lightboxProps } from "@/lib/lightbox";
import { loadShare } from "@/lib/share/staging";

import { discardShareAction, shareToPlaceAction, shareToTransferAction } from "../actions";

export const metadata: Metadata = { title: "Geteiltes übernehmen" };
export const dynamic = "force-dynamic";

const PREVIEW = /^image\/(png|jpeg|gif|webp|avif)$/;

function Linkified({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((p, i) =>
        p.kind === "link" ? (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="link break-all">
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/**
 * Bestätigung nach dem Teilen (POST /api/teilen leitet hierher): zeigt das
 * Geteilte und speichert erst auf Knopfdruck — „An Transfer schicken“ oder
 * in ein Projekt/Topic (Ziel wie bei der Schnellnotiz, zuletzt benutztes
 * vorausgewählt). Eine geteilte Adresse (ggf. mit kurzem Begleittext der
 * App) steht oben als „Als Link speichern“ mit Titelvorschlag, „Als Notiz
 * ablegen“ bleibt als zweiter Knopf; sonst Notiz/Dateien wie gehabt.
 */
export default async function ShareConfirmPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePageActor();
  const state = await getSessionState();
  const { id } = await params;
  const meta = state ? await loadShare({ userId: actor.userId, sessionId: state.sessionId }, id) : null;
  if (!meta) redirect("/teilen?status=weg");

  const [writable, places] = await Promise.all([listNoteTargets(actor), loadWritableChoices(actor, "colon")]);
  const targets = markPublicTargets(writable, places);
  const remembered = (await cookies()).get(QUICK_NOTE_TARGET_COOKIE)?.value ?? "";
  const defaultTarget = targets.some((t) => t.value === remembered) ? remembered : (targets[0]?.value ?? "");
  const text = shareText(meta);
  const url = shareUrl(meta);
  const linkShare = isLinkShare(meta);
  const suggestion = shareLinkTitleSuggestion(meta);
  const parts = (text ? 1 : 0) + meta.files.length;

  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-4`} data-testid="share-confirm">
      <h1 className="text-2xl font-semibold">Geteiltes übernehmen</h1>

      {meta.directError && (
        <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger" data-testid="share-direct-error">
          Direkt in deinen Eingang sichern hat nicht geklappt: {meta.directError} Wähle unten selbst, wohin es soll.
        </p>
      )}

      <section className="card flex flex-col gap-3" aria-label="Geteilter Inhalt">
        {text && (
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-bg p-2 font-mono text-sm" data-testid="share-text">
            <Linkified text={text} />
          </pre>
        )}
        {meta.files.length > 0 && (
          <ul className="flex flex-col gap-2" data-testid="share-files">
            {meta.files.map((f) => (
              <li key={f.key} className="flex items-center gap-3 text-sm">
                {PREVIEW.test(f.mimeType) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- geschützte Route, kein Bild-Optimierer
                  <img src={`/api/teilen/${meta.id}/${f.key.slice(1)}`} alt={f.name} className="h-14 w-14 shrink-0 cursor-zoom-in rounded border border-line object-cover" {...lightboxProps()} />
                ) : (
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded border border-line text-xs text-muted" aria-hidden>
                    Datei
                  </span>
                )}
                <span className="min-w-0 flex-1 break-all">{f.name}</span>
                <span className="shrink-0 text-xs text-muted">{formatBytes(f.size)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">Noch nichts gespeichert — wähle, wohin es soll.</p>
      </section>

      {linkShare && targets.length > 0 && (
        <section className="card flex flex-col gap-2" data-testid="share-as-link">
          <h2 className="font-semibold">Als Link speichern</h2>
          <p className="muted break-all">{url}</p>
          <ActionForm
            action={shareToPlaceAction.bind(null, meta.id)}
            submitLabel="Als Link speichern"
            submitClassName="btn-primary w-full sm:w-auto"
            resetOnSuccess={false}
            extraButtons={
              <button type="submit" name="as" value="notiz" className="btn w-full sm:w-auto" data-testid="share-as-note">
                Als Notiz ablegen
              </button>
            }
          >
            <PlacePicker
              id="share-link-target"
              name="target"
              label="Speichern in"
              projects={places}
              defaultValue={defaultTarget}
              testId="share-link-target"
              fallback={
                <div>
                  <label htmlFor="share-link-target" className="label">
                    Speichern in
                  </label>
                  <select id="share-link-target" name="target" className="input" defaultValue={defaultTarget} required>
                    {targets.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              }
            />
            <div>
              <label htmlFor="share-link-title" className="label">
                Titel des Links <span className="font-normal text-muted">(optional)</span>
              </label>
              <input id="share-link-title" name="title" className="input" maxLength={200} placeholder={suggestion ?? ""} enterKeyHint="done" />
              {suggestion && (
                <p className="mt-1 break-words text-xs text-muted" data-testid="share-link-suggestion">
                  Leer lassen für „{suggestion}“
                </p>
              )}
            </div>
          </ActionForm>
        </section>
      )}

      <section className="card flex flex-col gap-2">
        <h2 className="font-semibold">An Transfer schicken</h2>
        <p className="muted">Sofort auf deinen anderen Geräten sichtbar{parts > 1 ? ` (${parts} Einträge)` : ""}.</p>
        <ActionForm action={shareToTransferAction.bind(null, meta.id)} submitLabel="An Transfer schicken" submitClassName={linkShare ? "btn w-full sm:w-auto" : "btn-primary w-full sm:w-auto"}>
          {null}
        </ActionForm>
      </section>

      {!linkShare && (
      <section className="card flex flex-col gap-2">
        <h2 className="font-semibold">In ein Projekt oder Topic</h2>
        {targets.length === 0 ? (
          <p className="muted">Du hast nirgends Schreibrecht.</p>
        ) : (
          <ActionForm
            action={shareToPlaceAction.bind(null, meta.id)}
            submitLabel={text ? (meta.files.length ? "Als Notiz und Dateien ablegen" : "Als Notiz ablegen") : "Als Datei ablegen"}
            submitClassName="btn w-full sm:w-auto"
            resetOnSuccess={false}
            extraButtons={
              // Adresse in einem längeren Text: Notiz ist Standard, Link geht trotzdem.
              url ? (
                <button type="submit" name="as" value="link" className="btn w-full sm:w-auto" data-testid="share-place-as-link">
                  Nur die Adresse als Link speichern
                </button>
              ) : null
            }
          >
            <PlacePicker
              id="share-target"
              name="target"
              label="Ablegen in"
              projects={places}
              defaultValue={defaultTarget}
              testId="share-target"
              publicNotice={parts > 1 ? "many" : "one"}
              fallback={
                <div>
                  <label htmlFor="share-target" className="label">
                    Ablegen in
                  </label>
                  <select id="share-target" name="target" className="input" defaultValue={defaultTarget} required>
                    {targets.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              }
            />
            {text && (
              <div>
                <label htmlFor="share-title" className="label">
                  Titel der Notiz <span className="font-normal text-muted">(optional)</span>
                </label>
                <input id="share-title" name="title" className="input" maxLength={200} defaultValue={meta.title.slice(0, 200)} placeholder="sonst erste Zeile" enterKeyHint="done" />
              </div>
            )}
          </ActionForm>
        )}
      </section>
      )}

      <form action={discardShareAction.bind(null, meta.id)}>
        <button type="submit" className="btn-danger">
          Verwerfen
        </button>
      </form>
    </div>
  );
}
