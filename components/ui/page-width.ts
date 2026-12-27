/**
 * Breite des Seiteninhalts — die einzige Stelle, die sie festlegt
 * (docs/komponenten/oberflaeche.md#inhaltsbreite). Zwei Fälle:
 *
 * - **Listen, Übersichten und Inhalte** haben keine Grenze (Wunsch des
 *   Eigentümers: breite Monitore ausnutzen; der Rand wächst in
 *   app/(app)/layout.tsx mit). Sie brauchen keine Klasse.
 * - **Formulare und Lesetexte** (alle Einstellungen, die Verwaltung außer
 *   der Nutzerliste, Hilfe, Neuigkeiten, Teilen-Ziel) enden bei `FORM_WIDTH`, damit Felder und Zeilen lesbar
 *   bleiben. Karten darin bekommen keine eigene Breite.
 *
 * So springt die Breite weder beim Wechsel der Reiter noch zwischen den
 * Einstellungsseiten.
 */
export const FORM_WIDTH = "w-full min-w-0 max-w-3xl";
