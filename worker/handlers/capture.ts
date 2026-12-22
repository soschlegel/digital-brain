import { runVoiceNoteJob } from "@/lib/capture/voice";

import type { JobHandlerMap } from "../types";

/**
 * Schnelleingang (lib/capture): Notiz aus einer Sprachnotiz, sobald das
 * Transkript fertig ist. Kurz und ohne Rechenarbeit — allgemeine Bahn; das
 * Warten auf das Transkript ist ein Zurückstellen ohne Versuch.
 */
export const captureHandlers: JobHandlerMap = {
  "capture.voicenote": async (payload, _job, ctx) => {
    const outcome = await runVoiceNoteJob(payload);
    ctx.log(`Sprachnotiz ${payload.fileId}: ${outcome}`);
  },
};
