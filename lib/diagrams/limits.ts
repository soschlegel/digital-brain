/**
 * Grenzen der Vorschaubilder — ohne Abhängigkeiten, damit Browser-Code sie
 * nutzen kann, ohne zod mitzuladen (zod prüft beim Laden `eval`, das die CSP
 * außerhalb des Grafik-Editors als Verstoß meldet).
 */
/** Vorschaubild: PNG, Bytes und Kantenlänge. */
export const PREVIEW_MAX_BYTES = 300 * 1024;
export const PREVIEW_MAX_EDGE = 1024;
