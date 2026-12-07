import { PublicShareFrame } from "@/components/shares/public-frame";

/**
 * Immer dieselbe Seite — egal, ob es den Link nie gab, ob er abgelaufen,
 * widerrufen oder die Funktion ausgeschaltet ist (keine Auskunft darüber).
 */
export default function PublicShareNotFound() {
  return (
    <PublicShareFrame>
      <h1 className="text-2xl font-semibold">Nicht gefunden</h1>
      <p className="muted">Diesen Link gibt es nicht oder nicht mehr.</p>
    </PublicShareFrame>
  );
}
