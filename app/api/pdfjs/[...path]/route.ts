/**
 * Dateien von pdf.js (Worker, CMaps, Standardschriften, WebAssembly-Dekoder,
 * ICC-Profil) aus dem installierten Paket `pdfjs-dist` ausliefern — der
 * PDF-Betrachter (components/content/pdf-viewer.tsx) läuft damit ohne CDN
 * und ohne Internet. Muster wie app/api/excalidraw-assets.
 *
 * Adresse: /api/pdfjs/<version>/<pfad>. Die Version muss zur installierten
 * passen (pdf.js verlangt Worker und Bibliothek in genau derselben Version);
 * damit dürfen die Antworten unveränderlich gecacht werden.
 *
 * Pfade werden nie aus der Anfrage zusammengesetzt: Beim ersten Aufruf
 * werden die freigegebenen Ordner einmal eingelesen; ausgeliefert wird nur,
 * was in dieser Liste steht. Bewusst NICHT dabei: die QuickJS-Sandbox für
 * PDF-eigenes JavaScript (der Betrachter führt es nie aus) und Quelltext-
 * Karten. Keine Anmeldung nötig (öffentliche Bibliotheksdateien).
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { cspReportEnabled } from "@/lib/csp";

export const dynamic = "force-dynamic";

const ROOT = path.join(process.cwd(), "node_modules", "pdfjs-dist");

/** Freigegebene Ordner mit erlaubten Dateien (Name → Prüfung). */
const ALLOWED: Array<{ dir: string; match: (name: string) => boolean }> = [
  { dir: "build", match: (n) => n === "pdf.worker.min.mjs" },
  { dir: "cmaps", match: (n) => n.endsWith(".bcmap") },
  { dir: "standard_fonts", match: (n) => /\.(pfb|ttf)$/.test(n) },
  { dir: "wasm", match: (n) => /^(openjpeg|jbig2|qcms_bg)\.wasm$/.test(n) || /^(openjpeg|jbig2)_nowasm_fallback\.js$/.test(n) },
  { dir: "iccs", match: (n) => n.endsWith(".icc") },
];

const TYPES: Record<string, string> = {
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".bcmap": "application/octet-stream",
  ".pfb": "application/octet-stream",
  ".ttf": "font/ttf",
  ".icc": "application/vnd.iccprofile",
};

type Index = { version: string; files: Map<string, string> };
let index: Promise<Index> | null = null;

async function buildIndex(): Promise<Index> {
  const files = new Map<string, string>();
  let version = "";
  try {
    version = (JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8")) as { version?: string }).version ?? "";
    for (const { dir, match } of ALLOWED) {
      for (const entry of await readdir(path.join(ROOT, dir), { withFileTypes: true })) {
        if (entry.isFile() && match(entry.name)) files.set(`${dir}/${entry.name}`, path.join(ROOT, dir, entry.name));
      }
    }
  } catch (err) {
    console.error("[pdfjs] Paket pdfjs-dist nicht lesbar:", err);
  }
  return { version, files };
}

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: parts } = await params;
  index ??= buildIndex();
  const { version, files } = await index;
  const [requested, ...rest] = parts;
  const file = version && requested === version ? files.get(rest.join("/")) : undefined;
  if (!file) return new Response("Nicht gefunden.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const body = await readFile(file);
  const headers = new Headers({
    "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  });
  if (file.endsWith(".mjs")) {
    // Richtlinie des Workers selbst (ein Worker bekommt die CSP seiner
    // Skript-Antwort, nicht die der Seite): nur WebAssembly, Nachladen nur
    // von hier (CMaps, Schriften, Dekoder per fetch/XHR bzw. import).
    headers.set(
      "Content-Security-Policy",
      `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'${cspReportEnabled() ? "; report-uri /api/csp-report" : ""}`,
    );
  }
  return new Response(new Uint8Array(body), { headers });
}
