/**
 * Geteiltes (lib/share/staging.ts) nach Bestätigung übernehmen: in den
 * Transfer oder als Notiz/Dateien in ein Projekt/Topic. Rechte prüfen die
 * vorhandenen Dienste (createNote/createFile über lib/access; Transfer
 * gehört immer dem Nutzer selbst). Bereits Übernommenes wird in meta.json
 * vermerkt — schlägt ein Teil fehl (z. B. Kontingent), legt ein zweiter
 * Versuch nichts doppelt an.
 */
import type { Actor } from "@/lib/access/types";
import { BOOKMARK_DESCRIPTION_MAX, DuplicateBookmarkError } from "@/lib/bookmarks/service";
import { embeddedUrlIn, singleUrlIn, tryNormalizeBookmarkUrl } from "@/lib/bookmarks/url";
import { createFile } from "@/lib/content/files";
import { maxUploadBytes } from "@/lib/content/storage";
import { createFileDrop, createTextDrop } from "@/lib/drops/service";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { chooseBookmarkTitle } from "@/lib/bookmarks/title";
import { createQuickBookmark, createQuickNote, parseTargetValue } from "@/lib/overview/service";

import { deleteShare, loadShare, openSharedFile, saveShareMeta, type ShareMeta, type ShareOwner } from "./staging";

/**
 * Ein Text aus Titel, Text und Adresse — ohne Doppelungen (Android schickt
 * den Link oft zusätzlich im Text, der Titel steht oft schon darin).
 */
export function shareText(meta: Pick<ShareMeta, "title" | "text" | "url">): string {
  const title = meta.title.trim();
  const text = meta.text.trim();
  const url = meta.url.trim();
  const parts: string[] = [];
  if (title && !text.includes(title) && title !== url) parts.push(title);
  if (text) parts.push(text);
  if (url && !text.includes(url)) parts.push(url);
  return parts.join("\n\n");
}

/** Titel für eine Notiz aus dem Geteilten (sonst bildet createQuickNote ihn aus dem Text). */
export function shareTitle(meta: Pick<ShareMeta, "title">): string {
  return meta.title.trim().slice(0, 200);
}

/**
 * Adresse im Geteilten, falls es als Link taugt: das Feld `url`, ein Text,
 * der nur aus einer Adresse besteht, oder ein Text mit genau einer Adresse
 * darin (so teilen z. B. Shop-Apps: „Angebot: … https://…“). Nur ohne
 * Dateien (sonst wäre unklar, was mit ihnen geschieht).
 */
export function shareUrl(meta: Pick<ShareMeta, "text" | "url" | "files">): string | null {
  if (meta.files.length > 0) return null;
  return tryNormalizeBookmarkUrl(meta.url) ?? singleUrlIn(meta.text) ?? embeddedUrlIn(meta.text)?.url ?? null;
}

/**
 * Bis zu dieser Länge des Begleittexts gilt ein Geteiltes mit einer Adresse
 * als „Link mit Kommentar der teilenden App“ und wird standardmäßig als
 * Link gespeichert. Längerer Text ist eher Inhalt — dann wie bisher Notiz.
 */
export const LINK_SHARE_TEXT_MAX = 500;

/**
 * Soll „In ein Projekt oder Topic“ das Geteilte als Link speichern? Ja, wenn
 * es genau eine Adresse und keine Dateien enthält und der übrige Text kurz
 * ist (Titel/Begleitsatz der teilenden App). So landet eine geteilte
 * Adresse nicht mehr als Notiz, die nur aus der Adresse besteht.
 */
export function isLinkShare(meta: Pick<ShareMeta, "title" | "text" | "url" | "files">): boolean {
  if (!shareUrl(meta)) return false;
  return shareLinkDescription(meta, "").length <= LINK_SHARE_TEXT_MAX;
}

/**
 * Vorschlag für den Titel des Links (ohne Abruf der Seite): geteilter
 * Titel, sonst Anfang des Texts, sonst lesbare Adresse — siehe
 * lib/bookmarks/title.ts. Dasselbe wählt createBookmark bei leerem Titel.
 */
export function shareLinkTitleSuggestion(meta: Pick<ShareMeta, "title" | "text" | "url" | "files">): string | null {
  const url = shareUrl(meta);
  if (!url) return null;
  return chooseBookmarkTitle({ url, sharedTitle: meta.title, sharedText: shareLinkDescription(meta, "") }).title;
}

/** Begleittext für die Beschreibung des Links: der geteilte Text ohne die Adresse und ohne den Titel. */
export function shareLinkDescription(meta: Pick<ShareMeta, "title" | "text">, title: string): string {
  const rest = embeddedUrlIn(meta.text)?.rest ?? (singleUrlIn(meta.text) ? "" : meta.text.trim());
  return rest === title.trim() || rest === meta.title.trim() ? "" : rest.slice(0, BOOKMARK_DESCRIPTION_MAX);
}

async function requireShare(actor: Actor, owner: ShareOwner, id: string): Promise<ShareMeta> {
  // Der handelnde Akteur muss der Besitzer sein (Sitzung prüft loadShare).
  if (actor.userId !== owner.userId) throw new NotFoundError("Das Geteilte ist nicht mehr vorhanden.");
  const meta = await loadShare(owner, id);
  if (!meta) throw new NotFoundError("Das Geteilte ist nicht mehr vorhanden (abgelaufen oder schon übernommen).");
  return meta;
}

