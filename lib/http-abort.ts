/**
 * Schutz vor `uncaughtException: [Error: aborted] { code: 'ECONNRESET' }`.
 *
 * Ursache (E2E, `e2e/projects.spec.ts`, Löschen eines Projekts per Server
 * Action): Next.js liest den Rumpf einer Server Action über
 * `stream.pipeline(req, …)`; danach hängt am `IncomingMessage` KEIN
 * 'error'-Listener mehr (auch keiner, den der Server vorher gesetzt hat).
 * Die Antwort ist da aber noch nicht fertig (Redirect → Next rendert das
 * Ziel). Schließt der Browser in dieser Lücke die Verbindung (Tab/Kontext
 * zu, Navigation), zerstört Node den noch offenen Request mit
 * `Error: aborted` (ECONNRESET) — ohne Listener wird daraus eine
 * uncaughtException im Server-Prozess.
 *
 * Abhilfe: Ein eigener Listener am Request und — weil er entfernt werden
 * kann — beim Schließen einer unfertigen Antwort erneut (das 'close' der
 * Antwort kommt synchron vor dem Fehler-Ereignis, das Node erst im nächsten
 * Tick auslöst). Ein Abbruch durch den Client ist kein Serverfehler und wird
 * nicht protokolliert; andere Fehler schon.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

export function isClientAbort(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return Boolean(e && (e.code === "ECONNRESET" || e.code === "ERR_STREAM_PREMATURE_CLOSE" || e.message === "aborted"));
}

export function guardClientAbort(req: IncomingMessage, res: ServerResponse, log: (msg: string, err: unknown) => void = console.error): void {
  const onError = (err: unknown) => {
    if (!isClientAbort(err)) log(`[server] Fehler im Anfrage-Datenstrom (${req.method} ${req.url}):`, err);
  };
  req.on("error", onError);
  res.once("close", () => {
    if (!res.writableFinished && !req.listeners("error").includes(onError)) req.on("error", onError);
  });
}
