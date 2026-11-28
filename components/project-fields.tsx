/** Felder für Projekt bzw. Topic (Name, Kurzname, Beschreibung). */
export function ProjectFields({
  idPrefix,
  defaults,
  kind,
}: {
  idPrefix: string;
  defaults?: { name: string; slug: string; description: string };
  kind: "Projekt" | "Topic";
}) {
  return (
    <>
      <div>
        <label className="label" htmlFor={`${idPrefix}-name`}>
          Name
        </label>
        <input id={`${idPrefix}-name`} name="name" required maxLength={120} className="input" defaultValue={defaults?.name} />
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-slug`}>
          Kurzname <span className="font-normal text-muted">(für Adressen; leer = aus dem Namen)</span>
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
        />
      </div>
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
