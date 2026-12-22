/**
 * Quellenliste unter einer KI-Antwort. Die Nummern [n] gehören zu einzelnen
 * Abschnitten (so stehen die Auszüge im Prompt, so zitiert das Modell); ein
 * Abschnitt einer Quelle ist aber nicht für den Leser eine eigene Quelle.
 * Hier werden die Abschnitte derselben Quelle zu einem Eintrag
 * zusammengefasst, die Nummern bleiben unverändert und verlinken weiter auf
 * ihre Stelle (Zeitmarke, Zeilen). Rein, ohne Abhängigkeiten (läuft im
 * Browser).
 */
export type AnswerSourceRef = { n: number; title: string; href: string; chunkId: string; source?: string };

export type GroupedSource = {
  title: string;
  /** Adresse des ersten (besten) Abschnitts. */
  href: string;
  refs: Array<{ n: number; href: string }>;
};

export function groupAnswerSources(sources: readonly AnswerSourceRef[]): GroupedSource[] {
  const out: GroupedSource[] = [];
  const byKey = new Map<string, GroupedSource>();
  for (const s of sources) {
    // Der Titel gehört dazu: Ein Git-Repo ist eine Quelle, seine Dateien
    // heißen aber verschieden und sind für den Leser verschiedene Quellen.
    const key = `${s.source ?? s.chunkId}\u0000${s.title}`;
    const g = byKey.get(key);
    if (g) g.refs.push({ n: s.n, href: s.href });
    else {
      const fresh = { title: s.title, href: s.href, refs: [{ n: s.n, href: s.href }] };
      byKey.set(key, fresh);
      out.push(fresh);
    }
  }
  return out;
}
