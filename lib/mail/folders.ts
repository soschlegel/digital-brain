/**
 * Ordner bzw. Gmail-Labels des Posteingangs (rein, ohne Netz).
 *
 * - Gewählt werden bis zu MAIL_FOLDERS_MAX Ordner aus der Liste des Servers
 *   (IMAP LIST), je Ordner optional „Unterordner einschließen“. Verschachtelte
 *   Namen trennt das Zeichen, das der Server je Ordner meldet (Gmail: „/“,
 *   z. B. `Brain/Rechnungen`); Systemordner wie `[Gmail]` ohne Inhalt
 *   (`\Noselect`) sind nicht wählbar.
 * - Namen kommen von imapflow schon aus Modified-UTF-7 dekodiert (lesbar).
 *   Sie bleiben Nutzereingabe: Länge begrenzt, keine Steuerzeichen, in der
 *   Oberfläche nur als Text.
 * - Beim Abruf werden die Ordner gegen die aktuelle Liste aufgelöst
 *   (`expandFolders`): verschwundene werden gemeldet, Unterordner kommen
 *   dazu, insgesamt höchstens MAIL_FOLDERS_EXPANDED_MAX.
 */
import { z } from "zod";

export const MAIL_FOLDERS_MAX = 10;
/** Mit Unterordnern werden höchstens so viele Ordner abgefragt. */
export const MAIL_FOLDERS_EXPANDED_MAX = 20;
export const MAIL_FOLDER_PATH_MAX = 500;

export type FolderSpec = { path: string; delimiter: string | null; subfolders: boolean };
export type ServerFolder = { path: string; delimiter: string | null; selectable: boolean };

const pathSchema = z
  .string()
  .min(1)
  .max(MAIL_FOLDER_PATH_MAX)
  .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "Ordnername enthält ungültige Zeichen.");

export const folderSpecSchema = z.object({
  path: pathSchema,
  delimiter: z.string().max(1).nullable().default(null),
  subfolders: z.boolean().default(false),
});

/** Gespeicherte Liste lesen; Unbrauchbares fällt weg (die Spalte ist JSON). */
export function parseFolderSpecs(raw: unknown): FolderSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: FolderSpec[] = [];
  for (const item of raw) {
    const r = folderSpecSchema.safeParse(item);
    if (r.success && !out.some((f) => f.path === r.data.path)) out.push(r.data);
    if (out.length >= MAIL_FOLDERS_MAX) break;
  }
  return out;
}

/** Ist `child` ein Unterordner von `parent` (beliebig tief)? */
export function isSubfolder(child: string, parent: string, delimiter: string | null): boolean {
  return Boolean(delimiter) && child.length > parent.length + 1 && child.startsWith(parent + delimiter);
}

/** Findet einen Ordner der Liste (INBOX ohne Rücksicht auf Groß-/Kleinschreibung, wie im Standard). */
export function findFolder(list: ServerFolder[], path: string): ServerFolder | undefined {
  return list.find((f) => f.path === path) ?? (path.toUpperCase() === "INBOX" ? list.find((f) => f.path.toUpperCase() === "INBOX") : undefined);
}

/**
 * Gewählte Ordner gegen die Liste des Servers: wirklich abzufragende Ordner
 * (mit Unterordnern, ohne Doppelte, begrenzt), dazu verschwundene und
 * wegen der Grenze ausgelassene.
 */
export function expandFolders(specs: FolderSpec[], list: ServerFolder[]): { paths: string[]; missing: string[]; capped: number } {
  const paths: string[] = [];
  const missing: string[] = [];
  let capped = 0;
  const add = (p: string) => {
    if (paths.includes(p)) return;
    if (paths.length >= MAIL_FOLDERS_EXPANDED_MAX) capped++;
    else paths.push(p);
  };
  for (const spec of specs) {
    const own = findFolder(list, spec.path);
    if (!own) missing.push(spec.path);
    else if (own.selectable) add(own.path);
    if (spec.subfolders) {
      const delimiter = own?.delimiter ?? spec.delimiter;
      for (const f of list) if (f.selectable && isSubfolder(f.path, own?.path ?? spec.path, delimiter)) add(f.path);
    }
  }
  return { paths, missing, capped };
}

/** Anzeige eines Ordners: verschachtelt mit „ › “ statt des Trennzeichens. */
export function folderLabel(path: string, delimiter: string | null): string {
  const shown = delimiter ? path.split(delimiter).join(" › ") : path;
  return shown.length > 120 ? `${shown.slice(0, 119)}…` : shown;
}

/**
 * Kennung einer Mail in Adressen:
 * `<Postfach-Id>.<Ordner base64url>.<UIDVALIDITY>-<UID>` (UIDs gelten nur je
 * Postfach und Ordner und zusammen mit UIDVALIDITY). Die Postfach-Id prüft
 * der Dienst gegen die eigenen Postfächer.
 */
/** Größte Länge einer Mail-Kennung, passend zum Muster in `parseMailRef` (100 + 700 + 20 + 10 + Trennzeichen). */
export const MAIL_REF_MAX = 840;

export function mailRef(accountId: string, folder: string, uidValidity: string, uid: number): string {
  return `${accountId}.${Buffer.from(folder, "utf8").toString("base64url")}.${uidValidity}-${uid}`;
}

export function parseMailRef(ref: string): { accountId: string; folder: string; uidValidity: string; uid: number } | null {
  const m = /^([a-z0-9]{1,100})\.([A-Za-z0-9_-]{1,700})\.(\d{1,20})-(\d{1,10})$/i.exec(ref.trim());
  if (!m) return null;
  const folder = Buffer.from(m[2], "base64url").toString("utf8");
  if (!pathSchema.safeParse(folder).success || folder.includes("�")) return null;
  const uid = Number(m[4]);
  return uid > 0 && uid <= 4294967295 ? { accountId: m[1], folder, uidValidity: m[3], uid } : null;
}
