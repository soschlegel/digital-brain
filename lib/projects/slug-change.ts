/**
 * Hinweis beim Ändern des Kurznamens (Projekt/Topic). Reine Funktionen für
 * das Formular (components/place-edit-form.tsx) und die Tests.
 *
 * Der Projekt-Kurzname steht in den Seitenadressen und in den Clone-Adressen
 * (`/git/<projekt>/<repo>.git`), der Topic-Kurzname nur in Seitenadressen.
 */

/** Neuer Kurzname, wenn er sich wirklich ändert (leer = bleibt, wie im Dienst). */
export function changedSlug(value: string, current: string): string | null {
  const next = value.trim().toLowerCase();
  return next && next !== current ? next : null;
}

function reposText(n: number): string {
  return n === 1 ? "1 Repo" : `${n} Repos`;
}

/** Was eine Änderung des Kurznamens bewirkt (Hinweis unter dem Feld und Rückfrage). */
export function slugChangeEffects(kind: "Projekt" | "Topic", repoCount = 0): string {
  if (kind === "Topic") {
    return "Die Adressen aller Seiten dieses Topics ändern sich; gespeicherte Lesezeichen und kopierte Links zeigen dann ins Leere. Die Clone-Adressen der Repos bleiben gleich.";
  }
  const repos =
    repoCount > 0
      ? ` Auch die Clone-Adressen von ${reposText(repoCount)} ändern sich — wer geklont hat, muss die Adresse anpassen (git remote set-url).`
      : "";
  return `Die Adressen aller Seiten dieses Projekts ändern sich; gespeicherte Lesezeichen und kopierte Links zeigen dann ins Leere.${repos}`;
}
