/**
 * Adressen in einer öffentlich geteilten Notiz — rein, testbar
 * (tests/shares/render.test.ts). Grundsatz: Die öffentliche Seite verrät
 * nichts über die Instanz. Deshalb wird jede Adresse geprüft
 * (`publicUrlResolver`, als `resolveUrl` der Markdown-Komponente):
 *
 * - Anker (`#…`) bleiben (Sprünge innerhalb der Seite, Fußnoten).
 * - Verweise auf Dateien, die für diese Freigabe ausgeliefert werden dürfen
 *   (`files`, siehe lib/shares/public.ts), werden auf
 *   `/s/<token>/datei/<id>` umgeschrieben — Bilder eingebettet (nur
 *   Rasterbilder), alles andere als Download-Link.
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

export type PublicFileKind = "image" | "download";

export type PublicUrlContext = {
  token: string;
  /** Datei-Id → wie sie ausgeliefert wird. Nur hier genannte Dateien erscheinen. */
  files: ReadonlyMap<string, PublicFileKind>;
  /** Herkünfte der App (AUTH_URL/PUBLIC_URL): absolute Adressen dorthin gelten als intern. */
  origins: readonly string[];
};

export function publicFileHref(token: string, fileId: string): string {
  return `/s/${token}/datei/${encodeURIComponent(fileId)}`;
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
