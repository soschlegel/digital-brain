import { describe, expect, it } from "vitest";

import { appendToTaskList, listAnchor } from "@/lib/tasks/list-append";
import { parseTasks } from "@/lib/tasks/parse";

/** Liste über ihre erste Zeile (1-basiert) ansprechen, wie die Oberfläche es tut. */
function ref(md: string, line: number) {
  return { line, anchor: listAnchor(md.split("\n")[line - 1]) };
}

describe("„+ Eintrag“: an eine Aufgabenliste anhängen", () => {
  it("hängt ans Ende der Liste, nicht ans Ende der Notiz", () => {
    const md = "# Einkauf\n\n- [ ] Milch\n- [x] Brot\n\nDanach Text.\n";
    const r = appendToTaskList(md, ref(md, 3), "Eier");
    expect(r).toEqual({ content: "# Einkauf\n\n- [ ] Milch\n- [x] Brot\n- [ ] Eier\n\nDanach Text.\n", line: 4 });
    expect(parseTasks(r!.content).map((t) => t.text)).toEqual(["Milch", "Brot", "Eier"]);
  });

  it("Liste am Dateiende, mit und ohne Zeilenende", () => {
    expect(appendToTaskList("- [ ] a\n", { line: 1, anchor: "- [ ] a" }, "b")?.content).toBe("- [ ] a\n- [ ] b\n");
    expect(appendToTaskList("- [ ] a", { line: 1, anchor: "- [ ] a" }, "b")?.content).toBe("- [ ] a\n- [ ] b");
  });

  it("CRLF bleibt CRLF", () => {
    const md = "Text\r\n\r\n- [ ] a\r\n- [ ] b\r\n\r\nEnde\r\n";
    const r = appendToTaskList(md, ref(md, 3), "c");
    expect(r?.content).toBe("Text\r\n\r\n- [ ] a\r\n- [ ] b\r\n- [ ] c\r\n\r\nEnde\r\n");
    expect(r?.line).toBe(4);
    expect(appendToTaskList("- [ ] a\r\n- [ ] b", { line: 1, anchor: "- [ ] a" }, "c")?.content).toBe("- [ ] a\r\n- [ ] b\r\n- [ ] c");
  });

  it("zwei Listen: trifft genau die gemeinte", () => {
    const md = "## Markt\n- [ ] Äpfel\n- [ ] Birnen\n\n## Drogerie\n- [ ] Seife\n";
    expect(appendToTaskList(md, ref(md, 2), "Kiwi")?.content).toBe("## Markt\n- [ ] Äpfel\n- [ ] Birnen\n- [ ] Kiwi\n\n## Drogerie\n- [ ] Seife\n");
    expect(appendToTaskList(md, ref(md, 6), "Zahnpasta")?.content).toBe("## Markt\n- [ ] Äpfel\n- [ ] Birnen\n\n## Drogerie\n- [ ] Seife\n- [ ] Zahnpasta\n");
  });

  it("verschachtelt: oberste Ebene, nach den Unterpunkten des letzten Eintrags", () => {
    const md = "- [ ] Feier\n  - [ ] Kuchen\n  - [x] Kerzen\n- [ ] Geschenk\n  - [ ] Karte\n    weiter\n\nText\n";
    const r = appendToTaskList(md, ref(md, 1), "Gäste einladen");
    expect(r?.content).toBe("- [ ] Feier\n  - [ ] Kuchen\n  - [x] Kerzen\n- [ ] Geschenk\n  - [ ] Karte\n    weiter\n- [ ] Gäste einladen\n\nText\n");
    expect(r?.line).toBe(6);
  });

  it("eingerückte Unterliste als eigene Liste: Einrückung bleibt, Elternliste endet sie", () => {
    const md = "- Einkauf\n  - [ ] Milch\n  - [ ] Brot\n- Sonstiges\n";
    expect(appendToTaskList(md, ref(md, 2), "Eier")?.content).toBe("- Einkauf\n  - [ ] Milch\n  - [ ] Brot\n  - [ ] Eier\n- Sonstiges\n");
  });

  it("Liste nur mit erledigten Einträgen (erste Zeile abgehakt) wird über den Wortlaut gefunden", () => {
    const md = "- [x] Milch\n- [x] Brot\n";
    // Die Oberfläche kannte die Zeile noch offen — das Häkchen zählt beim Wiederfinden nicht.
    expect(appendToTaskList(md, { line: 1, anchor: "- [ ] Milch" }, "Eier")?.content).toBe("- [x] Milch\n- [x] Brot\n- [ ] Eier\n");
  });

  it("Listenzeichen, Zitat und Nummern der Liste", () => {
    expect(appendToTaskList("* [ ] a\n* [ ] b\n", { line: 1, anchor: "* [ ] a" }, "c")?.content).toBe("* [ ] a\n* [ ] b\n* [ ] c\n");
    expect(appendToTaskList("1. [ ] a\n2. [x] b\n", { line: 1, anchor: "1. [ ] a" }, "c")?.content).toBe("1. [ ] a\n2. [x] b\n3. [ ] c\n");
    expect(appendToTaskList("> - [ ] a\n> - [ ] b\n\nText", { line: 1, anchor: "> - [ ] a" }, "c")?.content).toBe("> - [ ] a\n> - [ ] b\n> - [ ] c\n\nText");
    // Anderes Listenzeichen beginnt eine neue Liste.
    expect(appendToTaskList("- [ ] a\n* [ ] b\n", { line: 1, anchor: "- [ ] a" }, "c")?.content).toBe("- [ ] a\n- [ ] c\n* [ ] b\n");
  });

  it("lockere Liste (Leerzeilen zwischen Einträgen) bleibt locker", () => {
    expect(appendToTaskList("- [ ] a\n\n- [ ] b\n\nText\n", { line: 1, anchor: "- [ ] a" }, "c")?.content).toBe("- [ ] a\n\n- [ ] b\n\n- [ ] c\n\nText\n");
  });

  it("Text, der mit Markdown-Zeichen beginnt, bleibt ein Eintrag der Liste", () => {
    const md = "- [ ] a\n";
    for (const text of ["# Überschrift", "- Strich", "1. Punkt", "> Zitat", "[x] Haken", "```", "---"]) {
      const r = appendToTaskList(md, { line: 1, anchor: "- [ ] a" }, text)!;
      const tasks = parseTasks(r.content);
      expect(tasks).toHaveLength(2);
      expect(tasks[1].text).toBe(text);
      expect(tasks[1].line).toBe(r.line);
    }
  });

  it("Konflikt: Liste weg, nicht eindeutig oder keine Aufgabenliste → null", () => {
    expect(appendToTaskList("Text\n", { line: 1, anchor: "- [ ] a" }, "b")).toBeNull();
    // Zeile verschoben, Wortlaut zweimal vorhanden → nicht raten.
    expect(appendToTaskList("x\n- [ ] a\n\ny\n\n- [ ] a\n", { line: 1, anchor: "- [ ] a" }, "b")).toBeNull();
    // Zeile verschoben, Wortlaut eindeutig → gefunden.
    expect(appendToTaskList("Neu oben\n\n- [ ] a\n", { line: 1, anchor: "- [ ] a" }, "b")?.content).toBe("Neu oben\n\n- [ ] a\n- [ ] b\n");
    expect(appendToTaskList("- a\n- b\n", { line: 1, anchor: "- a" }, "c")).toBeNull();
    // Im Codeblock zählt nichts.
    expect(appendToTaskList("```\n- [ ] a\n```\n", { line: 2, anchor: "- [ ] a" }, "b")).toBeNull();
  });
});
