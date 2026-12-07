/**
 * Projektfarben für Dienste und Oberfläche: Palette (./palette.ts) und die
 * Prüfung der Eingabe. Gespeichert wird nur ein Name aus der Palette.
 */
import { z } from "zod";

import { PROJECT_COLORS } from "./palette";

export * from "./palette";

/** Eingabe aus Formularen: leer = Standardfarbe (null), sonst ein Name der Palette. */
export const projectColorField = z
  .string()
  .trim()
  .transform((v) => (v === "" || v === "auto" ? null : v))
  .pipe(z.enum(PROJECT_COLORS).nullable());
