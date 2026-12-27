# Audio und Video

Sprachnachrichten, Besprechungen, Vorträge: Audio- und Videodateien spielst du direkt auf der Seite der Datei ab. Auf Wunsch schreibt die App mit, was gesprochen wird (Transkript). Danach findet die Suche die Aufnahme über jedes gesagte Wort, und ein Klick auf eine Zeitmarke springt an die Stelle.

## Abspielen

Lade die Datei wie jede andere unter **Dateien** hoch. Erkannt werden zum Beispiel MP3, M4A, WAV, OGG, FLAC, WebM, MP4, MOV und MKV, auch Sprachnachrichten aus WhatsApp (`.opus`). Auf der Seite der Datei steht oben der Player. Du kannst spulen, ohne dass die ganze Datei geladen wird. Ob ein Format abspielbar ist, entscheidet dein Browser; transkribieren lässt es sich trotzdem.

## Transkribieren

Unter dem Player steht der Abschnitt **Transkript**.

1. Drücke **Transkribieren**. Das darf, wer die Datei bearbeiten darf.
2. Die Aufnahme wird **eingereiht**. Danach **läuft** die Transkription, mit Fortschritt in Prozent, soweit bekannt. Die Seite aktualisiert sich von selbst.
3. Ist sie **fertig**, steht der Text in Absätzen da. Vor jedem Absatz steht die Zeitmarke.

Mit **Abbrechen** hältst du eine wartende oder laufende Transkription an. **Neu transkribieren** ersetzt ein vorhandenes Transkript.

![Datei-Seite mit Player und fertigem Transkript](../../public/hilfe-bilder/transkript.png)

Ein Klick auf eine **Zeitmarke** springt im Player an die Stelle und spielt ab. **Kopieren** legt den ganzen Text in die Zwischenablage. Klein darunter steht, wer transkribiert hat (dieser Server oder ein KI-Endpunkt) und mit welchem Modell.

> **Gut zu wissen:** Ein Transkript entsteht maschinell und kann Fehler enthalten, besonders bei Namen, Fachwörtern und Nebengeräuschen.

### Wenn der Knopf fehlt

Steht dort „Transkribieren ist hier nicht eingerichtet“, fehlt für diesen Ort noch ein Weg. Entweder hat ein Admin die Transkription auf dem Server nicht eingeschaltet, oder dem Projekt bzw. Topic ist kein KI-Endpunkt mit Transkription zugewiesen. Die Meldung sagt, was fehlt. Bei „wartet auf den KI-Endpunkt“ ist der Rechner mit dem Modell gerade aus; die Transkription läuft nach, sobald er wieder erreichbar ist.

## Diktieren

Statt zu tippen, kannst du einen Gedanken einsprechen. Neben dem Textfeld der Schnelleingabe auf der Übersicht steht dann **Diktieren** (am Handy nur ein Mikrofon), bei Notizen und bei Aufgaben, mit und ohne Schnelleingang.

1. Tippe auf **Diktieren**. Beim ersten Mal fragt der Browser, ob Digital Brain das Mikrofon nutzen darf. Die Bildschirmtastatur bleibt zu.
2. Sprich. Der Text erscheint gleich im Feld. Solange dort **erkennt …** steht, ist das letzte Stück noch vorläufig und kann sich noch ändern. Vorhandener Text bleibt stehen. Warst du gerade im Feld, kommt das Gesagte an die Stelle des Cursors, sonst ans Ende.
3. Tippe auf **Stopp**. Der Text bleibt im Feld. Korrigiere ihn, wenn nötig, und tippe auf **Sichern** bzw. **Notiz anlegen**. Vorher wird nichts gespeichert.

![Diktieren am Handy: „Diktat läuft“ mit „erkennt …“ und dem Knopf „Stopp“, darüber der erkannte Text im Feld](../../public/hilfe-bilder/mobil-diktat.png)

Kurze Sprechpausen beenden das Diktat nicht. Sagst du eine Weile gar nichts, endet es von selbst mit „Nichts verstanden“. Am Handy piept es nach jeder Pause kurz, wenn die Erkennung weiterhört. Du kannst das Feld auch während des Diktats von Hand ändern; was danach gesagt wird, kommt an die Stelle, an der du zuletzt getippt hast.

> **Gut zu wissen:** Beim Diktieren verarbeitet der Erkennungsdienst deines Browsers die Sprache, bei Chrome ist das Google. Die Sprache geht dabei nicht an diesen Server, und die App speichert keine Aufnahme, nur den Text, den du sicherst.

### Wenn „Diktieren“ fehlt oder nicht geht

- **Kein Knopf:** Dein Browser bietet keine Spracherkennung an, zum Beispiel Firefox. Nimm das Mikrofon der Bildschirmtastatur deines Handys, das schreibt ebenfalls ins Feld.
- **„Kein Zugriff aufs Mikrofon“:** Erlaube das Mikrofon für Digital Brain in den Einstellungen des Browsers bzw. der App und tipp noch einmal auf **Diktieren**.
- **„Die Spracherkennung ist gerade nicht erreichbar“:** Die Erkennung braucht eine Internetverbindung. Der Text bis dahin bleibt im Feld.
- **Wiederholte Wörter:** Sagst du dasselbe Wort zweimal direkt hintereinander, steht es manchmal nur einmal da. Ergänze es vor dem Sichern.

Früher gab es an dieser Stelle **Sprachnotizen**, die als Audiodatei im Ordner „Sprachnotizen“ deines Eingangs landeten. Diese Aufnahmen und die Notizen daraus bleiben erhalten. Neue Aufnahmen entstehen dort nicht mehr. Eine Audiodatei verwandelst du weiter mit **Transkribieren** und **Als Notiz übernehmen** in Text.