/** In den Transfer: Text als ein Eintrag, jede Datei als eigener. */
export async function shareToTransfer(actor: Actor, owner: ShareOwner, id: string, opts: { deviceLabel?: string | null } = {}): Promise<{ count: number }> {
  const meta = await requireShare(actor, owner, id);
  let count = 0;
  const text = shareText(meta);
  if (text && !meta.textDone) {
    await createTextDrop(actor, { text, deviceLabel: opts.deviceLabel ?? undefined });
    meta.textDone = true;
    await saveShareMeta(meta);
    count++;
  }
  for (const file of meta.files) {
    if (file.done) continue;
    await createFileDrop(actor, { name: file.name, mimeType: file.mimeType, content: openSharedFile(meta, file), deviceLabel: opts.deviceLabel ?? undefined });
    file.done = true;
    await saveShareMeta(meta);
    count++;
  }
  await deleteShare(id);
  return { count };
}

export type ShareBookmarkResult = { bookmarkId: string; projectId: string; topicId: string | null; title: string; duplicate: boolean };

/**
 * „Als Link speichern“: die geteilte Adresse als Link ins Ziel (wie bei der
 * Schnellnotiz). Titel aus dem Formular; leer = automatisch gewählt aus dem
 * geteilten Titel, dem Text bzw. der Adresse (lib/bookmarks/title.ts) und
 * als automatisch gemerkt, damit ein späterer Abruf ihn verbessern darf.
 * Ist die Adresse dort schon gespeichert, wird nichts doppelt angelegt — das
 * Ergebnis zeigt dann auf den vorhandenen Link (`duplicate`).
 */
export async function shareToBookmark(actor: Actor, owner: ShareOwner, id: string, input: { target: string; title?: string }): Promise<ShareBookmarkResult> {
  const place = parseTargetValue(input.target);
  if (!place) throw new ValidationError("Bitte ein Ziel wählen.");
  const meta = await requireShare(actor, owner, id);
  const url = shareUrl(meta);
  if (!url) throw new ValidationError("Das Geteilte enthält keine einzelne Web-Adresse.");
  const title = (input.title ?? "").trim().slice(0, 200);
  let result: ShareBookmarkResult;
  try {
    const b = await createQuickBookmark(actor, {
      target: input.target,
      url,
      title,
      sharedTitle: meta.title,
      // Gleicht der Text dem (eigenen oder geteilten) Titel, wäre er doppelt.
      description: shareLinkDescription(meta, title || meta.title),
    });
    result = { bookmarkId: b.id, projectId: b.projectId, topicId: b.topicId, title: b.title, duplicate: false };
  } catch (err) {
    if (!(err instanceof DuplicateBookmarkError)) throw err;
    result = { bookmarkId: err.existing.id, ...place, title: err.existing.title, duplicate: true };
  }
  await deleteShare(id);
  return result;
}

/** „name.ext“ → „name (2).ext“ */
export function numberedName(name: string, n: number): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}

export type SharePlaceResult = { kind: "place"; projectId: string; topicId: string | null; noteId: string | null; noteTitle: string | null; fileIds: string[] };

/**
 * In ein Projekt/Topic (`target` wie bei der Schnellnotiz: „projektId“ bzw.
 * „projektId:topicId“): Text als Notiz, Dateien in den Ordner-Wurzel des
 * Orts (gleicher Name vorhanden → „name (2).ext“).
 *
 * `as`: „link“ = als Link speichern (shareToBookmark), „notiz“ = immer als
 * Notiz. Ohne Angabe entscheidet `isLinkShare`: Eine geteilte Adresse mit
 * höchstens kurzem Begleittext wird ein Link statt einer Notiz, die nur aus
 * der Adresse besteht. Nichts geht verloren: Der Text wird die Beschreibung.
 */
export async function shareToPlace(
  actor: Actor,
  owner: ShareOwner,
  id: string,
  input: { target: string; title?: string; as?: "link" | "notiz" },
): Promise<SharePlaceResult | ({ kind: "link" } & ShareBookmarkResult)> {
  const place = parseTargetValue(input.target);
  if (!place) throw new ValidationError("Bitte ein Ziel wählen.");
  const meta = await requireShare(actor, owner, id);
  if (input.as === "link" || (input.as !== "notiz" && isLinkShare(meta))) {
    return { kind: "link", ...(await shareToBookmark(actor, owner, id, input)) };
  }
  const result: SharePlaceResult = { kind: "place", ...place, noteId: null, noteTitle: null, fileIds: [] };
  const text = shareText(meta);
  if (text && !meta.textDone) {
    const note = await createQuickNote(actor, { target: input.target, title: (input.title ?? "").trim() || shareTitle(meta), content: text });
    result.noteId = note.id;
    result.noteTitle = note.title;
    meta.textDone = true;
    await saveShareMeta(meta);
  }
  for (const file of meta.files) {
    if (file.done) continue;
    let created: { id: string } | null = null;
    for (let n = 1; !created; n++) {
      try {
        created = await createFile(actor, {
          projectId: place.projectId,
          topicId: place.topicId,
          folder: "",
          name: n === 1 ? file.name : numberedName(file.name, n),
          mimeType: file.mimeType,
          content: openSharedFile(meta, file),
          // Wie bei der Transfer-Übernahme: höchstens die größere der beiden Grenzen.
          maxBytes: Math.max(maxUploadBytes(), file.size),
        });
      } catch (err) {
        if (!(err instanceof ConflictError) || n >= 20) throw err;
      }
    }
    result.fileIds.push(created.id);
    file.done = true;
    await saveShareMeta(meta);
  }
  await deleteShare(id);
  return result;
}
