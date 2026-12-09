// Bündelt server.ts und worker/index.ts für die Produktion nach dist/
// (ESM, Node 22). Pakete aus node_modules bleiben extern; nur der eigene
// Code samt "@/"-Pfaden (aus tsconfig) wird eingebunden.
import { build } from "esbuild";

await build({
  // compute-thread: Worker-Threads für Textauszug, Auswertung und Einbetten
  // (lib/compute/host.ts lädt es als ./compute-thread.js neben dist/worker.js).
  entryPoints: {
    server: "server.ts",
    worker: "worker/index.ts",
    "compute-thread": "lib/compute/thread-entry.ts",
    // Admin beim Containerstart (docker/entrypoint.sh); braucht den Prisma-Client.
    "seed-admin": "docker/seed-admin.ts",
  },
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  packages: "external",
  sourcemap: true,
  logLevel: "info",
  // Der Bündel ist der Produktionsweg: ohne Angabe gilt NODE_ENV=production
  // (npm start unter Windows kann keine Variable vor den Befehl setzen).
  banner: { js: 'process.env.NODE_ENV ||= "production";' },
});
