/**
 * Vorschaubild einer geteilten Datei auf der Bestätigungsseite /teilen/<id>.
 * Nur Rasterbilder, nur für den Besitzer in derselben Sitzung (wie die
 * Zwischenablage selbst), nie zwischengespeichert, in einer Sandbox.
 */
import { getSessionState } from "@/lib/auth/session";
import { loadShare, openSharedFile } from "@/lib/share/staging";
import { Readable } from "node:stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PREVIEW_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; index: string }> }) {
  const { id, index } = await params;
  const state = await getSessionState();
  if (!state || state.gate !== "ok") return new Response(null, { status: 401 });
  const meta = await loadShare({ userId: state.actor.userId, sessionId: state.sessionId }, id);
  const file = meta?.files.find((f) => f.key === `f${Number.parseInt(index, 10)}` && /^\d{1,2}$/.test(index));
  if (!meta || !file || !PREVIEW_TYPES.has(file.mimeType)) return new Response(null, { status: 404 });
  return new Response(Readable.toWeb(openSharedFile(meta, file)) as ReadableStream<Uint8Array>, {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Length": String(file.size),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
