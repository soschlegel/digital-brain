import nextEnv from "@next/env";

/**
 * Nur Entwicklung: hält fest, was Next beim Start selbst in `process.env`
 * setzt, damit es eine Änderung der `.env` bei laufendem Server übersteht.
 *
 * Next setzt die Umgebung beim Neuladen der `.env` auf den Stand zurück, den
 * `@next/env` beim ERSTEN Laden festgehalten hat. Das ist hier
 * lib/load-env.ts, also vor dem Start von Next. Was Next danach setzt, etwa
 * seinen Entwicklungsschalter, ginge verloren, und jede Seite antwortete bis
 * zum Neustart mit 500 (#144). Next trägt Änderungen aus der next.config auf
 * demselben Weg nach (`updateInitialEnv`); hier geschieht es für den Start,
 * ohne interne Variablen beim Namen zu nennen.
 *
 * Vor `next()` aufrufen, die zurückgegebene Funktion nach `prepare()`. In
 * Produktion geschieht nichts: Dort lädt Next die `.env` nie neu.
 */
export function trackNextEnv(dev: boolean): () => void {
  if (!dev) return () => undefined;
  const before = { ...process.env };
  return () => {
    const changed: Record<string, string | undefined> = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(process.env)])) {
      if (before[key] !== process.env[key]) changed[key] = process.env[key];
    }
    nextEnv.updateInitialEnv(changed);
  };
}
