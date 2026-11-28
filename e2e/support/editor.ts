/**
 * Hilfen für den Notiz-Editor (CodeMirror): Er ist kein <textarea>, deshalb
 * wird über die Tastatur eingegeben und der Text über das Inhaltselement
 * gelesen.
 */
import { expect, type Page } from "@playwright/test";

/** Wartet, bis CodeMirror geladen ist, und liefert das Eingabeelement. */
export async function noteSource(page: Page) {
  await expect(page.getByTestId("note-editor-source")).toHaveAttribute("data-editor-mode", "cm", { timeout: 15_000 });
  return page.getByTestId("note-editor-source").locator(".cm-content");
}

/** Ersetzt den ganzen Inhalt (wie fill). Zeilenumbrüche kommen wörtlich an (keine Listen-Fortsetzung). */
export async function fillNote(page: Page, text: string) {
  const src = await noteSource(page);
  await src.click();
  // Erst über den Editor löschen (Tastenbefehl), dann einfügen — ein
  // insertText über eine mehrzeilige Auswahl hinterließe sonst Reste.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await expectNoteText(page, "");
  if (text) await page.keyboard.insertText(text);
}

/** Tippt an der aktuellen Cursorposition (Tasten einzeln — Enter löst Listen-Fortsetzung aus). */
export async function typeInNote(page: Page, text: string) {
  const src = await noteSource(page);
  if (!(await src.evaluate((el) => el.contains(document.activeElement)))) await src.click();
  await page.keyboard.type(text);
}

/** Liest den Inhalt des Editors (Zeilen mit \n verbunden). */
export async function noteText(page: Page): Promise<string> {
  const src = await noteSource(page);
  return src.evaluate((el) =>
    Array.from(el.querySelectorAll(":scope > .cm-line"))
      .map((l) => {
        const c = l.cloneNode(true) as HTMLElement;
        c.querySelectorAll(".cm-placeholder, .cm-widgetBuffer").forEach((w) => w.remove());
        return (c.textContent ?? "").replace(/​/g, "");
      })
      .join("\n"),
  );
}

/** Erwartet genau diesen Inhalt (mit Wiederholung). */
export async function expectNoteText(page: Page, text: string) {
  await expect.poll(() => noteText(page)).toBe(text);
}
