/**
 * Felder für Projekt bzw. Topic (Name, Kurzname, Beschreibung). Beim Anlegen
 * (ohne `defaults`) steht der Kurzname eingeklappt unter „Erweitert“.
 */
export function ProjectFields({
  idPrefix,
  defaults,
  kind,
}: {
  idPrefix: string;
  defaults?: { name: string; slug: string; description: string };
  kind: "Projekt" | "Topic";
}) {
  const slugField = (
    <div>
      <label className="label" htmlFor={`${idPrefix}-slug`}>
        Kurzname in der Adresse
      </label>
      <input
        id={`${idPrefix}-slug`}
        name="slug"
        maxLength={60}
        pattern="[a-z0-9]+(-[a-z0-9]+)*"
        title="Nur a–z, 0–9 und Bindestriche"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="input"
        defaultValue={defaults?.slug}
        aria-describedby={`${idPrefix}-slug-hint`}
      />
      <p id={`${idPrefix}-slug-hint`} className="mt-1 text-xs text-muted">
        {defaults
          ? `Steht in der Webadresse dieses ${kind === "Projekt" ? "Projekts" : "Topics"}. Nur ändern, wenn nötig: Gespeicherte Lesezeichen funktionieren danach nicht mehr.`
          : "Steht später in der Webadresse. Leer lassen, dann entsteht er aus dem Namen. Nur Kleinbuchstaben, Ziffern und Bindestriche."}
      </p>
    </div>
  );

  return (
    <>
      <div>
        <label className="label" htmlFor={`${idPrefix}-name`}>
          Name
        </label>
        <input id={`${idPrefix}-name`} name="name" required maxLength={120} className="input" defaultValue={defaults?.name} />
      </div>
      {defaults ? (
        slugField
      ) : (
        // Beim Anlegen braucht den Kurznamen fast niemand — er entsteht aus dem
        // Namen. Eingeklappt, damit das Formular nur nach Name und Beschreibung fragt.
        <details className="group" data-testid={`${idPrefix}-advanced`}>
          <summary className="w-fit cursor-pointer select-none text-sm text-muted hover:text-ink">Erweitert</summary>
          <div className="mt-2">{slugField}</div>
        </details>
      )}
      <div>
        <label className="label" htmlFor={`${idPrefix}-description`}>
          Beschreibung
        </label>
        <textarea
          id={`${idPrefix}-description`}
          name="description"
          rows={3}
          maxLength={2000}
          className="input"
          defaultValue={defaults?.description}
          placeholder={`Worum geht es in diesem ${kind}?`}
        />
      </div>
    </>
  );
}
