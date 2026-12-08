/**
 * GET /s/<token>/datei/<id> — Bild bzw. Anhang einer öffentlich geteilten
 * Notiz. Ausgeliefert wird nur, was `resolvePublicFile`
 * (lib/shares/public.ts) erlaubt: Freigabe gültig und entsperrt, der
 * AKTUELLE Notiztext verweist auf die Datei, Datei am selben Ort wie die
 * Notiz, nur die aktuelle Fassung. Alles andere: dieselbe schlichte 404.
 *
 * Sicher ausgeliefert: Rasterbilder inline mit Sandbox-CSP, alles andere
 * (auch PDF, SVG, HTML, Text) nur als Download `application/octet-stream`;
 * immer `nosniff`, `no-store`, kein Referrer, nicht indexieren.
 */
import { Readable } from "node:stream";

import { cookies } from "next/headers";

import { clientIpFromRequest } from "@/lib/client-ip";
import { inlineContentType } from "@/lib/content/mime";
import { contentDisposition } from "@/lib/content/names";
import { openBlob } from "@/lib/content/storage";
import { setContentLength } from "@/lib/http/content-length";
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
    const inline = file.kind === "image" ? inlineContentType(file.name, file.mimeType) : null;
    const headers = new Headers({
      ...BASE,
      "Content-Disposition": contentDisposition(inline ? "inline" : "attachment", file.name),
      "Content-Type": inline ?? "application/octet-stream",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    });
    setContentLength(headers, file.size);
    return new Response(Readable.toWeb(openBlob(file.sha256)) as ReadableStream<Uint8Array>, { status: 200, headers });
  } catch {
    // Keine Details (und nie die Adresse mit dem Token) ins Log oder an den Client.
    return notFound();
  }
}
