/**
 * Adressen und Zeichnungen auf öffentlichen Seiten — rein, testbar
 * (tests/shares/shares.test.ts). Grundsatz: Die öffentliche Seite verrät
 * nichts über die Instanz. Deshalb wird jede Adresse geprüft
 * (`publicUrlResolver`, als `resolveUrl` der Markdown-Komponente):
 *
 * - Anker (`#…`) bleiben (Sprünge innerhalb der Seite, Fußnoten).
 * - Verweise auf Dateien, die für diese Freigabe ausgeliefert werden dürfen
 *   (`files`, siehe lib/shares/public.ts), werden auf
 *   `/s/<token>/datei/<id>` umgeschrieben — Bilder eingebettet (nur
 *   Rasterbilder), alles andere als Download-Link.
 * - Im geteilten Topic werden Verweise auf Einträge, die es selbst zeigt
 *   (`entries`), zu `/s/<token>/eintrag/<art>/<id>`.
 * - Alle anderen internen Adressen (`/verweis/…`, `/projekte/…`, `/api/…`,
 *   relative Pfade, absolute Adressen der eigenen Herkunft) → `null`: Der
 *   Link wird zu reinem Text, ein Bild zu seinem Alternativtext. So stehen
 *   keine Projekt-/Topic-Kurznamen, Ids oder Pfade im HTML.
 * - Externe Links (`http(s)`, `mailto:`) bleiben; die Markdown-Komponente
 *   öffnet sie mit `rel="noopener noreferrer nofollow"`.
 * - Externe Bilder werden NICHT geladen (Alternativtext): Abrufende sollen
 *   nicht ungefragt Dritten ihre Adresse schicken, und die Seite bleibt
 *   unabhängig davon, was fremde Server liefern.
 */
import { referenceOfUrl } from "@/lib/content/reference-parse";

import { SHARE_SEGMENT, type PublicEntryType } from "./kinds";

export type PublicFileKind = "image" | "download";

export type PublicUrlContext = {
  token: string;
  /** Datei-Id → wie sie ausgeliefert wird. Nur hier genannte Dateien erscheinen. */
  files: ReadonlyMap<string, PublicFileKind>;
  /** Einträge des geteilten Topics (`publicEntryKey`), auf die verlinkt werden darf; fehlt = keine. */
  entries?: ReadonlySet<string>;
  /** Herkünfte der App (AUTH_URL/PUBLIC_URL): absolute Adressen dorthin gelten als intern. */
  origins: readonly string[];
};

export function publicFileHref(token: string, fileId: string): string {
  return `/s/${token}/datei/${encodeURIComponent(fileId)}`;
}

/** Start der HTML-Vorschau (leitet auf eine Adresse ohne Token weiter). */
export function publicPreviewHref(token: string, fileId: string): string {
  return `/s/${token}/vorschau/${encodeURIComponent(fileId)}`;
}

/** Schlüssel eines Eintrags in `PublicUrlContext.entries`. */
export function publicEntryKey(type: PublicEntryType, id: string): string {
  return `${type}:${id}`;
}

/** Seite eines Eintrags im geteilten Topic. */
export function publicEntryHref(token: string, type: PublicEntryType, id: string): string {
  return `/s/${token}/eintrag/${SHARE_SEGMENT[type]}/${encodeURIComponent(id)}`;
}

export type PublicScene = { elements: unknown[]; appState: Record<string, unknown>; files: Record<string, unknown> };

/**
 * Excalidraw-Szene für Besucher: nur, was die Zeichnung zeigt. Gespeichert
 * sind auch gelöschte Elemente (samt Text und Bildern, für „Rückgängig“ und
 * Zusammenführen), Adressen an Elementen und eigene Daten — nichts davon
 * gehört nach draußen. Unlesbares ergibt eine leere Zeichnung.
 */
export function publicScene(content: string): PublicScene {
  let data: { elements?: unknown; appState?: Record<string, unknown>; files?: Record<string, unknown> };
  try {
    data = JSON.parse(content) as typeof data;
  } catch {
    data = {};
  }
  const all = (Array.isArray(data?.elements) ? data.elements : []) as Array<Record<string, unknown>>;
  const elements = all.filter((e) => e && !e.isDeleted).map(({ link: _l, customData: _c, ...e }) => e);
  const used = new Set(elements.map((e) => e.fileId).filter((f): f is string => typeof f === "string"));
  const background = data?.appState?.viewBackgroundColor;
  return {
    elements,
    appState: typeof background === "string" ? { viewBackgroundColor: background } : {},
    files: Object.fromEntries(Object.entries(data?.files ?? {}).filter(([id]) => used.has(id))),
  };
}

function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function publicUrlResolver(ctx: PublicUrlContext): (url: string, kind: "link" | "image") => string | null {
  const own = new Set(ctx.origins.map((o) => originOf(o)).filter((o): o is string => o !== null));
  return (raw, kind) => {
    const url = raw.trim();
    const ref = referenceOfUrl(url, { origins: ctx.origins });
    if (ref) {
      if (kind === "link" && ctx.entries?.has(publicEntryKey(ref.type, ref.id))) return publicEntryHref(ctx.token, ref.type, ref.id);
      if (ref.type !== "FILE") return null;
      const file = ctx.files.get(ref.id);
      if (!file) return null;
      if (kind === "image" && file !== "image") return null;
      return publicFileHref(ctx.token, ref.id);
    }
    if (kind === "image") return null;
    if (url.startsWith("#") && !url.includes("/")) return url;
    if (/^mailto:/i.test(url)) return url;
    if (/^https?:\/\//i.test(url)) {
      const origin = originOf(url);
      if (!origin || own.has(origin)) return null;
      return url;
    }
    return null;
  };
}
