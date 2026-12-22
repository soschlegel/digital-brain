/**
 * Dateigrößen in deutscher Schreibweise („1,5 KB“, „100 MB“, „2 GB“).
 * Rein und ohne Node-Abhängigkeiten, damit Server (Fehlermeldungen,
 * Tabellen) und Browser (Hochladen, Transfer, Git) dieselbe Schreibweise
 * zeigen. Glatte Werte ohne „,0“.
 */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  // Gerundet ab 1023,95 würde „1.024 KB“ erscheinen — dann schon die nächste Einheit.
  while (v >= 1023.95 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} ${units[i]}`;
}
