# Anwender-Hilfe — Hinweise für die Pflege

Diese Dateien sind die Hilfe **für Anwender**: eingeladene Leute ohne Technikwissen. Die App zeigt sie unter `/hilfe` bzw. `/hilfe/<thema>` (Punkt „Hilfe“ im Konto-Menü unten in der Seitenleiste, am Handy unter „Mehr“). Die technische Doku für Entwickler steht in [docs/komponenten/](../komponenten/README.md), die Beschreibung dieser Hilfe in [hilfe.md](../komponenten/hilfe.md).

**Pflicht:** Nach jeder abgeschlossenen Änderung, die Anwender sehen, die passende Hilfedatei und die Kontextlinks im selben Commit fortschreiben (AGENTS.md, Abschnitt „Dokumentation“).

## Aufbau

- Je Thema eine Datei `NN-thema.md`. Die Nummer bestimmt die Reihenfolge, `thema` die Adresse (`/hilfe/thema`). Ein neues Thema ist eine neue Datei, kein Code. Diese README gehört nicht zur Hilfe.
- Erste Zeile `# Titel`, danach ein kurzer Absatz. Er erscheint als Beschreibung in der Themenliste.
- `14-fuer-admins.md` ist nur für Admins sichtbar (`ADMIN_ONLY_TOPICS` in `lib/help/content.ts`). Weitere Admin-Themen dort eintragen.
- Querverweise auf andere Themen schreibst du als `[Text](05-notizen.md#anker)`. So funktionieren sie auch auf GitHub. Seiten der App als `/pfad` (nur solche, die `tests/help.test.ts` kennt).
- Anker entstehen aus den Überschriften („Der Editor“ wird `der-editor`, Umlaute werden ausgeschrieben). Die Kontexthilfe der App verlinkt einige davon (`lib/help/links.ts`). `tests/help.test.ts` prüft, dass es sie gibt. Eine Überschrift umbenennen heißt also, dort nachzuziehen.

## Erlaubtes Markdown

Gerendert wird mit der abgesicherten Markdown-Komponente der App (`components/content/markdown.tsx`). Erlaubt sind:

- Überschriften `##` bis `####` (`#` nur als Titel in der ersten Zeile),
- Absätze, Aufzählungen und nummerierte Listen,
- Tabellen,
- Hinweiskästen als Zitat: `> **Gut zu wissen:** …`,
- **fett**, *kursiv*, `Code`, Links,
- Codeblöcke (mit Zaun aus drei Backticks),
- Bilder (Screenshots) **nur** aus `public/hilfe-bilder/`, geschrieben als `![Beschreibung](../../public/hilfe-bilder/name.png)`. So zeigt sie auch GitHub an; die App liefert sie selbst unter `/hilfe-bilder/name.png` aus. Nur PNG, Name aus Kleinbuchstaben, Ziffern und Bindestrichen. Jedes andere Bild lässt die Hilfe weg und zeigt nur den Text in eckigen Klammern. Nicht als ersten Absatz verwenden (der wird zur Kurzbeschreibung). Die Bilder entstehen mit einem Skript, siehe [hilfe.md](../komponenten/hilfe.md#screenshots-neu-erzeugen).

Nicht erlaubt: HTML (wird nicht übernommen), Mermaid-Diagramme, Links auf fremde Seiten (der Test lässt nur Hilfethemen, Anker und die Seiten `/neuigkeiten` und `/teilen` zu). Spitze Klammern wie `<name>` sehen für den Test wie HTML aus. Wer ein Beispiel für einen Befehl braucht, nimmt einen Codeblock.

## Stil

- „du“-Ansprache wie in der App, freundlich, kurze Sätze.
- Begriffe der Oberfläche wörtlich und **fett**: Knöpfe, Reiter und Felder genau so schreiben, wie sie in der App stehen („Neue Notiz“, „Key anlegen“).
- Technikbegriffe nur mit Erklärung. Beispiele mit erfundenen Namen und Orten, Adressen als `brain.example.de`. Keine echten Namen, Hostnamen oder E-Mail-Adressen (öffentliches Repository).
- Nur beschreiben, was die App heute kann. Jede Aussage am Code prüfen. Lieber ein Thema knapper als etwas Falsches.
