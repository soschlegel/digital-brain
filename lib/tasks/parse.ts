/**
 * Aufgaben in Markdown — reine Funktionen (ohne Datenbank), geprüft in
 * tests/tasks/parse.test.ts.
 *
 * Eine Aufgabe ist eine GFM-Aufgabenzeile `- [ ] Text` bzw. `- [x] Text`
 * (auch `*`, `+`, `1.`, eingerückt oder im Zitat). Zeilen in Codeblöcken
 * zählen nicht. Die Notiz bleibt die einzige Wahrheit: Abhaken ändert genau
 * das Zeichen zwischen den Klammern.
 */

export type ParsedTask = {
  /** Zeile (0-basiert) in der Notiz. */
  line: number;
  /** Reihenfolge unter den Aufgaben (0, 1, …). */
  position: number;
  /** Index des Zeichens zwischen den Klammern innerhalb der Zeile. */
  checkIndex: number;
  done: boolean;
  /** Text nach der Checkbox, wie geschrieben. */
  text: string;
  normText: string;
  /** `@Wort` wie geschrieben (ohne @) — auch markierte Zeitangaben (`@morgen`); die trennt erst `readTaskDates` (due.ts). */
  mentions: string[];
};

const TASK_RE = /^((?:[ \t]*>[ \t]?)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+)\[([ xX])\](?:[ \t]+(.*))?$/;
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;
/** Auch `@Zeitangabe` (lib/tasks/due.ts) beginnt so; nicht in E-Mail-Adressen. */
export const MENTION_RE = /(?<![\p{L}\p{N}._%+-])@([\p{L}\p{N}][\p{L}\p{N}._-]*)/gu;

/** Titel der Sammel-Notiz je Ort, in die die Schnelleingabe schreibt. */
export const TASK_COLLECTION_TITLE = "Aufgaben";
export const TASK_TEXT_MAX = 500;

