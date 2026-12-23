import type { JobHandlerMap } from "../types";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /**
     * AUSLAUF (seit 23.12.2026): Folge-Job der früheren Sprachnotiz
     * (Aufnahme → Transkription → Notiz), ersetzt durch das Live-Diktat.
     * Es entstehen keine neuen Jobs dieses Typs mehr.
     */
    "capture.voicenote": { fileId: string; version: number; userId: string; wofuer?: string; requestedAt?: string };
  }
}

/**
 * Schnelleingang (lib/capture) — nur noch der Auslauf alter Jobs.
 *
 * Ohne Handler holte der Worker einen Job dieses Typs nie ab (`claimJobs`
 * fragt nur bekannte Typen): Er bliebe für immer „wartend“ stehen. Deshalb
 * werden Reste hier bewusst und ohne Wiederholung verworfen statt
 * ausgeführt: Die Aufnahme bleibt als Datei im Ordner „Sprachnotizen“, ihr
 * Transkript an der Datei; „Als Notiz übernehmen“ macht daraus jederzeit
 * eine Notiz, und der Eingang zeigt sie bis dahin als neu.
 *
 * Kann weg, sobald in keiner Instanz mehr ein Job `capture.voicenote`
 * wartet — frühestens mit dem ersten Release ab Februar 2027 (die alten
 * Jobs gaben nach 48 Stunden ohnehin auf).
 */
export const captureHandlers: JobHandlerMap = {
  "capture.voicenote": async (payload, _job, ctx) => {
    ctx.log(`Auslauf: alte Sprachnotiz ${payload.fileId} verworfen — die Aufnahme bleibt als Datei, „Als Notiz übernehmen“ geht weiter`);
  },
};
