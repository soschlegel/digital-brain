/**
 * GET /s/<token>/datei/<id>[?download=1|?abspielen=1] — geteilte Datei, Anhang
 * einer geteilten Notiz oder Datei eines geteilten Topics. Ausgeliefert wird
 * nur, was `resolvePublicFile` (lib/shares/public.ts) bei DIESER Anfrage
 * erlaubt: Freigabe gültig und entsperrt, Datei von ihr gezeigt, nur die
 * aktuelle Fassung. Alles andere: dieselbe schlichte 404.
 *
 * Sicher ausgeliefert: Rasterbilder inline mit Sandbox-CSP, mit `abspielen`
 * ebenso Ton und Video für den Player der Seite (samt Range — Safari spielt
 * ohne nichts ab), alles andere (auch PDF, SVG, HTML, Text) nur als Download
 * `application/octet-stream`; das PDF holt der eigene Betrachter der Seite per
 * fetch. Immer `nosniff`, `no-store`, kein Referrer, nicht indexieren.
 */
import { Readable } from "node:stream";

import { cookies } from "next/headers";

import { clientIpFromRequest } from "@/lib/client-ip";
import { fileKind, inlineContentType } from "@/lib/content/mime";
import { contentDisposition } from "@/lib/content/names";
import { openBlob } from "@/lib/content/storage";
import { setContentLength } from "@/lib/http/content-length";
import { parseByteRange } from "@/lib/http/params";
import { resolvePublicFile } from "@/lib/shares/public";
import { SHARE_ACCESS_COOKIE } from "@/lib/shares/token";

export const runtime = "nodejs";

const BASE = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

function notFound(): Response {
  return new Response("Nicht gefunden.", { status: 404, headers: { ...BASE, "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string; fileId: string }> }) {
  try {
    const { token, fileId } = await params;
    const cookie = (await cookies()).get(SHARE_ACCESS_COOKIE)?.value;
    const file = await resolvePublicFile(token, cookie, fileId, clientIpFromRequest(req));
    if (!file) return notFound();
    const query = new URL(req.url).searchParams;
    const media = query.get("abspielen") === "1" && ["audio", "video"].includes(fileKind(file.name, file.mimeType));
    const inline = (file.kind === "image" && query.get("download") !== "1") || media ? inlineContentType(file.name, file.mimeType) : null;
    const headers = new Headers({
      ...BASE,
      "Content-Disposition": contentDisposition(inline ? "inline" : "attachment", file.name),
      "Content-Type": inline ?? "application/octet-stream",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    });
    if (media) {
      headers.set("Accept-Ranges", "bytes");
      const range = parseByteRange(req.headers.get("range"), file.size);
      if (range === "unsatisfiable") {
        headers.set("Content-Range", `bytes */${file.size}`);
        return new Response(null, { status: 416, headers });
      }
      if (range) {
        headers.set("Content-Range", `bytes ${range.start}-${range.end}/${file.size}`);
        setContentLength(headers, range.end - range.start + 1);
        return new Response(Readable.toWeb(openBlob(file.sha256, range)) as ReadableStream<Uint8Array>, { status: 206, headers });
      }
    }
    setContentLength(headers, file.size);
    return new Response(Readable.toWeb(openBlob(file.sha256)) as ReadableStream<Uint8Array>, { status: 200, headers });
  } catch {
    // Keine Details (und nie die Adresse mit dem Token) ins Log oder an den Client.
    return notFound();
  }
}
