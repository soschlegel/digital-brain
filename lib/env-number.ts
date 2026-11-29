/**
 * Zahlen aus Umgebungsvariablen lesen.
 *
 * Der Produktivstack reicht optionale Variablen als `${VAR:-}` durch — nicht
 * gesetzte kommen also als leere Zeichenkette an. `Number("")` ergibt 0;
 * ohne diese Prüfung würde ein leerer Wert als „0“ (= aus, sofort, unbegrenzt)
 * gelesen. Hier gilt deshalb: leer, Unsinn, 0 oder negativ = Standard.
 */
export function positiveNumberFromEnv(value: string | undefined, fallback: number): number {
  const raw = (value ?? "").trim();
  if (raw === "") return fallback;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Wie `positiveNumberFromEnv`, auf ganze Zahlen abgerundet (mindestens 1). */
export function positiveIntFromEnv(value: string | undefined, fallback: number): number {
  const v = positiveNumberFromEnv(value, fallback);
  return v === fallback ? fallback : Math.max(1, Math.floor(v));
}
