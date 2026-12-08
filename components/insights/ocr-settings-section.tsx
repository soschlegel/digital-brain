/**
 * Abschnitt der Administration: „Texterkennung für Scans und Fotos“
 * (Standard an, läuft lokal). Zeigt, ob Tesseract und pdftoppm auf dem
 * Server verfügbar sind, und die Grenzen. Die Aktion prüft selbst auf Admin
 * (lib/ocr/settings.ts).
 */
import { setOcrAction } from "@/app/(app)/verwaltung/ocr-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { ocrMaxPages, ocrTimeoutMs } from "@/lib/ocr/config";
import { ocrStatus } from "@/lib/ocr/settings";

export async function OcrSettings() {
  const s = await ocrStatus();
  const tools = s.tesseract ? (s.pdftoppm ? "Tesseract und pdftoppm sind verfügbar." : "Tesseract ist verfügbar, pdftoppm fehlt — nur Fotos, keine PDFs.") : "Tesseract ist auf diesem Server nicht verfügbar (TESSERACT_BIN).";
  return (
    <section className="card flex max-w-xl flex-col gap-3" data-testid="ocr-settings">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">Texterkennung für Scans und Fotos</h2>
        <HelpLink to="texterkennungAdmin" compact label="Wie funktioniert die Texterkennung?" className="ml-auto" />
      </div>
      <p className="text-sm muted">
        Gescannte PDFs ohne Textebene und Fotos werden auf diesem Server gelesen (Tesseract, Deutsch und Englisch, ohne KI, nichts verlässt den
        Server). Der Text kommt in die Suche und in die Erstauswertung. Je Datei höchstens {ocrMaxPages()} Seiten und {Math.round(ocrTimeoutMs() / 60_000)}{" "}
        Minuten, immer nur eine Datei gleichzeitig mit niedriger Priorität.
      </p>
      <p className="text-sm" data-testid="ocr-settings-status">
        {s.enabled ? "Eingeschaltet." : "Ausgeschaltet — Scans bleiben ohne Text."} {tools}
      </p>
      {s.enabled ? (
        <ActionForm action={setOcrAction.bind(null, false)} submitLabel="Ausschalten" submitClassName="btn">
          {null}
        </ActionForm>
      ) : (
        <ActionForm action={setOcrAction.bind(null, true)} submitLabel="Einschalten" submitClassName="btn" confirm="Texterkennung einschalten? Vorhandene Scans werden nach und nach gelesen.">
          {null}
        </ActionForm>
      )}
    </section>
  );
}
