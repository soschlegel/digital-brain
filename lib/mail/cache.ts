/**
 * Kurzer Zwischenspeicher der Kopfzeilen im Arbeitsspeicher des
 * Server-Prozesses — bewusst NICHT in der Datenbank: Mail-Inhalte sollen nie
 * dauerhaft liegen, und nach einem Neustart ist er einfach leer.
 *
 * Je Nutzer und Postfach ein Eintrag (die zusammengeführte Liste der gewählten Ordner),
 * höchstens CACHE_TTL_MS alt und nur gültig für denselben Stand der
 * Verbindung (`fingerprint`: Konto-Id und Änderungszeit). „Aktualisieren“,
 * Speichern und „Verbindung entfernen“ leeren ihn. Er enthält nur, was die
 * Liste zeigt (Absender, Betreff, Datum, Größe, Ordner) und was die
 * Verlaufsbildung braucht (Message-ID, In-Reply-To/References, Adressen der
 * Teilnehmer) — nie Text oder Anhänge.
 */
import type { MailAddress } from "./text";

export const CACHE_TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 2500;

/** Eine Mail der Liste; dieselbe Mail (gleiche Message-ID) in mehreren Ordnern nur einmal. */
export type MailListItem = {
  /** Kennung zum Öffnen (lib/mail/folders.ts, mailRef) — aus dem ersten Ordner. */
  ref: string;
  subject: string;
  from: MailAddress[];
  date: Date | null;
  size: number;
  hasAttachments: boolean;
  /** Prüfwert für „schon übernommen“ (lib/mail/text.ts, messageKeyOf). */
  messageKey: string;
  /** Alle gewählten Ordner/Labels, in denen die Mail liegt. */
  folders: string[];
  /**
   * Nur für die Verlaufsbildung (lib/mail/thread.ts), nur hier im Speicher:
   * Message-ID, Verweise (begrenzt), Adressen der Teilnehmer (klein,
   * begrenzt) und die Verlaufs-Kennung des Servers, falls er eine liefert.
   */
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  participants: string[];
  threadHint: string | null;
};

export type CachedInbox = {
  items: MailListItem[];
  /** Abgefragte Ordner mit Trennzeichen (für Anzeige und Filter). */
  folders: Array<{ path: string; delimiter: string | null; total: number }>;
  /** Gewählte, aber nicht (mehr) vorhandene Ordner. */
  missing: string[];
  /** Wegen der Obergrenze ausgelassene Ordner. */
  capped: number;
  /** Ältere Mails wurden je Ordner nicht mehr geholt. */
  truncated: boolean;
};

type Entry = { fingerprint: string; at: number; value: CachedInbox };

const entries = new Map<string, Entry>();

// Schlüssel „<userId>:<postfachId>“ — je Postfach ein Eintrag.
const key = (userId: string, accountId: string) => `${userId}:${accountId}`;

export function getCachedInbox(userId: string, accountId: string, fingerprint: string, now = Date.now()): { value: CachedInbox; at: Date } | null {
  const e = entries.get(key(userId, accountId));
  if (!e || e.fingerprint !== fingerprint || now - e.at > CACHE_TTL_MS) return null;
  return { value: e.value, at: new Date(e.at) };
}

export function setCachedInbox(userId: string, accountId: string, fingerprint: string, value: CachedInbox, now = Date.now()): void {
  const k = key(userId, accountId);
  if (!entries.has(k) && entries.size >= MAX_ENTRIES) {
    const oldest = [...entries.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) entries.delete(oldest[0]);
  }
  entries.set(k, { fingerprint, at: now, value });
}

/** Ein Postfach bzw. (ohne `accountId`) alle Postfächer des Nutzers vergessen. */
export function clearMailCache(userId: string, accountId?: string): void {
  if (accountId) {
    entries.delete(key(userId, accountId));
    return;
  }
  for (const k of [...entries.keys()]) if (k.startsWith(`${userId}:`)) entries.delete(k);
}

/** Nur für Tests. */
export function resetMailCache(): void {
  entries.clear();
}
