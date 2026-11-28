/**
 * Platzhalter für Bereiche, die noch gebaut werden. Die Seiten, die ihn
 * zeigen, liegen schon an ihrem endgültigen Pfad und werden vom jeweiligen
 * Bereich ersetzt.
 */
export function ComingSoon({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section className="card flex flex-col gap-2" data-testid="coming-soon">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="muted">Kommt bald. Dieser Bereich ist in Arbeit.</p>
      {children}
    </section>
  );
}
