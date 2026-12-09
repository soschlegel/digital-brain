# Mitglieder und Rechte

Du bestimmst, wer in deinen Projekten mitarbeiten darf und was die Person dort darf. Das lässt sich für ein ganzes Projekt oder nur für ein einzelnes Topic festlegen.

## Die Rollen

Es gibt drei Rollen. Sie bauen aufeinander auf: Wer bearbeiten darf, darf auch lesen.

| Rolle | Das darf die Person |
|---|---|
| **Lesen** | Alles ansehen, durchsuchen und herunterladen. Nichts verändern. |
| **Bearbeiten** | Zusätzlich Notizen, Dateien, Grafiken und Repos anlegen, ändern, verschieben und löschen. Auch in Repos pushen. |
| **Verwalten** | Zusätzlich Mitglieder eintragen und Rollen ändern, Topics anlegen, Projekt oder Topic umbenennen oder löschen. Das [Push-Ziel](09-repos-und-git.md#push-ziel) eines Repos einrichten und den Brain-Stand dorthin erzwingen. |

Dazu kommen zwei besondere Fälle:

- **Eigentümer:** Wer ein Projekt anlegt, hat darin immer alle Rechte.
- **Admins:** Admins der Installation haben überall alle Rechte — außer in [privaten Projekten](03-projekte-und-topics.md#private-projekte). Dort zählt ein Admin wie jeder andere: Er sieht nur, was ihm eine eingetragene Rolle erlaubt.

**Verschieben in ein anderes Projekt** braucht **Bearbeiten** an beiden Orten: dort, wo der Inhalt liegt, und dort, wohin er soll. Danach gelten für ihn die Rechte am neuen Ort — die Mitglieder des alten Projekts sehen ihn nicht mehr, die des neuen schon. Siehe [Inhalte umziehen](03-projekte-und-topics.md#inhalte-umziehen).

## Mitglied hinzufügen

Das geht links unter **Einstellungen** → **Mitglieder** eines Projekts oder Topics (schmal hinter dem Reiter **Einstellungen**). Den Punkt siehst du nur, wenn du dort verwalten darfst.

1. Gib bei **E-Mail-Adresse** genau die Adresse ein, mit der die Person eingeladen wurde.
2. Wähle die **Rolle**.
3. Drück auf **Hinzufügen**.

Die Person muss schon in Digital Brain eingeladen sein. Neue Leute lädt ein Admin ein, siehe [Für Admins](14-fuer-admins.md). Findet die App die Adresse nicht, liegt es an einem Tippfehler oder die Person ist gesperrt. Die Meldung ist in beiden Fällen dieselbe.

Admins sehen statt des Adressfelds eine Auswahl **Nutzer** mit allen eingeladenen Personen.

In der Liste kannst du eine Rolle ändern (Rolle wählen, dann erscheint **Ändern**) oder jemanden mit **Entfernen** herausnehmen. Oben steht der **Eigentümer** des Projekts; er hat immer alle Rechte.

![Einstellungen → „Mitglieder“ eines Projekts mit Eigentümerin, einem Mitglied und dem Formular „Mitglied hinzufügen“](../../public/hilfe-bilder/mitglieder.png)

## Die Projekt-Rolle gilt auch für neue Topics

Die Rolle im Projekt gilt für alle Topics des Projekts, auch für Topics, die erst später angelegt werden. Wer im Projekt **Bearbeiten** hat, darf also auch im neuen Topic von nächster Woche bearbeiten, ohne dass jemand etwas einträgt. Anders ist es nur in Topics, in denen für die Person eine eigene Topic-Rolle steht (nächster Abschnitt).

Admins sehen alle Rechte einer Person auf einen Blick: Auf dem Reiter **Mitglieder** ist jede E-Mail-Adresse für sie ein Link zur Seite der Person in der Benutzerverwaltung (siehe [Für Admins](14-fuer-admins.md#rechte-in-projekten-und-topics)).

## Rechte nur für ein Topic

Du kannst jemanden auch nur für ein Topic eintragen. Dann sieht die Person vom Projekt nur den Namen und dieses Topic, sonst nichts.

Im Reiter **Mitglieder** eines Topics lässt sich außerdem die Rolle eines Projektmitglieds für dieses Topic ändern. Die Topic-Rolle ersetzt dort die Projekt-Rolle, nach oben und nach unten. Mit der Rolle **Kein Zugriff** verschwindet das Topic für diese Person ganz.

## Beispiele

Im Projekt „Garten“ arbeiten Anna und Ben. Beide haben im Projekt die Rolle **Bearbeiten**. Ben soll das Topic „Steuer“ nicht sehen. Dafür trägst du ihn im Topic „Steuer“ mit der Rolle **Kein Zugriff** ein. Alle anderen Topics sieht er weiter.

Umgekehrt geht es auch: Clara darf im Projekt „Haus & Garten“ nur **Lesen**. Im Topic „Garten“ soll sie mitschreiben. Trag sie im Reiter **Mitglieder** des Topics „Garten“ mit **Bearbeiten** ein. Dort darf sie dann mehr als im übrigen Projekt.

Eine Nachbarin soll nur die Gartenpläne sehen: Trag sie nur im Topic „Garten“ mit **Lesen** ein, nicht im Projekt. Sie sieht vom Projekt dann nur den Namen und dieses eine Topic.

## Was die Suche und KI-Assistenten sehen

Die Suche zeigt dir nur, was du lesen darfst. Ein KI-Assistent bekommt höchstens die Rechte, die du selbst hast, und darf nur das, was du seinem API-Key freigibst (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)).

Nimmt dir jemand ein Recht weg, gilt das sofort: auch für die Suche, für Git und für deine API-Keys.

## Typische Stolpersteine

- **„Die App findet die Adresse nicht.“** Die Person ist noch nicht eingeladen, die Adresse hat einen Tippfehler, oder die Person nutzt bei GitHub oder Google eine andere Adresse. Ein Admin kann das unter **Verwaltung**, Reiter **Benutzerverwaltung**, prüfen.
- **„Ben sieht ein Topic nicht, obwohl er im Projekt Mitglied ist.“** Im Topic ist für ihn **Kein Zugriff** eingetragen. Ändere oder entferne den Eintrag im Reiter **Mitglieder** des Topics.
- **„Ich kann jemanden nicht zum Verwalter eines Topics machen.“** Topic-Mitglieder verwalten darf nur, wer im Topic selbst **Verwalten** hat.
- **Rechte für einzelne Notizen oder Dateien gibt es nicht.** Lege vertrauliche Inhalte in ein eigenes Topic.
- **„Ich kann Mitglieder nur ansehen, nicht ändern.“** Das Projekt ist [archiviert](03-projekte-und-topics.md#archivieren). Dann gilt für alle nur noch Lesen, egal welche Rolle eingetragen ist; die Rollen selbst bleiben gespeichert. Stell das Projekt wieder her, um Mitglieder zu ändern.