import { guardFormAction, type FailureText, type FormAction } from "@/components/connection";
import type { ActionState } from "@/lib/action";

import { runOwnChange } from "./own-changes";

/**
 * `runOwnChange` für Formulare (`useActionState`): Die Kennung reist als Feld
 * `changeId` mit; die Server Action gibt sie an `withChangeId` weiter. Ein
 * Verbindungsabbruch wird zur Meldung. Ohne JavaScript fehlt das Feld, dann
 * lädt der Browser ohnehin die ganze Seite.
 */
export function ownFormAction<S extends ActionState>(action: FormAction<S>, text?: FailureText): FormAction<S> {
  if (typeof window === "undefined") return action;
  return guardFormAction<S>(
    (state, form) =>
      runOwnChange((id) => {
        form.set("changeId", id);
        return action(state, form);
      }),
    text,
  );
}
