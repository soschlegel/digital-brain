/**
 * ANDOCKSTELLE Git Smart-HTTP (Bereich Git).
 *
 * server.ts leitet JEDE Anfrage, deren Pfad mit `/git/` beginnt, hierher —
 * vor Next.js, ohne Body-Parsing (git http-backend braucht den rohen
 * Datenstrom). Die Standardimplementierung antwortet 404. Der Git-Bereich
 * ersetzt NUR diese Datei, server.ts bleibt unverändert.
 *
 * Erwartung an die echte Implementierung:
 *  - Pfad /git/<projekt>/<repo>.git/…; Basic-Auth, Passwort = API-Key →
 *    `actorFromApiKey` (lib/auth/api-keys.ts).
 *  - Lesen braucht VIEWER, Push EDITOR über `requireContentRole` (lib/access);
 *    Spiegel lehnen Push ab.
 *  - `git http-backend` nur per spawn mit Argumentliste.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

export type GitHttpHandler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

/** Pfadpräfix, das server.ts hierher leitet. */
export const GIT_PATH_PREFIX = "/git/";

export const handleGitHttp: GitHttpHandler = (_req, res) => {
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("Git-Zugang ist noch nicht verfügbar.\n");
};
