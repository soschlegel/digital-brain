/**
 * Fokus beim Öffnen einer Auswahl (Ortswahl, „Verweis einfügen“): Mit der
 * Maus gleich ins Suchfeld, damit man lostippen kann. Mit dem Finger
 * (`pointer: coarse`) klappte der Fokus im Suchfeld die Bildschirmtastatur
 * auf, und die verdeckte die Liste, um die es eigentlich geht — dann bekommt
 * stattdessen die Liste bzw. der Dialog den Fokus (Tasten und Screenreader
 * bleiben dort), die Tastatur kommt erst mit dem Tipp ins Suchfeld.
 */
export const COARSE_POINTER = "(pointer: coarse)";

export function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia(COARSE_POINTER).matches;
}

export function focusSearchOrList(search: HTMLElement | null, list: HTMLElement | null): void {
  if (isCoarsePointer()) list?.focus({ preventScroll: true });
  else search?.focus();
}

/**
 * Tippen auf einer Hardware-Tastatur, während die Liste den Fokus hat: Das
 * Zeichen gehört ins Suchfeld. Liefert das Zeichen, wenn die Taste eines ist
 * (sonst null) — der Aufrufer hängt es an und setzt den Fokus ins Feld.
 */
export function typedCharacter(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): string | null {
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " " ? e.key : null;
}
