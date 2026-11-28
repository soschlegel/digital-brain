import type { ActionState } from "@/lib/action";

/** Ergebnis einer Action, die Wiederherstellungscodes einmalig im Klartext zurückgibt. */
export type CodesActionState = ActionState & { codes?: string[] };