## Als Notiz übernehmen

**Als Notiz übernehmen** legt eine neue Notiz am selben Ort an. Sie enthält das Transkript mit den Zeitmarken und einen Verweis auf die Datei. Die Notiz kannst du dann wie jede andere bearbeiten, kürzen und ergänzen. Das Transkript an der Datei bleibt unverändert.

## Suchen in Aufnahmen

Sobald ein Transkript fertig ist, nimmt die Suche den Text auf. Ein Treffer zeigt „Transkript bei 1:15“ und führt auf die Seite der Datei, der Player springt an diese Stelle. In der Dateiliste steht bei solchen Dateien **Transkript vorhanden**.

## Neue Version

Lädst du mit **Neue Version** eine andere Aufnahme hoch, gehört das alte Transkript weiter zur alten Version. Auf der Seite steht es dann zusammengeklappt als **Veraltet**. Für die neue Version drückst du wieder **Transkribieren**, oder es geschieht automatisch (nächster Abschnitt).

## Automatisch transkribieren

Wer ein Projekt oder Topic verwaltet, kann unter **Einstellungen** → **KI-Auswertung** einschalten: **Neue Audio- und Videodateien automatisch transkribieren**. Dann wird jede neue Aufnahme an diesem Ort von selbst eingereiht, egal ob du sie hochlädst, über **Teilen** an die App schickst, aus dem Posteingang übernimmst oder ein KI-Assistent sie ablegt.

Dort legst du unter **Weg** auch fest, wer transkribiert:

| Weg | Bedeutung |
|---|---|
| **KI-Endpunkt, sonst auf diesem Server** | Vorgabe. Ist dem Ort ein Endpunkt mit Transkription zugewiesen, geht die Aufnahme dorthin; ist er nicht erreichbar oder gibt es keinen, übernimmt der Server, falls eingeschaltet. |
| **Nur über den KI-Endpunkt** | Nie auf dem Server. Ist der Endpunkt aus, wird gewartet. |
| **Nur auf diesem Server** | Die Aufnahme verlässt den Server nie. |

> **Gut zu wissen:** Geht die Aufnahme an einen KI-Endpunkt, wird die Tonspur dorthin übertragen. Bei einem **fremden Dienst** steht das als Hinweis neben dem Knopf. Mehr dazu unter [KI-Auswertung](18-ki-auswertung.md#transkription).

## Untertitel von YouTube

Für ein YouTube-Video brauchst du keine Datei. Speichere die Adresse als **Link** (siehe [Links sammeln](05-notizen.md#links-sammeln)). Auf der Seite des Links steht dann der Abschnitt **Transkript**.

1. Drücke **Transkript von YouTube holen**. Das darf, wer den Link bearbeiten darf.
2. Die App holt die Untertitel, die das Video bei YouTube schon hat, auch automatisch erzeugte. Das Video selbst wird nicht geladen und nicht neu transkribiert.
3. Der Text steht in Absätzen mit Zeitmarken da. Ein Klick auf eine **Zeitmarke** öffnet das Video bei YouTube in einem neuen Tab genau an dieser Stelle.

Welche Sprache genommen wird: zuerst deutsche Untertitel des Kanals, sonst Untertitel des Kanals in der Sprache des Videos, sonst die automatisch erzeugten. Nach dem ersten Holen zeigt die Auswahl **Sprache** alle Spuren des Videos. Automatisch erzeugte sind gekennzeichnet. Wähle eine aus und drücke **Erneut von YouTube holen**. Das ersetzt das vorhandene Transkript, die App fragt vorher nach. Übersetzungen durch YouTube holt die App nicht.

**Kopieren**, **Als Notiz übernehmen** und die Suche funktionieren wie bei Aufnahmen. Ein Treffer zeigt „Transkript bei 1:23“ und führt zum Link. Der passende Absatz ist dort hervorgehoben.

Wenn es nicht klappt, steht der Grund im Abschnitt:

| Meldung | Bedeutung |
|---|---|
| Dieses Video hat keine Untertitel. | Das Video hat weder eigene noch automatisch erzeugte Untertitel. |
| YouTube hat den Abruf abgelehnt – später erneut versuchen. | YouTube hat die Anfrage des Servers nicht beantwortet, etwa weil es zu viele Anfragen von dort sieht. Ein vorhandenes Transkript bleibt stehen. |
| Das Video ist bei YouTube nicht abrufbar. | Das Video ist privat, gelöscht, gesperrt oder nur nach Anmeldung zu sehen. |
| Links abrufen ist ausgeschaltet | Ein Admin muss unter **Verwaltung** → **Administration** das Abrufen von Links einschalten. |

> **Gut zu wissen:** Der Text kommt von YouTube. Automatisch erzeugte Untertitel enthalten oft Fehler, besonders bei Namen und Fachwörtern. Änderst du die Adresse des Links auf ein anderes Video, verfällt das Transkript.

## Archivierte Projekte

In einem archivierten Projekt kannst du Transkripte lesen, kopieren und abspielen, aber nichts Neues transkribieren und keine Untertitel von YouTube holen. Eingereihte Aufträge ruhen.

## Mit KI-Assistenten

Ein verbundener KI-Assistent liest mit `get_file` das Transkript einer Aufnahme (auf Wunsch mit Zeitmarken) und kann mit `transcribe_file` eine Transkription anstoßen, wenn sein Schlüssel dort schreiben darf. Mit `get_link` bekommt er auch das Transkript eines YouTube-Links. Holen kann er es nicht, das geht nur in der App.
