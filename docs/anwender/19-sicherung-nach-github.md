# Sicherung nach GitHub

Du kannst ein Projekt oder Topic zusätzlich in ein **privates** Repository bei GitHub sichern lassen. Darin liegt derselbe Inhalt wie im Export: Notizen als Markdown, Dateien im Original, Grafiken als Quelltext. Jede Sicherung mit Änderungen wird ein neuer Stand (Commit), so siehst du auf GitHub auch, was sich wann geändert hat.

## Was du wissen solltest

- **Die Inhalte verlassen die App.** Sie liegen danach auch bei GitHub. Richte die Sicherung nur für Orte ein, bei denen das in Ordnung ist.
- **Nur in eine Richtung.** Aus GitHub kommt nichts zurück in die App. Änderungen, die du auf GitHub machst, übernimmt die App nicht.
- **Nur private Repos.** Vor dem Einrichten und vor jeder Sicherung prüft die App, dass das Repo privat ist. Ein öffentliches Repo lehnt sie ab.
- **Gesichert wird, was die einrichtende Person lesen darf.** Bei einem Projekt also alle Topics, die sie sehen kann. Ältere Versionen, Mitglieder, Rechte und Repos kommen nicht mit, genau wie beim Export.
- **Dateien über 100 MB** nimmt GitHub nicht an. Sie werden ausgelassen und in der Datei `ausgelassene-dateien.md` im Repo und unter dem letzten Lauf genannt.
- Gesichert wird, wenn jemand **Jetzt sichern** drückt oder ein KI-Assistent die Sicherung auslöst. Einen Zeitplan gibt es nicht.

## Wer darf was?

| Rolle am Ort | Was geht |
|---|---|
| **Lesen** | Ziel und letzten Lauf sehen |
| **Bearbeiten** | zusätzlich **Jetzt sichern** |
| **Verwalten** | zusätzlich das Ziel einrichten, ändern und entfernen |

In einem privaten Projekt richtet nur die Eigentümerin bzw. der Eigentümer ein. Verliert die Person, die eingerichtet hat, die Rolle **Verwalten**, sichert das Ziel nichts mehr, bis jemand es neu einrichtet.

## Sicherung einrichten

Du brauchst ein Konto bei GitHub.

1. Lege auf GitHub ein neues, **privates** Repository an, am besten leer. Ein Name wie „sicherung-garten“ genügt.
2. Erzeuge auf GitHub unter den Entwickler-Einstellungen ein **fein abgestuftes Token** (Fine-grained personal access token). Wähle nur dieses eine Repository aus, gib ihm die Berechtigung **Contents: Read and write** und ein Ablaufdatum.
3. Öffne in der App das Projekt oder Topic und links unter **Einstellungen** den Punkt **Export und Sicherung**.
4. Klapp dort die Zeile **Sicherung nach GitHub** auf. Dort trägst du unter **Ziel einrichten** das **Repo** ein, als „besitzer/name“ oder als Adresse von GitHub. Den **Branch** kannst du so lassen („main“).
5. Füge das Token unter **Zugriffstoken** ein und drücke **Ziel einrichten**.

Die App fragt dabei bei GitHub nach, ob das Repo privat ist und das Token schreiben darf. Erst dann speichert sie. Das Token ist danach nur noch verschlüsselt gespeichert, niemand bekommt es wieder angezeigt.

> **Gut zu wissen:** Ein Token, das nur für ein einziges Repo gilt, ist sicherer als eines für dein ganzes Konto. Läuft es ab, erzeugst du ein neues und trägst es unter **Ziel ändern** ein. Lässt du das Feld leer, bleibt das bisherige Token.

## Jetzt sichern

Klapp die Zeile **Sicherung nach GitHub** auf und drück auf **Jetzt sichern**. Die Zeile zeigt auch eingeklappt, wann zuletzt gesichert wurde; schlägt eine Sicherung fehl, klappt sie von selbst auf. Die Sicherung läuft im Hintergrund. Die Seite zeigt **Sicherung ist eingereiht** bzw. **Sicherung läuft** und danach das Ergebnis:

- **neuer Commit** mit einer Kennung: Es gab Änderungen, sie sind jetzt auf GitHub.
- **keine Änderungen seit dem letzten Stand**: Alles war schon gesichert.
- **fehlgeschlagen** mit Grund: Es wurde nichts verändert.

Drückst du noch einmal, während eine Sicherung wartet oder läuft, startet keine zweite.

Mit einem KI-Assistenten geht das auch: Er kann den Stand abfragen und die Sicherung auslösen, wenn sein API-Key schreiben darf (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)). Einrichten kann er sie nicht.

## Wenn etwas nicht klappt

| Meldung | Was tun |
|---|---|
| **Ziel ist öffentlich** | Das Repo auf GitHub wieder privat schalten. |
| **GitHub lehnt das Token ab** oder **Das Token darf … nicht schreiben** | Neues Token mit **Contents: Read and write** für dieses Repo erzeugen und unter **Ziel ändern** eintragen. |
| **Repo … nicht gefunden** | Schreibweise prüfen und ob das Token für genau dieses Repo gilt. |
| **Der Branch … weicht vom letzten Stand der Sicherung ab** | Auf GitHub hat jemand etwas in den Branch geschrieben. Die App überschreibt das nicht. Nimm die Änderung dort zurück oder entferne das Ziel und richte es mit einem neuen Branch oder leeren Repo neu ein. |
| **Die Person, die das Ziel eingerichtet hat, darf es nicht mehr verwalten** | Jemand mit **Verwalten** richtet das Ziel neu ein. |

## Ziel entfernen

Unter **Ziel ändern** drückst du **Ziel entfernen** und bestätigst. Die App sichert dann nicht mehr dorthin. Das Repo auf GitHub bleibt, wie es ist. Löschen kannst du es nur auf GitHub.
