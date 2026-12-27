/**
 * Abschnitt der Administration: „Texterkennung für Scans und Fotos“
 * (Standard an, läuft lokal). Zeigt, ob Tesseract und pdftoppm auf dem
 * Server verfügbar sind, und die Grenzen. Die Aktion prüft selbst auf Admin
 * (lib/ocr/settings.ts).
 */
import { setOcrAction } from "@/app/(app)/verwaltung/ocr-actions";
import { HelpLink } from "@/components/HelpLink";
import { Guide } from "@/components/ui/guide";
import { SettingSwitch } from "@/components/ui/switch";
import { ocrMaxPages, ocrTimeoutMs } from "@/lib/ocr/config";
import { ocrStatus } from "@/lib/ocr/settings";

export async function OcrSettings() {
  const s = await ocrStatus();
  const tools = s.tesseract ? (s.pdftoppm ? "Tesseract und pdftoppm sind verfügbar." : "Tesseract ist verfügbar, pdftoppm fehlt — nur Fotos, keine PDFs.") : "Tesseract ist auf diesem Server nicht verfügbar (TESSERACT_BIN).";
  return (
    <section id="texterkennung" className="card flex max-w-xl scroll-mt-20 flex-col gap-3 sm:scroll-mt-6" data-testid="ocr-settings">
      <SettingSwitch
        heading
        id="schalter-texterkennung"
        label="Texterkennung für Scans und Fotos"
        hintTestId="ocr-settings-status"
        hint={`${s.enabled ? "Eingeschaltet." : "Ausgeschaltet — Scans bleiben ohne Text."} ${tools}`}
        help={<HelpLink to="texterkennungAdmin" compact label="Wie funktioniert die Texterkennung?" />}
        on={s.enabled}
        action={setOcrAction.bind(null, !s.enabled)}
        confirm={s.enabled ? undefined : "Texterkennung einschalten? Vorhandene Scans werden nach und nach gelesen."}
        testId="ocr-switch"
      />
      <Guide title="Erläuterung: Was wird gelesen?">
        <p className="muted">
          Gescannte PDFs ohne Textebene und Fotos werden auf diesem Server gelesen (Tesseract, Deutsch und Englisch, ohne KI, nichts verlässt den
          Server). Der Text kommt in die Suche und in die Erstauswertung. Je Datei höchstens {ocrMaxPages()} Seiten und{" "}
          {Math.round(ocrTimeoutMs() / 60_000)} Minuten, immer nur eine Datei gleichzeitig mit niedriger Priorität.
        </p>
      </Guide>
    </section>
  );
}
