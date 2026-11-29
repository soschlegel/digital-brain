/**
 * Vorschlagsliste für `@Name` im Notiz-Editor — rein, für Route und Tests.
 *
 * Eingefügt wird ein Wort, das der Aufgaben-Parser (`extractMentions`) als
 * Ganzes liest und `resolveMentions` genau dieser einen Person zuordnet.
 * Bevorzugt das, was Menschen schreiben würden: erst das erste Wort des
 * Namens, dann der Name ohne Leerzeichen, zuletzt der Teil der E-Mail vor
 * dem @. Wer sich so nicht eindeutig benennen lässt, erscheint nicht.
 */
import { extractMentions, resolveMentions } from "./parse";

export type MentionMember = { id: string; name: string | null; email: string };
export type MentionSuggestion = { id: string; label: string; token: string };

/** Zeichen, die in einem `@Namen` nicht vorkommen dürfen, entfernen. */
function clean(s: string): string {
  return s.replace(/[^\p{L}\p{N}._-]/gu, "").replace(/^[._-]+|[._-]+$/g, "");
}

/** Das einzufügende Wort für `member` (ohne @) oder null, wenn keins eindeutig ist. */
export function mentionToken(member: MentionMember, members: readonly MentionMember[]): string | null {
  const name = member.name?.trim() ?? "";
  const candidates = [name.split(/\s+/)[0] ?? "", name.replace(/\s+/g, ""), member.email.split("@")[0] ?? ""].map(clean);
  for (const token of candidates) {
    if (!token) continue;
    const parsed = extractMentions(`@${token}`);
    if (parsed.length !== 1 || parsed[0] !== token) continue;
    const ids = resolveMentions([token], members);
    if (ids.length === 1 && ids[0] === member.id) return token;
  }
  return null;
}

/** Anzeige: Name, sonst der Teil der E-Mail vor dem @ (wie in der Aufgabenliste). */
function displayName(m: MentionMember): string {
  return m.name?.trim() || (m.email.split("@")[0] ?? "");
}

/** Vorschläge für alle Mitglieder eines Ortes (ohne nicht eindeutig benennbare). */
export function mentionSuggestions(members: readonly MentionMember[]): MentionSuggestion[] {
  const out: MentionSuggestion[] = [];
  for (const m of members) {
    const token = mentionToken(m, members);
    if (token) out.push({ id: m.id, label: displayName(m), token });
  }
  return out;
}

/** Für den Vergleich beim Tippen: klein, ohne Akzente. */
function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Passende Vorschläge zu dem, was nach `@` getippt wurde: Wortanfang im
 * Namen oder Anfang des Worts, das eingefügt wird. Leere Eingabe = alle.
 */
export function filterMentionSuggestions<T extends { label: string; token: string }>(items: readonly T[], typed: string): T[] {
  const q = fold(typed);
  if (!q) return [...items];
  return items.filter((i) => fold(i.token).startsWith(q) || fold(i.label).split(/[\s._-]+/).some((w) => w.startsWith(q)));
}

/**
 * Steht der Cursor hinter einem begonnenen `@Namen`? Text der Zeile bis zum
 * Cursor → getipptes Wort (ohne @) oder null. Wie der Parser: Vor dem @ darf
 * kein Buchstabe, keine Ziffer und keins von `._%+-` stehen (E-Mail-Adressen).
 */
export function mentionQueryBefore(textBefore: string): { from: number; typed: string } | null {
  const m = /(?<![\p{L}\p{N}._%+-])@([\p{L}\p{N}._-]*)$/u.exec(textBefore);
  if (!m) return null;
  return { from: m.index, typed: m[1] };
}