export function normalizeTaskText(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

export function extractMentions(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(MENTION_RE)) {
    const name = m[1].replace(/[._-]+$/, "");
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/** Alle Aufgabenzeilen einer Notiz (ohne Codeblöcke, ohne leere `- [ ]`). */
export function parseTasks(markdown: string): ParsedTask[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: ParsedTask[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = FENCE_RE.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^\s{0,3}[`~]+\s*$/.test(line)) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    const m = TASK_RE.exec(line);
    if (!m) continue;
    const text = (m[3] ?? "").trim();
    if (!text) continue;
    out.push({
      line: i,
      position: out.length,
      checkIndex: m[1].length + 1,
      done: m[2] !== " ",
      text,
      normText: normalizeTaskText(text),
      mentions: extractMentions(text),
    });
  }
  return out;
}

/** Ersetzt den Aufgabentext genau dieser Zeile; Einrückung, Listenzeichen und Häkchen bleiben. */
export function setTaskLineText(markdown: string, task: Pick<ParsedTask, "line" | "checkIndex" | "text">, text: string): string {
  const lines = markdown.split("\n");
  const line = lines[task.line] ?? "";
  const at = line.indexOf(task.text, task.checkIndex + 2);
  if (at < 0 || /[\r\n]/.test(text)) throw new Error("Aufgabenzeile passt nicht.");
  lines[task.line] = line.slice(0, at) + text + line.slice(at + task.text.length);
  return lines.join("\n");
}

/** Setzt das Häkchen genau dieser Zeile; alles andere bleibt Zeichen für Zeichen gleich. */
export function setTaskLineDone(markdown: string, task: Pick<ParsedTask, "line" | "checkIndex">, done: boolean): string {
  const lines = markdown.split("\n");
  const line = lines[task.line];
  if (line === undefined || !/^[ xX]$/.test(line[task.checkIndex] ?? "")) throw new Error("Aufgabenzeile passt nicht.");
  lines[task.line] = line.slice(0, task.checkIndex) + (done ? "x" : " ") + line.slice(task.checkIndex + 1);
  return lines.join("\n");
}

/** Text für eine neue Aufgabe: eine Zeile, ohne schon getipptes `- [ ]`. */
export function cleanNewTaskText(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:[-*+]\s+)?\[[ xX]?\]\s*/, "")
    .trim();
}

/**
 * Hängt eine Aufgabenzeile an. Endet die Notiz mit einer Aufgabenliste, kommt
 * die Zeile direkt darunter (eine Liste), sonst nach einer Leerzeile.
 */
export function appendTaskLine(markdown: string, text: string): { content: string; line: number } {
  const base = markdown.replace(/\s+$/, "");
  const entry = `- [ ] ${text}`;
  if (!base) return { content: `${entry}\n`, line: 0 };
  const lines = base.split("\n");
  const last = lines[lines.length - 1];
  const sep = TASK_RE.test(last) ? "\n" : "\n\n";
  const content = `${base}${sep}${entry}\n`;
  return { content, line: content.split("\n").length - 2 };
}

// ---------------------------------------------------------------------------
// Stabile Kennung: alte Index-Zeilen den neuen Aufgaben zuordnen
// ---------------------------------------------------------------------------

export type IndexedTask = { id: string; normText: string; position: number };

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = ` ${s} `;
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Ähnlichkeit 0…1 (Dice-Koeffizient über Zeichenpaare). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  let common = 0;
  let total = 0;
  for (const [g, n] of A) {
    common += Math.min(n, B.get(g) ?? 0);
    total += n;
  }
  for (const n of B.values()) total += n;
  return total === 0 ? 0 : (2 * common) / total;
}

export const RENAME_SIMILARITY = 0.5;

/**
 * Ordnet jeder neuen Aufgabe die Id einer bisherigen zu (oder null = neu).
 *  1. Gleicher normalisierter Text, in Reihenfolge (auch bei Duplikaten,
 *     Einfügen und Umstellen).
 *  2. Übrige paarweise nach Ähnlichkeit ≥ 0,5 (Umbenennen, Tippfehler);
 *     bei Gleichstand gewinnt die näher liegende Position.
 * Was übrig bleibt, ist neu bzw. gelöscht. Grenze: Ein völlig neu
 * geschriebener Text gilt als neue Aufgabe.
 */
export function reconcileTasks(previous: readonly IndexedTask[], next: readonly Pick<ParsedTask, "normText" | "position">[]): Array<string | null> {
  const ids: Array<string | null> = next.map(() => null);
  const used = new Set<string>();
  const byText = new Map<string, IndexedTask[]>();
  for (const p of [...previous].sort((a, b) => a.position - b.position)) {
    const list = byText.get(p.normText) ?? [];
    list.push(p);
    byText.set(p.normText, list);
  }
  next.forEach((n, i) => {
    const cand = byText.get(n.normText)?.find((p) => !used.has(p.id));
    if (cand) {
      ids[i] = cand.id;
      used.add(cand.id);
    }
  });
  const pairs: Array<{ i: number; id: string; score: number; dist: number }> = [];
  next.forEach((n, i) => {
    if (ids[i]) return;
    for (const p of previous) {
      if (used.has(p.id)) continue;
      const score = similarity(n.normText, p.normText);
      if (score >= RENAME_SIMILARITY) pairs.push({ i, id: p.id, score, dist: Math.abs(p.position - n.position) });
    }
  });
  pairs.sort((a, b) => b.score - a.score || a.dist - b.dist);
  for (const pr of pairs) {
    if (ids[pr.i] || used.has(pr.id)) continue;
    ids[pr.i] = pr.id;
    used.add(pr.id);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Zuständigkeit
// ---------------------------------------------------------------------------

function nameKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

type MemberName = { id: string; name: string | null; email: string };

function membersNamed<T extends MemberName>(name: string, members: readonly T[]): T[] {
  const key = nameKey(name);
  if (!key) return [];
  return members.filter((u) => {
    const keys = [nameKey(u.email.split("@")[0] ?? "")];
    if (u.name) keys.push(nameKey(u.name), nameKey(u.name.trim().split(/\s+/)[0] ?? ""));
    return keys.includes(key);
  });
}

/** Heißt jemand so? Auch mehrdeutig: Dann ist eine Person gemeint, nur nicht welche. */
export function isMemberName(name: string, members: readonly MemberName[]): boolean {
  return membersNamed(name, members).length > 0;
}

/**
 * `@Name` → Nutzer-Ids. Verglichen wird mit dem Anzeigenamen (ganz, ohne
 * Leerzeichen), seinem ersten Wort und dem Teil vor dem @ der E-Mail —
 * Groß-/Kleinschreibung und Akzente egal. Nur eindeutige Treffer zählen.
 */
export function resolveMentions(mentions: readonly string[], members: readonly MemberName[]): string[] {
  const out: string[] = [];
  for (const m of mentions) {
    const hits = membersNamed(m, members);
    if (hits.length === 1 && !out.includes(hits[0].id)) out.push(hits[0].id);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Herkunft einer Zeile (Bezugszeitpunkt relativer Zeitangaben)
// ---------------------------------------------------------------------------

/**
 * Wann ist eine Zeile entstanden? Versionen neueste zuerst; gesucht wird die
 * älteste Version einer ununterbrochenen Reihe (ab der neuesten), die die
 * Zeile enthält. Fehlt sie schon in der neuesten Version: `fallback`.
 * Grenze: zusammengefasste automatische Stände tragen den Zeitpunkt ihrer
 * Anlage (bis zu 10 Minuten früher als die Änderung).
 */
export function lineOrigin(versions: ReadonlyArray<{ createdAt: Date; lines: ReadonlySet<string> }>, line: string, fallback: Date): Date {
  const key = line.trim();
  let origin: Date | null = null;
  for (const v of versions) {
    if (!v.lines.has(key)) break;
    origin = v.createdAt;
  }
  return origin ?? fallback;
}

export function versionLines(content: string, title?: string): Set<string> {
  const set = new Set(content.split("\n").map((l) => l.trim()));
  if (title) set.add(title.trim());
  return set;
}
