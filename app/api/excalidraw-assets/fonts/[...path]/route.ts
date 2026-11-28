/**
 * Schriften für Excalidraw aus dem installierten Paket ausliefern, damit der
 * Editor offline (NAS ohne Internet) funktioniert — sonst lädt Excalidraw
 * sie von esm.sh. Der Browser findet sie über `window.EXCALIDRAW_ASSET_PATH`
 * (components/diagrams/excalidraw-editor.tsx).
 *
 * Pfade werden nie aus der Anfrage zusammengesetzt: beim ersten Aufruf wird
 * der Schriftordner einmal eingelesen; ausgeliefert wird nur, was in dieser
 * Liste steht. Keine Anmeldung nötig (öffentliche Schriftdateien).
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

const FONT_DIR = path.join(process.cwd(), "node_modules", "@excalidraw", "excalidraw", "dist", "prod", "fonts");
const TYPES: Record<string, string> = { ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf" };

let index: Promise<Map<string, string>> | null = null;

async function buildIndex(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const walk = async (dir: string, rel: string[]) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), [...rel, entry.name]);
      else if (TYPES[path.extname(entry.name)]) map.set([...rel, entry.name].join("/"), path.join(dir, entry.name));
    }
  };
  try {
    await walk(FONT_DIR, []);
  } catch (err) {
    console.error("[excalidraw-assets] Schriftordner nicht lesbar:", err);
  }
  return map;
}

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: parts } = await params;
  index ??= buildIndex();
  const file = (await index).get(parts.join("/"));
  if (!file) return new Response("Nicht gefunden.", { status: 404 });
  const body = await readFile(file);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
