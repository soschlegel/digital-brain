import { requireActor } from "@/lib/auth/session";
import { INTERNAL_LENGTH_HEADER } from "@/lib/http/content-length";
import { inlineRasterType } from "@/lib/git/markdown-links";
import { readRepoFileRaw } from "@/lib/git/service";
import { apiError } from "@/lib/http/response";

/** Größte Datei für den Download über die Web-Oberfläche (größere per git clone). */
const MAX_RAW_BYTES = 50 * 1024 * 1024;
/** Größtes Bild, das inline (README-Anzeige) ausgeliefert wird. */
const MAX_INLINE_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * Datei aus einem Repo herunterladen (Sitzung, mind. VIEWER). Grundsätzlich
 * als Anhang und mit `nosniff`/Sandbox — Inhalte aus Repos werden nie als
 * HTML/SVG im Kontext der App ausgeliefert.
 *
 * Ausnahme `anzeige=1` (Bilder im README/Markdown): inline NUR, wenn Endung
 * und Dateisignatur dasselbe Rasterformat ergeben (PNG, JPEG, GIF, WebP —
 * kein SVG) und die Datei höchstens 10 MB groß ist; dann mit dem passenden
 * Bildtyp, weiterhin `nosniff` und CSP-Sandbox. Sonst wie immer Anhang.
 */
export async function GET(req: Request, { params }: { params: Promise<{ repoId: string }> }) {
  try {
    const actor = await requireActor();
    const { repoId } = await params;
    const url = new URL(req.url);
    const file = await readRepoFileRaw(actor, repoId, { ref: url.searchParams.get("ref"), path: url.searchParams.get("path") ?? "", maxBytes: MAX_RAW_BYTES + 1 });
    if (file.size > MAX_RAW_BYTES) return Response.json({ error: "Datei ist zu groß für den Download hier — bitte per git clone holen." }, { status: 413 });
    const name = file.path.slice(file.path.lastIndexOf("/") + 1) || "datei";
    const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    const imageType = url.searchParams.get("anzeige") === "1" && !file.truncated && file.size <= MAX_INLINE_IMAGE_BYTES ? inlineRasterType(file.path, file.data) : null;
    if (imageType) {
      return new Response(new Uint8Array(file.data), {
        headers: {
          "Content-Type": imageType,
          "Content-Length": String(file.data.length),
          [INTERNAL_LENGTH_HEADER]: String(file.data.length),
          "Content-Disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "Cache-Control": "private, no-store",
        },
      });
    }
    return new Response(new Uint8Array(file.data), {
      headers: {
        "Content-Type": file.binary ? "application/octet-stream" : "text/plain; charset=utf-8",
        "Content-Length": String(file.data.length),
          [INTERNAL_LENGTH_HEADER]: String(file.data.length),
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return apiError(err);
  }
}
