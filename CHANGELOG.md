# Änderungsprotokoll

Hier steht, was sich mit jedem Release für Anwender und Betreiber ändert.
Je Release gibt es einen Eintrag, das neueste steht ganz oben. Die Überschrift
lautet `JJJJ-MM-TT.N — Kurztitel`: Datum ist der Tag des Merges nach `main`,
`N` die laufende Nummer an diesem Tag. Die Nummer des Pull Requests ist
verknüpft. Einträge sind in Anwendersprache geschrieben; Hinweise für den
Betrieb beim Update und Sicherheitsrelevantes sind eigens benannt.

## 2027-01-01.2 — Verwaltung öffnet schneller ([#202](https://github.com/soschlegel/digital-brain/pull/202))

- **Verwaltung:** Der erste Aufruf der Administration nach einer Pause dauerte
  lange. Die Seite startete dabei jedes Mal die Programme für Texterkennung und
  Transkription, nur um zu sehen, ob sie da sind. Jetzt sieht sie nur nach, ob
  die Programme vorhanden sind. Darauf musst du beim Öffnen nicht mehr warten.

## 2027-01-01.1 — Suchtreffer springen beim Laden nicht mehr ([#198](https://github.com/soschlegel/digital-brain/pull/198))

- **Suche:** Beim Öffnen der Suchseite rutschten die Treffer manchmal kurz nach
  dem Erscheinen nach oben, vor allem bei langen Projektnamen. Ein Klick in
  diesem Moment blieb ohne Wirkung. Die Treffer bleiben jetzt stehen.

## 2026-12-31.2 — API-Keys: aufräumen und schneller Rechte vergeben ([#195](https://github.com/soschlegel/digital-brain/pull/195))

- **Inaktive Keys löschen:** Widerrufene und abgelaufene API-Keys stehen jetzt
  eingeklappt unter **Inaktive Keys**. Du löschst sie einzeln oder alle auf
  einmal; das ist endgültig. Aktive Keys musst du vorher widerrufen.
- **Kürzere Liste:** Die Rechte eines Keys stehen gebündelt in wenigen Zeilen,
  zum Beispiel „Schreiben: Haus, Garten / Beete“, statt in einer Zeile je Recht.
- **Rechte vergeben:** Beim Anlegen und Bearbeiten suchst du Projekte und Topics
  nach Namen. Topics sind eingeklappt, und eine Zeile fasst zusammen, was du
  ausgewählt hast. An den Rechten vorhandener Keys ändert sich nichts.

## 2026-12-31.1 — „Index neu aufbauen“ liest wirklich alles neu ein ([#193](https://github.com/soschlegel/digital-brain/pull/193))

- **Repos:** **Index neu aufbauen** in den Einstellungen eines Repos liest jetzt
  alle Dateien des Standard-Branches neu ein. Bisher ließ es unveränderte Dateien
  aus, sodass ein falscher Eintrag in der Suche bestehen bleiben konnte. Bei einem
  großen Repo dauert der Neuaufbau deshalb länger als bisher. Die Suche
  funktioniert währenddessen weiter.
- **Neu indexieren** und die Aktualisierung nach einem Push oder Abruf lesen wie
  bisher nur geänderte Dateien ein.

## 2026-12-30.3 — Schneller weiter nach einem Absturz, HTML-Vorschau sicherer in Safari-Technik ([#191](https://github.com/soschlegel/digital-brain/pull/191))

- **Texterkennung und Transkription nach einem Absturz:** Fällt der Server mitten
  in der Arbeit aus, geht es nach dem Neustart meist nach wenigen Sekunden
  weiter. Bisher stand der Auftrag bis zu 45 Minuten auf „läuft“.
- **Datenschutz:** Zwischendateien aus einem abgebrochenen Lauf, zum Beispiel
  Bilder der Seiten eines eingescannten Dokuments, löscht die App jetzt beim
  nächsten Start. Bisher konnten sie auf dem Server liegen bleiben.
- Für den Betrieb: Der Worker räumt beim Start die Ordner `texterkennung/`,
  `transkription/` und `github-sicherung/` sowie halb geladene Whisper-Modelle auf,
  auch Reste aus früheren Abstürzen. Einzustellen ist nichts.
- **Sicherheit:** Eine HTML-Datei in der Vorschau konnte in Browsern auf
  WebKit-Basis (die Technik von Safari) Adressen der App mit deiner Anmeldung
  aufrufen. Lesen oder anzeigen konnte sie die Antwort nicht. Solche Aufrufe
  gelten jetzt in jedem aktuellen Browser als nicht angemeldet.

## 2026-12-30.2 — Einheitliche Meldung „Nicht gefunden“, sicherere Texterkennung ([#188](https://github.com/soschlegel/digital-brain/pull/188))

- **Kein Rückschluss auf Fremdes:** Fehlt ein Inhalt oder darfst du ihn nicht sehen,
  meldet die App jetzt in beiden Fällen dasselbe, meist „Nicht gefunden — gelöscht
  oder für dich nicht sichtbar.“ Bisher unterschied sich der Wortlaut an manchen Stellen, und daran
  ließ sich ablesen, ob es den Inhalt gibt. Das gilt auch, wenn du beim Verschieben
  ein Topic angibst, das du nicht sehen darfst.
- **Beschädigte TIFF-Dateien:** Lässt sich die erste oder einzige Seite nicht
  lesen, steht das jetzt unter **Erstauswertung** dabei. Bisher hieß es nur „kein
  Text erkannt“, oder die Seite fehlte ohne Hinweis. Ließ sich gar keine Seite
  lesen, gibt es auch hier **Erneut lesen**. TIFF-Dateien in einer Bauart, die die
  App nicht lesen kann, nennt sie ebenfalls.
- **Sicherheit:** Die Texterkennung liest nur noch Dateien, die wirklich Bilder
  sind. Bisher konnte eine präparierte Datei mit Bildendung sie dazu bringen,
  andere Bilder auf dem Server zu lesen; dafür musste man deren genauen
  Speicherort kennen.

## 2026-12-30.1 — Vorschau für HTML-Dateien ([#185](https://github.com/soschlegel/digital-brain/pull/185))

- **HTML-Dateien ausprobieren:** Auf der Seite einer HTML-Datei gibt es über dem
  Quelltext jetzt den Knopf **Vorschau**. Damit läuft die Datei direkt in der App,
  zum Beispiel eine klickbare Animation. **Vollbild** ist möglich, **Quelltext**
  bringt dich jederzeit zurück. Das geht auch mit älteren Fassungen und in
  öffentlich geteilten Dateien und Topics.
- **Sicher abgeschottet:** Die Vorschau startet nur, wenn du sie anklickst. Die
  Datei kommt dabei nicht an deine Inhalte oder deine Anmeldung und lädt nichts aus
  dem Internet. Bilder, Schriften und Programmteile von anderen Webseiten fehlen
  deshalb. Dateien über 5 MB zeigt die App weiter nur als Quelltext.
- Für den Betrieb: Steht `CSP_MODE` auf `off` oder `report-only`, gibt es den Knopf
  nicht, weil dann ein Teil des Schutzes fehlt.

## 2026-12-29.10 — Erneut lesen auch nach Zeitlimit ([#183](https://github.com/soschlegel/digital-brain/pull/183))

- **Erneut lesen:** Den Knopf unter **Erstauswertung** gibt es jetzt auch, wenn
  dort „kein Text erkannt“ steht, sich aber keine einzige Seite lesen ließ, zum
  Beispiel weil es zu lange dauerte. Bisher blieb nur, die Datei neu
  hochzuladen. Du brauchst dafür Bearbeitungsrecht.
- Bei den meisten älteren Dateien erscheint der Knopf sofort. Fotos ohne Schrift
  und leere Seiten bekommen ihn nicht, dort fände die Texterkennung wieder nichts.

## 2026-12-29.9 — Texterkennung erneut starten ([#181](https://github.com/soschlegel/digital-brain/pull/181))

- **Erneut lesen:** Ist die Texterkennung an einer Datei fehlgeschlagen, steht
  unter **Erstauswertung** jetzt der Knopf **Erneut lesen**. Er startet sie mit
  derselben Datei noch einmal, auch bei älteren Dateien. Du brauchst dafür
  Bearbeitungsrecht. Einen neuen Scan musst du nur noch hochladen, wenn die Datei
  selbst beschädigt ist.
- **Mit KI lesen:** Hört die KI mitten auf einer Seite auf, steht das jetzt dabei,
  zum Beispiel „Auf Seite 3 hat die KI vorzeitig aufgehört; der Text ist
  vermutlich unvollständig“. Bisher fehlte der Rest ohne Hinweis.
- **Lange TIFF-Dateien:** Auch bei Scans und Faxen im TIFF-Format liest die
  Texterkennung jetzt höchstens so viele Seiten wie bei PDFs, in der Regel 20.
  Bleiben Seiten übrig, steht das dabei. Eine unlesbare Seite hält die übrigen
  nicht mehr auf. Schon gelesene TIFF-Dateien behalten ihren Text.
- **Links:** Der Hinweis, dass von einer sehr langen Zielseite nur der Anfang
  gespeichert ist, bleibt jetzt stehen, wenn ein neuer Abruf ausfällt, etwa weil
  der Link inzwischen archiviert ist.
- Für den Betrieb: `OCR_MAX_PAGES` gilt jetzt auch für mehrseitige TIFF-Dateien.
  Das Zeitlimit von 180 Sekunden zählt dort je Seite statt für die ganze Datei.
- Für den Betrieb: Hört die KI beim Lesen von Scans oft vorzeitig auf, erhöhe am
  KI-Endpunkt die Grenze **Antwort (Token)**.

## 2026-12-29.8 — Texterkennung: robuster und mit TIFF ([#179](https://github.com/soschlegel/digital-brain/pull/179))

- **Eine kaputte Seite stört nicht mehr:** Lässt sich in einem gescannten PDF
  eine einzelne Seite nicht verarbeiten, liest die Texterkennung die übrigen
  trotzdem. Die fehlende Seite steht unter **Erstauswertung**. Bisher galt die
  ganze Datei als fehlgeschlagen.
- **TIFF-Dateien** vom Scanner oder Fax liest die Texterkennung jetzt wie Fotos,
  auch mit mehreren Seiten, und die Suche findet ihren Text. Eine Vorschau gibt
  es dafür nicht. Schon hochgeladene TIFF-Dateien liest die App nach
  **Neu indexieren**.
- **Mit KI lesen** überspringt Seiten, die schon eigenen Text haben. Das spart
  Anfragen, und in langen Dateien kommen mehr eingescannte Seiten an die Reihe.
- **Hinweise bei gekürztem Text:** Steht auf einer Seite mehr Text, als die App
  beim KI-Lesen übernimmt, steht das jetzt dabei. Bei sehr langen Zielseiten von
  Links nennt der Hinweis jetzt die Grenze von 100.000 Zeichen.
- **TIFF- und BMP-Bilder** bieten **Mit KI lesen** nicht an, weil die KI diese
  Formate nicht annimmt. Die normale Texterkennung liest sie.
- **Schon gelesene Dateien** behalten ihr Ergebnis. Eine gescheiterte Datei liest
  die App erst wieder, wenn du einen neuen Scan als **Neue Version** hochlädst.

## 2026-12-29.7 — Sehen, welche Version läuft ([#178](https://github.com/soschlegel/digital-brain/pull/178))

- **Konto-Menü:** Unter deiner E-Mail-Adresse steht jetzt klein, welche Version
  der App läuft. Am Handy steht sie unter **Mehr** ganz unten.
- **Neuigkeiten:** Oben auf der Seite steht ebenfalls „Du nutzt Version …“.
- **Administration:** Admins sehen unter **Laufende Version** zusätzlich, aus
  welchem Stand (Commit) und wann die laufende App gebaut wurde.
- **KI-Assistenten** können die Version nennen, zum Beispiel auf die Frage
  „Welche Version von Digital Brain läuft?“.
- Wer nicht angemeldet ist, sieht die Version nicht, auch nicht auf öffentlich
  geteilten Seiten.
- Für den Betrieb: Nach einem Update zeigt **Verwaltung → Laufende Version**, ob
  das neue Image läuft. Einzustellen ist nichts, die Angaben stecken im Image.

## 2026-12-29.6 — Klare Hinweise, wenn nicht alles gelesen wurde ([#177](https://github.com/soschlegel/digital-brain/pull/177))

- **Mit KI lesen:** Das Bildmodell liest in der Regel nur 10 Seiten je Datei.
  Bleiben Seiten übrig, steht das jetzt unter **Erstauswertung**, zum Beispiel
  „Nur 10 von 34 Seiten mit KI gelesen“. Der Hinweis der Texterkennung bleibt
  daneben stehen.
- **PDFs mit einzelnen eingescannten Seiten:** Solche Seiten liest die App
  weiterhin nicht, sagt es aber: „3 Seiten ohne Text wurden nicht gelesen“.
- **Bilder, die nicht gelesen werden:** Ist ein Bild größer als 20 MB oder hat
  es ein fremdes Format (etwa HEIC), steht jetzt dieser Grund da. Bisher sah es
  aus, als käme noch etwas.
- **Unlesbare Seiten:** Statt nur der letzten nennt die App die Anzahl und die
  ersten betroffenen Seiten.
- **Sehr lange Texte:** Kurzauszug, Termine, Beträge und IBANs stammen nur aus
  den ersten 150.000 Zeichen. Das steht jetzt dabei.
- **Kein falscher Hinweis mehr** bei Scans, die genau so viele Seiten haben, wie
  die Texterkennung höchstens liest.
- **Neue Version:** Unter **Erstauswertung** steht nicht mehr das Leseergebnis
  der vorigen Fassung.
- **Schon vorhandene Dateien:** Die Hinweise zu einzelnen eingescannten Seiten
  und zu langen Texten erscheinen nach **Neu indexieren**, der zum KI-Lesen nach
  **Erneut mit KI lesen**. Die Gründe bei Bildern stehen sofort da.

## 2026-12-29.5 — Hinweis, wenn die Texterkennung nicht alle Seiten liest ([#174](https://github.com/soschlegel/digital-brain/pull/174))

- **Lange Scans:** Die Texterkennung liest je Datei nur eine begrenzte Zahl von
  Seiten, in der Regel 20. Fehlte deshalb ein Teil, stand das meist nicht da.
  Jetzt steht unter **Erstauswertung** zum Beispiel „Nur 20 von 35 Seiten ohne
  Text wurden gelesen“, auch wenn auf den gelesenen Seiten kein Text war.
- **Schon gelesene Dateien** bekommen den Hinweis nicht nachträglich, auch nicht
  mit **Neu indexieren**.

## 2026-12-29.4 — Keine verlorenen Änderungen beim Neuladen ([#174](https://github.com/soschlegel/digital-brain/pull/174))

- **Rückfrage beim Verlassen:** Schalter, Auswahlfelder und
  Aufgaben-Kästchen zeigen den neuen Stand sofort, gespeichert ist er einen
  Augenblick später. Lädst du genau dann neu oder schließt den Tab, fragt der
  Browser jetzt nach. Bisher ging die Änderung ohne Hinweis verloren. Das gilt
  auch für **+ Eintrag**, Anheften, Ausblenden, Stichworte und erkannte
  Termine. Am Handy zeigen viele Browser diese Frage nicht.
- **Abgelehnte Auswahl:** Lassen sich **Farbschema**, **Startansicht** oder die
  **Reihenfolge** der Projekte nicht speichern, springt die Auswahl zurück und
  eine Meldung sagt, warum. Bisher sah sie gespeichert aus.

## 2026-12-29.3 — Seitenleiste bleibt stehen ([#172](https://github.com/soschlegel/digital-brain/pull/172))

- **Seitenleiste am Computer:** Mit vielen Projekten wanderte die Leiste beim
  Scrollen nach oben aus dem Bild, und unter kurzen Seiten blieb viel leerer
  Raum. Jetzt bleibt sie stehen, nur der Inhalt scrollt.
- **Projektliste ohne störende Rollbalken:** Die Liste scrollst du weiter mit
  Mausrad, Touchpad oder Tastatur. Ein weicher Auslauf zeigt, dass noch
  Projekte folgen.
- **Eingeklappte Leiste:** Die Projektkacheln stehen wieder mittig unter den
  Symbolen, und der Punkt für Neues ist ganz zu sehen.

## 2026-12-29.2 — Hinweis auch beim Bearbeiten in geteilten Topics ([#169](https://github.com/soschlegel/digital-brain/pull/169))

- **Hinweis beim Bearbeiten:** Änderst du etwas in einem öffentlich geteilten
  Topic, steht dort jetzt: „Dieses Topic ist öffentlich geteilt. Änderungen sind
  für Besucher mit dem Link sichtbar.“ Das gilt für Notizen, gespeicherte Links,
  Grafiken, **Neue Version** und **Umbenennen** einer Datei und das
  Wiederherstellen älterer Versionen. Gespeichert wird wie immer, ohne
  Rückfrage.
- **Aufgabenlisten:** Beim Feld **+ Eintrag** erscheint der Hinweis, sobald du
  tippst. Beim Abhaken steht keiner.
- **Posteingang:** Auch **Neue Mails zur Notiz hinzufügen** weist darauf hin,
  wenn die Notiz in einem geteilten Topic liegt.
- **Ohne JavaScript:** In der Auswahlliste der Orte steht hinter geteilten
  Topics „(öffentlich geteilt)“.
- **KI-Assistenten** bekommen den Hinweis jetzt auch, wenn ihr Aufruf nichts
  geändert hat, und beim Ersetzen eines Bilds, das eine Notiz im geteilten Topic
  zeigt.

## 2026-12-29.1 — Hilfe zu Scans und Fotos berichtigt ([#169](https://github.com/soschlegel/digital-brain/pull/169))

- **Hilfe berichtigt:** Unter **Dateien** und **Suchen** stand noch, die App
  könne gescannte PDFs nicht lesen. Sie liest sie mit der Texterkennung.
- **Text fehlt trotzdem?** Die Stolpersteine unter **Dateien** erklären jetzt,
  woran es liegen kann und was du dann tun kannst.

## 2026-12-28.4 — Hilfe mit neuen Bildern ([#165](https://github.com/soschlegel/digital-brain/pull/165))

- **Neue Bilder zum Teilen:** Die Hilfe zeigt jetzt, wo du eine Datei oder eine
  Grafik öffentlich teilst, wie du ein ganzes Topic teilst und was Besucher
  davon sehen. Dazu kommt ein Bild vom Hinweis beim Anlegen in einem geteilten
  Topic.
- **Neue Bilder zu Aufgaben:** Unter **Aufgaben** siehst du den Vorschlag
  **Datum erkannt** und die Ansicht **Vorschläge** mit **Alle übernehmen**.
- **Bilder auf dem heutigen Stand:** Das Menü **Mehr**, **Erinnerungen**,
  **Mitglieder**, die ruhige Startansicht, die KI-Kurzfassung und das Transkript
  sind neu aufgenommen. Aufgaben in Notizen stehen in den Bildern jetzt mit
  `@Datum`.
- **Texte berichtigt:** Zwei Beispiele für fällige Aufgaben nannten noch das
  Datum ohne `@`.

## 2026-12-28.3 — Klarere Überschriften bei Erinnerungen und Mitgliedern ([#164](https://github.com/soschlegel/digital-brain/pull/164))

- **Erinnerungen:** Unter **Einstellungen → Erinnerungen** stand „Push auf
  diesem Gerät“ zweimal untereinander. Die Karte heißt jetzt **Dieses Gerät**,
  der Schalter darin weiterhin **Push auf diesem Gerät**.
- **Mitglieder:** Der Reiter **Mitglieder** eines Projekts oder Topics hat jetzt
  oben eine Überschrift mit dem „?“ zur Hilfe, wie die Reiter **Notizen** oder
  **Aufgaben**.

## 2026-12-28.2 — Hinweis beim Anlegen in geteilten Topics ([#163](https://github.com/soschlegel/digital-brain/pull/163))

- **Hinweis am Formular:** Legst du in einem öffentlich geteilten Topic eine
  Notiz, einen Link, eine Datei, eine Grafik oder eine Aufgabe an, steht dort
  jetzt: „Dieses Topic ist öffentlich geteilt. Der Eintrag wird für Besucher mit
  dem Link sichtbar.“ Gespeichert wird wie immer, ohne Rückfrage.
- **Auch bei Schnellnotiz und Teilen vom Handy:** Sobald du ein geteiltes Topic
  als Ort wählst, erscheint der Hinweis. Dasselbe gilt beim Übernehmen aus
  Posteingang, Transfer und Transkripten.
- **Wiederherstellen aus dem Archiv:** Der Hinweis steht auch über
  **Wiederherstellen**, bei einem Eintrag und bei mehreren.
- **KI-Assistenten:** Sie sehen vorher, welche Topics öffentlich geteilt sind,
  und bekommen nach dem Anlegen, Ändern oder Wiederherstellen denselben Satz.
- Wer teilen darf und was ein Link zeigt, bleibt unverändert.

## 2026-12-28.1 — Fälligkeit nur noch mit @Datum ([#163](https://github.com/soschlegel/digital-brain/pull/163))

- **Fällig mit @:** Eine Aufgabe ist jetzt nur noch fällig, wenn ein `@` direkt
  vor dem Datum steht: `@27.12.`, `@morgen` oder `@Freitag 15 Uhr`. Ein Datum
  ohne `@` bleibt Text. So wird aus einer Versionsnummer oder „Rechnung vom
  3.1.“ keine Fälligkeit mehr.
- **Deine bisherigen Aufgaben:** Fälligkeiten ohne `@` gehen nicht verloren,
  zählen aber vorerst nicht mehr: nicht unter **Heute**, nicht in den Zählern
  und nicht in den Erinnerungen. An der Aufgabe steht stattdessen **Datum
  erkannt** mit **Übernehmen** und **Kein Fälligkeitsdatum**. Auf der Seite
  **Aufgaben** findest du unter **Vorschläge** alle auf einmal und übernimmst
  sie mit **Alle übernehmen**.
- **Beim Eintippen:** Schreibst du in eine neue Aufgabe ein Datum ohne `@`,
  steht unter dem Feld zum Beispiel **Fällig morgen, Di 29.12.?**. Ein Tipp
  darauf setzt das `@`.
- **Überfälliges eintragen:** Mit `@` darf das Datum auch schon vorbei sein,
  die Aufgabe ist dann überfällig.
- **Namen gehen vor:** Heißt ein Mitglied wie ein Tag oder Monat, zum Beispiel
  August, ist mit `@August` die Person gemeint.
- **KI-Assistenten:** Sie können beim Anlegen einer Aufgabe die Fälligkeit
  angeben und sehen, welche Daten nur Vorschläge sind. Übernommene
  KI-Vorschläge mit Frist sind gleich fällig.
- Für den Betrieb: Nach dem Update stellt der Worker die vorhandenen Aufgaben
  beim ersten Start von selbst um. Notizen werden dabei nicht geändert. Wie
  viele es waren, steht in seinem Log.

## 2026-12-27.7 — Menü „Mehr“ am Handy ([#159](https://github.com/soschlegel/digital-brain/pull/159))

- **Scrollen im Menü:** Ist das Menü **Mehr** an einer Notiz, einem Link oder
  einer Datei länger als der Bildschirm, scrollst du jetzt nur noch darin. Es
  endet über der unteren Leiste, und die Seite dahinter bleibt stehen. Dasselbe
  gilt für **Neue Version** an Dateien und **Später** auf der Übersicht.
- **Neue Reihenfolge:** **Öffentlich teilen** steht jetzt weit oben im Menü,
  gleich nach dem Suchindex. Danach kommen **Später wieder zeigen**,
  **Verschieben**, **Checkliste**, **Eingang**, **Archiv** und zuletzt das
  Löschen, überall in derselben Reihenfolge.

## 2026-12-27.6 — Dateien, Grafiken und ganze Topics öffentlich teilen ([#159](https://github.com/soschlegel/digital-brain/pull/159))

- **Dateien und Grafiken teilen:** Wie Notizen und Links kannst du jetzt auch
  Dateien (Bilder, PDF, Office und andere) und Grafiken (Mermaid, Excalidraw)
  Menschen ohne Konto zeigen: Menü **Mehr** → **Öffentlich teilen …**, auf
  Wunsch mit Passwort und Ablauf. Bilder, PDFs, Texte, Ton und Videos zeigt
  die Seite gleich an, alles lässt sich herunterladen.
- **Ganzes Topic teilen:** Wer in einem Topic bearbeiten darf, findet unter
  dessen **Einstellungen** den Punkt **Öffentlich teilen** (in privaten
  Projekten nur der Eigentümer). Der Link zeigt immer, was gerade im Topic
  liegt, also auch alles, was du oder andere später dort ablegen. Archivierte
  Einträge und Repos sind nicht zu sehen. Verweise zwischen Inhalten des
  Topics lassen sich anklicken, alle anderen bleiben Text.
- **Hinweis beim Verschieben:** Verschiebst du etwas in ein öffentlich
  geteiltes Topic, sagt die App vorher, dass es damit öffentlich wird, auch
  beim Verschieben mehrerer Einträge. KI-Assistenten bekommen denselben
  Hinweis.
- **Etikett:** An jedem Inhalt in einem geteilten Topic steht jetzt **Topic
  öffentlich geteilt**.
- **Freigaben:** Die Übersicht zeigt auch die Links auf Dateien, Grafiken und
  Topics.
- **Datenschutzerklärung:** Sie nennt die neuen Arten (Fassung 12), solange
  öffentliche Links eingeschaltet sind.
- Für den Betrieb: Sind öffentliche Links eingeschaltet, gilt der Schalter
  sofort auch für Dateien, Grafiken und Topics. Nimmt dein Reverse-Proxy den
  Pfad `/s/` von einer eigenen Anmeldung aus, muss das auch für die
  Unterpfade gelten (neu: `/s/<token>/eintrag/…`).

## 2026-12-27.5 — Hilfe mit aktuellen Bildern ([#155](https://github.com/soschlegel/digital-brain/pull/155))

- **Bilder in der Hilfe:** Alle Bilder zeigen jetzt die aktuelle Oberfläche.
  Neu dazu kamen Bilder zur Anmerkung an einer Aufgabe, zu verknüpften
  Projekten, zum Blättern in langen Listen, zum Notiz-Editor am Handy und zu
  den Einstellungen unter **Darstellung**.

## 2026-12-27.4 — Texterkennung nach dem Wiederherstellen, verknüpfte Aufgaben erscheinen sofort ([#151](https://github.com/soschlegel/digital-brain/pull/151))

- **Scans in archivierten Projekten und Topics:** Hat ein Admin die
  Texterkennung eingeschaltet, während ein Projekt oder Topic archiviert war,
  blieben die Scans dort auch nach dem Wiederherstellen ohne Text. Jetzt liest
  die App sie nach dem Wiederherstellen von selbst, nach und nach. Dasselbe
  gilt für Scans, die beim Archivieren noch auf die Texterkennung warteten.
  Was du schon früher wiederhergestellt hast, holt die App nicht von selbst
  nach. Dafür kann ein Admin die Texterkennung einmal aus- und wieder
  einschalten.
- **Verknüpfte Aufgaben:** Verknüpfst du eine Aufgabe mit einem Projekt oder
  Topic, erscheint sie dort jetzt auch in einem schon offenen Fenster ohne
  Neuladen. Löst du die Verknüpfung, verschwindet sie. Wer die Aufgabe nicht
  lesen darf, bekommt davon weiterhin nichts mit.
- **Gleichlautende Aufgaben:** Schneidest du mehrere Zeilen mit demselben
  Wortlaut aus und fügst sie wieder ein, bekommt jede Zeile wieder eigene
  Verknüpfungen. Bisher landeten alle bei der ersten.
- **Sicherheit, Push-Mitteilungen:** Wer die geheime Push-Adresse eines
  fremden Geräts kannte, konnte es auf sein eigenes Konto umschreiben und so
  die Erinnerungen dort abstellen. Lesen konnte er sie nicht. Jetzt geht das
  nur noch aus dem Browser, zu dem die Adresse gehört. Meldest du dich im
  selben Browser mit einem anderen Konto an und schaltest Push ein, wechselt
  das Gerät wie bisher zu diesem Konto. Du musst nichts tun.
- **Suche:** Ohne **Archiv einschließen** antwortet die Suche in großen
  Beständen schneller. Außerdem übersieht die Suche nach Bedeutung seltener
  passende Einträge.
- Für den Betrieb: Für die Suche ist nichts zu tun, keine neuen Indizes und
  keine Wartezeit beim Update.

## 2026-12-27.3 — Restpunkte: Transfer, Stichworte, Aufgaben, Verschieben, Menüs und Startansicht ([#151](https://github.com/soschlegel/digital-brain/pull/151))

- **Transfer:** Übernimmst du einen Eintrag, der nur aus einer Web-Adresse
  besteht, wird er jetzt ein Link statt einer Notiz. Ist die Adresse dort
  schon gespeichert, führt dich die App zum vorhandenen Link.
- **Export und Sicherung nach GitHub** enthalten jetzt auch die Stichworte
  von Dateien, gesammelt in `dateien.json`.
- **Stichworte im Text:** `#wort` in eingerückten Code-Blöcken (vier
  Leerzeichen oder Tab) zählt nicht mehr als Stichwort. Eingerückter Text in
  Listen zählt weiter.
- **Neue Aufgabe:** Mit **+ Aufgabe** angelegte Aufgaben landen nicht mehr in
  einer Checkliste, wo sie gleich ausgeblendet wären. Ist die Notiz
  „Aufgaben“ selbst eine Checkliste, legt die App eine neue an.
- **Verknüpfte Projekte:** Wird aus einer Aufgabe ein eigenes Projekt, kannst
  du beides verbinden. Öffne die Aufgabe und wähle unter **Verknüpfte
  Projekte** ein Projekt oder Topic. Auf dessen Übersicht steht die Aufgabe
  dann unter **Verknüpfte Aufgaben**. Darf jemand die Aufgabe sehen, das
  Projekt aber nicht, steht dort nur **nicht freigegeben**, ohne Namen.
  KI-Assistenten können die Verknüpfungen lesen und mit Schreibrecht setzen.
- **Notiz verschieben über „Mehr“:** Eingefügte Bilder und Dateien ziehen
  jetzt mit um, wenn nur diese Notiz sie verwendet, wie schon beim
  Verschieben mehrerer Einträge. Bleibt etwas am alten Ort, steht danach über
  der Notiz, was und warum. Verschiebt ein KI-Assistent eine einzelne Notiz,
  gilt dasselbe, und er erfährt, was mitging und was blieb.
- **Archiv:** **Neu indexieren** ist für archivierte Notizen und Links jetzt
  auch auf dem Server gesperrt, nicht nur in der Oberfläche.
- **Menü „Mehr“ am Computer:** Das Menü an Notizen, Links und Dateien bleibt
  jetzt ganz im Fenster. Ist es länger, scrollst du darin. Die Ortswahl zum
  Verschieben ist auch dann ganz zu sehen.
- **Menü „Mehr“ schließt sich nach jeder Aktion:** Ob Checkliste, Eingang,
  Archiv, Umbenennen oder **Neu indexieren**: Das Menü geht zu, und unten steht
  kurz das Ergebnis. Klappt etwas nicht, bleibt es offen und sagt, warum. Auch
  **Wiederherstellen** meldet sich jetzt unten.
- **Später wieder zeigen:** Hast du einen Tag gewählt, schließt sich das Menü
  von selbst, und unten steht kurz, ab wann der Eintrag wieder da ist. Das
  geht jetzt auch bei **Dateien**, ebenfalls unter **Mehr**. In den Listen der
  Notizen, Links und Dateien steht der Tag klein am Eintrag, zum Beispiel
  „ab 1.3.“. Nur du siehst ihn. KI-Assistenten können Dateien ebenso für
  später vormerken. Mit der Tastatur geht es nach **Gesehen** und **Später**
  gleich beim nächsten Eintrag weiter.
- **Ruhige Startansicht:** Bei Einträgen, die wieder da sind, steht
  jetzt ein Datum statt „seit 3 Tagen“, denn Zahlen gibt es dort nicht. Der
  Browser-Tab heißt **Heute**. Auf der ganzen Übersicht ist in der
  Seitenleiste **Übersicht** markiert, nicht mehr **Heute**. Am Handy steht
  **Übersicht** jetzt auch unten unter **Mehr**.
- **Notizen in drei Spalten:** Neue Notizen in deinem Schnelleingang tragen jetzt
  auch hier ein kleines **neu**, und am Eingang wählst du darüber **Neu** oder
  **Alle**, wie in der normalen Liste. Mit **Auswählen** verschiebst oder
  archivierst du mehrere Notizen auf einmal oder markierst sie als gesichtet.
- **Grafiken im Schnelleingang** gelten jetzt auch als **neu**, bis du sie als
  gesichtet markierst oder verschiebst. Die Einstellungen zählen sie mit, und
  KI-Assistenten sehen sie beim Durchsehen. Grafiken, die schon im Eingang
  liegen, erscheinen nach dem Update einmal als neu.
- **Navigation am Handy:** Die Schublade schließt sich jetzt auch beim Wechsel
  zwischen **Heute** und **Übersicht**.
- **Transkription auf dem Server:** Ist der Server gerade stark ausgelastet,
  scheitert ein Auftrag nicht mehr mit der falschen Meldung, whisper.cpp oder
  ffmpeg sei nicht verfügbar.
- **Verwaltung:** Administration, KI-Endpunkte, private Projekte und die Seite
  eines Nutzers sind jetzt so breit wie die persönlichen Einstellungen. Beim
  Wechsel springt nichts mehr. Nur die Nutzerliste nutzt die ganze Breite.
- **Termine aus Dateien und Links:** Ein vergangenes Datum ohne Jahr wie
  „Stand vom 2.12.“ stand bei älteren Dateien und Links noch als Termin im
  nächsten Jahr. Die App wertet sie nach dem Update neu aus. Was du schon
  eingetragen oder mit **Kein Termin** ausgeblendet hast, bleibt so.
  In archivierten Projekten und Topics geschieht das erst, wenn du sie
  wiederherstellst.
- Für den Betrieb: Nach dem Update wertet der Worker einmal alle vorhandenen
  Dateien und Links außerhalb des Archivs neu aus, eine Quelle alle
  15 Sekunden (`INSIGHT_BACKFILL_SPACING_SECONDS`), also rund 25 Minuten je
  100 und gut 4 Stunden je 1000 Quellen. Suchindex und KI-Modelle sind nicht beteiligt.
  Zu tun ist nichts.

## 2026-12-27.2 — Einheitliche Bausteine: Etiketten, Symbole, Listen, Breiten und Schalter ([#151](https://github.com/soschlegel/digital-brain/pull/151))

- **Ein Schalter für jedes Ein/Aus:** In der **Verwaltung** und in den
  persönlichen Einstellungen stellst du alles, was nur an oder aus sein kann,
  jetzt mit demselben Schalter um. Er speichert sofort und bestätigt das.
  Klappt es nicht, springt er zurück, und die App sagt, warum. Zeiten, Texte
  und Auswahllisten speicherst du weiter mit **Speichern**.
- **Erinnerungen:** **Push auf diesem Gerät**, die Einstellungen zum Inhalt der
  Mitteilung und **Hier nicht erinnern** sind jetzt ebenfalls Schalter.
- **Administration schneller finden:** Oben steht eine Liste aller Abschnitte,
  ein Klick springt hin. Die Abschnitte sind in vier Gruppen geordnet, lange
  Erklärungen sind eingeklappt. **Einstellung suchen** findet die
  Administration jetzt auch über „Transkription“ oder „Texterkennung“.
  Gespeicherte Adressen funktionieren weiter.
- **KI-Endpunkte:** Einen Endpunkt schaltest du direkt auf seiner Karte aus und
  ein, ohne ihn zu bearbeiten. Wer was einstellen darf, ist unverändert.
- **Etiketten sehen überall gleich aus:** „Archiviert“, „Privat“, „neu“,
  „aktuell“, „Checkliste“, deine Rolle, Stichworte und alle übrigen Etiketten
  haben jetzt dieselbe Form und wenige feste Farben. Die Texte sind geblieben.
- **Eine Symbolsprache:** Statt Emojis und Kürzeln wie „N“ oder „PDF“ zeigen
  Listen und Verweise in Notizen jetzt überall dasselbe Strichsymbol für
  Notiz, Datei, Bild, Link, Grafik und Repo.
- **Projekte erkennst du leichter:** Das farbige Kästchen zeigt überall dein
  gewähltes Symbol oder den Anfangsbuchstaben, auch in der Seitenleiste, im
  Kopf des Projekts und bei der Wahl eines Orts.
- **Gleiche Listen:** Notizen, Links, Repos, Freigaben, Posteingang,
  Stichworte, Versionen und „Verwendet in“ haben dieselbe Fläche und dieselben
  Trennlinien wie Aufgaben und Projekte.
- **Die Breite springt nicht mehr:** Listen nutzen immer die ganze Breite,
  Einstellungen und Hilfe haben alle dieselbe.
- **Kleinigkeiten:** Kästchen haben überall die Akzentfarbe, die Filter der
  Suche stehen am Computer auf einer Linie, und der Hinweis bei den Versionen
  einer Notiz stimmt jetzt auch am Handy.

## 2026-12-27.1 — Aufgaben mit Anmerkungen, einheitliche Listen und Köpfe, Blättern, schnelleres Laden ([#143](https://github.com/soschlegel/digital-brain/pull/143))

- **Aufgaben öffnen:** Aus jeder Aufgabenliste kommst du jetzt direkt in die
  Aufgabe statt nur in ihre Notiz: am Computer mit einem Klick auf den Text
  oder auf **Details**, am Handy über die Sprechblase unter der Aufgabe (ein
  Tipp auf den Text hakt dort weiter ab). Auch in der gelesenen Notiz führt
  eine Sprechblase rechts neben der Aufgabe dorthin.
- **Anmerkungen:** Zu jeder Aufgabe kannst du eine Anmerkung schreiben, von
  der kurzen Idee bis zur ausführlichen Doku mit Verweisen auf Notizen,
  Dateien, Links, Grafiken und Projekte. Sie steht neben der Notiz, nicht in
  ihrem Text. Die Suche findet sie (ein Treffer führt direkt zur Aufgabe),
  der Export und die Sicherung nach GitHub enthalten sie. Aufgaben mit
  Anmerkung tragen in den Listen ein Zeichen.
- **Nichts geht still verloren:** Löschst du die Zeile der Aufgabe oder
  schreibst sie ganz neu, bleibt die Anmerkung in der Notiz unter
  **Anmerkungen ohne Aufgabe**. Dort ordnest du sie neu zu oder löschst sie.
  Schneidest du eine Aufgabe aus und fügst sie in derselben Notiz wieder ein,
  gehört ihre Anmerkung von selbst wieder dazu.
- **Verwendet in** nennt auch Aufgaben, deren Anmerkung auf den Inhalt
  verweist. Für ältere Anmerkungen ergänzt die App das im Hintergrund.
- **Überall dieselbe Liste:** Aufgaben stehen jetzt auch im Projekt und im
  Topic als übersichtliche Liste statt als Karten, mit denselben Umschaltern
  wie auf der Seite **Aufgaben**: **Offen**, **Erledigt**, **Alle** und
  **Alle**, **Meine**. Gespeicherte Adressen funktionieren weiter. In allen
  Aufgabenlisten fällt nur noch der Text der Aufgabe auf; Datum und Ort
  stehen grau darunter, Kalender und **Details** immer an derselben Stelle
  rechts. Wo du nur lesen darfst, steht es jetzt überall dabei.
- **Projekt- und Topic-Übersicht:** Offene Aufgaben hakst du jetzt gleich
  dort ab, öffnest sie oder trägst sie in den Kalender ein. Überfälliges ist
  rot markiert.
- **Gelesene Notiz:** Nummerierte Aufgabenlisten zeigen wieder ihre Nummern,
  Zeilen ohne Kästchen ihren Aufzählungspunkt. Am Handy rutscht die zweite
  Zeile einer langen Aufgabe nicht mehr unter das Kästchen.
- **Abhaken ohne Netz:** Bricht beim Abhaken die Verbindung ab, geht das
  Häkchen zurück und an der Aufgabe steht „Keine Verbindung – nicht
  gespeichert“. Bisher erschien die Fehlerseite. Dasselbe gilt für
  **Rückgängig**, **+ Eintrag**, **+ Aufgabe**, die Schnelleingabe der
  Übersicht, Anmerkungen und die übrigen Formulare. Was du getippt hast,
  bleibt stehen.
- **KI-Assistenten:** Verbundene Assistenten lesen die Anmerkungen beim
  Auflisten der Aufgaben und können sie mit Schreibrecht setzen. `list_tasks`
  nennt die wahre Gesamtzahl und reicht über die bisherige Grenze von 1000
  Aufgaben hinaus.
- **Reiter eines Projekts oder Topics:** Notizen, Aufgaben, Links, Dateien,
  Grafiken und Repos haben jetzt denselben Kopf: links der Name, rechts das
  **?** zur Hilfe, **Auswählen** und der Knopf zum Anlegen (**+ Notiz**,
  **+ Aufgabe**, **+ Link**, **+ Datei**, **+ Grafik**, **+ Repo**). Filter
  erscheinen erst, wenn es etwas zu filtern gibt.
- **Nichts mehr übersehen:** Liegen Inhalte in Topics, sagt es der Reiter am
  Projekt, zum Beispiel „6 Notizen in Topics“, mit Links dorthin.
- **Übersicht:** **Heute** steht jetzt vor **Zuletzt geändert**. Die Liste ist
  auf acht Einträge gekürzt, und die Kachel zählt wie der Abschnitt: „3 fällig
  · 6 überfällig“. Stehen unter **Heute** mehr als sechs Aufgaben, führt ein
  Link zu den übrigen.
- **Überschriften:** Der Titel einer Notiz, eines Links, einer Datei, einer
  Grafik oder einer Aufgabe ist jetzt die größte Überschrift der Seite.
- **Am Handy:** Der Kopf eines Projekts ist niedriger, **Anheften** und
  **Ausblenden** stecken hinter **…**. Im Notiz-Editor beginnt der Text
  deutlich höher.
- **Seiten statt endloser Listen:** Notizen, Aufgaben, Links und Dateien
  zeigen je Reiter 100 Einträge, Grafiken 24. Unten steht „Seite 2 von 7“ mit
  **Zurück** und **Weiter** und darunter, wie viele es insgesamt sind. Die
  Seite steht in der Adresse, Neuladen und Lesezeichen behalten sie.
- **Nichts fehlt mehr unbemerkt:** Bisher endeten Links und der Reiter
  „Aufgaben“ still nach 500 Einträgen, ebenso die Ansicht „Notizen“; jetzt
  erreichst du alle. Wo weiter nur ein Teil zur Wahl steht (**Verweis
  einfügen**, Notizwahl bei **+ Aufgabe**), sagt es die App.
- **Auswählen:** Bei mehreren Seiten heißt der Knopf **Alle auf dieser
  Seite**. Verschoben oder archiviert wird nur, was du gerade siehst.
- **Suche:** Die Suche nach deinen Wörtern hängt nicht mehr an der Suche nach
  Bedeutung. Ist diese gerade nicht verfügbar, bekommst du trotzdem alle
  Treffer mit deinen Wörtern, und unter dem Suchfeld steht der Hinweis **Nur
  Wortsuche**. Bisher kam dann eine Fehlermeldung. Nach einem Neustart wartet
  die erste Suche nicht mehr, bis alles geladen ist. **KI-Assistenten** und
  **Antwort erzeugen** arbeiten in dem Fall mit den Worttreffern weiter und
  weisen darauf hin.
- **Schneller:** Beim Lesen lädt die App den Editor nicht mehr mit. Listen,
  Notizen, Versionen und die Suchseite brauchen dadurch deutlich weniger
  Daten, was vor allem am Handy hilft. Ein Häkchen, **Rückgängig**, ein neuer
  Eintrag in einer Liste, das Anlegen einer Aufgabe und das Speichern einer
  Anmerkung laden die Seite nur noch einmal. Andere offene Fenster und Geräte
  aktualisieren sich weiter von selbst.
- **Behoben:** Bei vielen überfälligen Aufgaben stand auf der Übersicht unter **Weitere
  offene Aufgaben** „Keine weiteren.“, obwohl es welche gab.
- **Behoben:** In Notizen mit mehr als 500 Kästchen ließen sich die hinteren nicht
  abhaken.
- **Behoben:** Manche Knöpfe sahen gesperrt aus, vor allem in der dunklen Darstellung,
  etwa **Archivieren** im Profil eines Projekts. Links und Listen im Editor
  sind in der dunklen Darstellung besser lesbar.
- **Behoben:** Im Reiter „Aufgaben“ sprang die gewählte Notiz nach dem Anlegen in der
  Anzeige auf „Sammel-Notiz“ zurück.
- Aufgabenlisten der Übersicht haben keine doppelten Rahmen mehr.
- Für den Betrieb: Internes Protokoll. Das automatische Speichern von Notizen und Grafiken
  schreibt nicht mehr bei jeder Änderung einen eigenen Eintrag; was eine
  Person innerhalb von 10 Minuten am selben Inhalt automatisch speichert,
  steht dort als ein Eintrag. Einträge, die älter als 365 Tage sind, löscht
  die App von selbst. Wer zuletzt in ein Repo gepusht hat und welcher Commit
  über einen API-Key kam, bleibt sichtbar. Neue Variable
  `AUDIT_RETENTION_DAYS` (Standard 365, `0` = nie löschen, mindestens 14).
  Wer ältere Einträge behalten will, setzt sie **vor** dem Update, denn der
  Worker löscht bald nach dem Start.
- Für den Betrieb: Sicherheit. Hochladen und Löschen von Dateien, Transfer, ZIP-Import und
  **Antwort erzeugen** nehmen ändernde Anfragen mit Sitzungs-Cookie nur noch
  von der eigenen Adresse an (bisher wurde eine Anfrage ohne Herkunftsangabe
  durchgelassen). Browser, API-Keys und Upload-Adressen für KI-Assistenten
  sind nicht betroffen; eigene Skripte mit kopiertem Sitzungs-Cookie brauchen
  jetzt den Kopf `Origin`.
- Für den Betrieb: Zwei ergänzende Migrationen. Beim ersten Start danach liest der Worker die
  Verweise aller Notizen einmal neu ein. Lädt das Modell für die
  Bedeutungssuche nicht, steht der Grund im Protokoll der App (Zeilen mit
  `[suche]`).
- Für den Betrieb: Vor jedem Pull Request prüft GitHub jetzt auch die datenbankgestützten
  Tests; ohne grüne Prüfung wird kein Image gebaut.

## 2026-12-23.2 — Menü „Mehr“ am Handy ganz erreichbar, „Ähnliches“ bei kurzen Notizen ([#126](https://github.com/soschlegel/digital-brain/pull/126))

- **Behoben, Menü „Mehr“ am Handy:** Bei einer kurzen Notiz lag das Ende
  des Menüs hinter der unteren Leiste; **Löschen** ließ sich nicht
  erreichen. Jetzt lässt sich das Menü bis zum letzten Knopf scrollen. Das
  gilt auch für Links, Dateien und das Menü **Später** unter **Wieder da**.
- **Behoben, „Ähnliches“ bei kurzen Notizen:** Einzeiler wurden einander als
  ähnlich angezeigt, obwohl sie nichts verbindet. Für Einzeiler gilt jetzt
  eine strengere Grenze; derselbe Gedanke in anderen Worten wird weiter
  erkannt.
- Für den Betrieb: Keine Migration, keine neuen Variablen.

## 2026-12-23.1 — Später wieder zeigen, ruhige Startansicht, Archiv für Topics und Notizen ([#124](https://github.com/soschlegel/digital-brain/pull/124))

- **Später wieder zeigen:** Unter **Mehr** an einer Notiz oder einem Link
  legst du fest, wann du den Eintrag wiedersehen willst: per Schnellwahl
  („in 3 Monaten“) oder frei („ab Februar“). An dem Tag steht er auf der
  Übersicht unter **Wieder da**, mit **Gesehen** und **Später**. Es ist
  keine Aufgabe und wird nie überfällig. Auf Wunsch kommt am Tag eine
  Mitteilung. Die Wiedervorlage ist persönlich, nur du siehst sie.
- **Ruhige Startansicht:** Unter **Einstellungen → Darstellung** wählst du
  **Ruhig**. Die Startseite zeigt dann nur das Eingabefeld, höchstens drei
  Dinge für heute und ein Fundstück aus deinen älteren Einträgen. Zahlen,
  Rot und Zähler in der Navigation entfallen. Die ganze Übersicht bleibt
  über einen Link erreichbar. Ohne Umstellen bleibt alles wie bisher.
- **Archiv für Topics, Notizen und Links:** Was du nicht mehr brauchst, aber
  behalten willst, archivierst du: ein Topic in seinen Einstellungen, eine
  Notiz oder einen Link unter **Mehr** oder mehrere über **Auswählen**.
  Archiviertes ist für alle schreibgeschützt und verschwindet aus Listen,
  Aufgaben und Erinnerungen. Du findest es über **Archiv (n)** in der Liste,
  über **Archivierte Topics** im Projekt und in der Suche weiter unten.
  **Wiederherstellen** macht es wieder bearbeitbar.
- **Mehrere auf einmal verschieben:** In den Listen für Notizen, Links,
  Dateien und Grafiken gibt es **Auswählen**. **Verschieben …** zeigt vorher,
  was geht und was sich ändert, etwa wer den Eintrag danach sieht.
  Eingebettete Bilder einer Notiz wandern mit.
- **Eingang durchsehen:** In deinem Schnelleingang tragen ungesehene
  Einträge das Etikett **neu**; über der Liste schaltest du zwischen **Neu**
  und **Alle** um. **Als gesichtet markieren** geht einzeln und über
  **Auswählen**. Was du aus dem Eingang verschiebst, gilt als einsortiert.
- **Ähnliches:** Notizen, Links, Dateien und Grafiken zeigen unter dem Text
  bis zu drei sehr ähnliche Einträge, und nach dem Sichern in der
  Schnelleingabe erscheint ein Hinweis, wenn es den Gedanken schon gibt. Das
  erkennt Doppeltes; lose verwandte Themen verbindet es nicht. Unter
  **Einstellungen → Darstellung** lässt es sich abschalten.
- **Diktieren:** Neben dem Textfeld der Schnelleingabe steht **Diktieren**.
  Was du sagst, erscheint gleich im Feld; danach korrigierst du und tippst
  auf **Sichern**. Das geht bei Notizen und Aufgaben, auch ohne festen
  Eingang und ohne eingerichtete Transkription, in Browsern mit
  Spracherkennung wie Chrome. Es ersetzt die Sprachnotiz über Aufnahme:
  Neue Audiodateien im Ordner „Sprachnotizen“ entstehen nicht mehr,
  vorhandene und die Notizen daraus bleiben. Die Verknüpfung der App heißt
  jetzt **Diktieren**. Die Sprache verarbeitet dabei der Erkennungsdienst
  deines Browsers (bei Chrome: Google), nicht dieser Server.
- **Behoben:** In den Projekt-Einstellungen wurde am Handy die Meldung neben
  **Wiederherstellen** abgeschnitten.
- **Sicherheit:** Archivieren ist im Protokoll vermerkt. Ein archiviertes
  Topic ist auch für Admins und Verwalter schreibgeschützt, bis es
  wiederhergestellt ist.
- Für den Betrieb: Vier ergänzende Migrationen (neue Tabelle für die
  Wiedervorlage, neue Spalten für Eingang, Darstellung und Archiv), sie
  laufen beim Start von selbst. Keine neuen Variablen. Noch wartende
  Aufträge der früheren Sprachnotiz verwirft der Worker einmal, ohne
  Wiederholung; die Aufnahmen bleiben als Dateien. Für KI-Assistenten:
  neue Werkzeuge `set_resurface`, `list_resurfacing`, `move_items` (liefert
  ohne `preview: false` nur die Vorschau), `list_inbox`,
  `mark_inbox_reviewed`, `similar_items` und `set_archived`; `list_notes` und
  `list_links` blenden Archiviertes aus (`include_archived`).

## 2026-12-22.1 — Checklisten, Stichworte, Schnelleingang und ein leichteres Handy ([#120](https://github.com/soschlegel/digital-brain/pull/120))

- **„+ Eintrag“ in der Notiz:** Unter jeder Aufgabenliste einer gelesenen
  Notiz steht ein Feld. Tipp hinein, schreib, Eingabetaste, und gleich den
  nächsten Eintrag. Den Editor brauchst du dafür nicht mehr.
- **Checklisten:** Eine Notiz lässt sich unter **Mehr** als **Checkliste**
  führen. Ihre Kästchen bleiben abhakbar, stehen aber nicht mehr unter
  **Aufgaben**, in **Heute** und in Erinnerungen. Die Seite **Aufgaben**
  nennt, wie viele Einträge ausgeblendet sind, und schlägt Notizen mit
  vielen Kästchen ohne Datum als Checkliste vor.
- **Stichworte:** Notizen, Links und Dateien haben anklickbare Stichworte.
  Ein Klick zeigt alles dazu, über alle Projekte und Topics, die du lesen
  darfst; die Suche lässt sich danach filtern. `#wort` im Text einer Notiz
  wird beim Speichern als Stichwort erkannt. Für vorhandene Notizen gibt es
  in den Projekt-Einstellungen **Stichworte aus dem Text übernehmen**.
- **Schnelleingang:** Unter **Einstellungen** legst du einen festen Ort für
  Neues fest. Dann sind **Neu**, Text und **Sichern** zwei Tipps, ohne Titel
  und Ortswahl, und Geteiltes landet direkt dort. Mit eingerichteter
  Transkription gibt es einen Mikrofonknopf: Aus der Aufnahme wird eine
  Notiz.
- **Sprechende Link-Titel:** Ein geteilter Link heißt nicht mehr nur
  „Reddit“ oder wie seine Adresse. Der Titel kommt aus der Seite, dem
  mitgeteilten Text oder der lesbar gemachten Adresse. Eine geteilte Adresse
  wird gleich ein Link-Eintrag. Eigene Titel bleiben unangetastet.
- **Behoben, Datum ohne Jahr:** „geklärt (16.12.)“ oder „Stand vom 2.12.“
  werden nicht mehr zu einem Termin im nächsten Jahr. Ein Datum ohne Jahr,
  das höchstens 90 Tage zurückliegt, gilt als vergangen. Falsche
  Fälligkeiten im Bestand berichtigt die App nach dem Update selbst.
- **Aufgaben schneller anlegen:** Am Handy steht **Aufgaben** jetzt unten in
  der Leiste (Übersicht, Aufgaben, Neu, Notizen, Mehr). Die Schnellnotiz hat
  den Umschalter **Notiz | Aufgabe**, und auf der Seite **Aufgaben** gibt es
  **+ Aufgabe** mit Ortswahl.
- **Abhaken:** Das Kästchen hat am Handy eine größere Fläche, in Listen
  genügt ein Tipp auf den Text. Danach erscheint kurz **Erledigt ·
  Rückgängig**. Aufgabenzeilen sind am Handy kompakter, die Filter stecken
  hinter dem Knopf **Filter**.
- **„morgen“ veraltet nicht mehr:** Listen zeigen die erkannte Zeitangabe
  nicht mehr im Text, das Datum steht daneben. Der Text der Notiz bleibt.
- **Weniger Rahmen am Handy:** In einer Notiz beginnt der Text gleich unter
  dem Titel; Rolle, Version und Suchindex stehen unter **Mehr**. Im Editor
  bleiben Ansicht, Speicherstand und **Fertig** oben stehen. Auf der Seite
  **Suche** stecken die Filter hinter einem Knopf.
- **Ortswahl ohne Tastatur:** Am Handy springt beim Wählen eines Orts und bei
  **Verweis einfügen** die Tastatur nicht mehr auf. Sie kommt erst, wenn du
  ins Suchfeld tippst.
- **Ausblenden mit Rückgängig:** Die Schublade am Handy zeigt Anheften und
  Ausblenden nicht mehr, beides steht im Kopf des Projekts. Nach dem
  Ausblenden holt **Rückgängig** das Projekt sofort zurück.
- **Suche:** Unsinn ergibt jetzt **Keine Treffer**. Schwache Treffer, in
  denen deine Wörter nicht vorkommen, stehen unter **Weniger passend**. Die
  KI-Antwort nennt jede Quelle nur noch einmal.
- **Verständlichere Texte:** Der Kurzname steht beim Anlegen unter
  **Erweitert**, der Suchindex heißt „wird für die Suche vorbereitet“ und
  erscheint nur noch, solange etwas nicht fertig ist. Leere Projekte und
  Topics bieten **Neue Notiz** und **Datei hochladen** an. Bei Dateien heißt
  es **Ordner anlegen**, am Handy gibt es **Foto aufnehmen**.
- **Versionen:** Die Listen zeigen die neuesten 200 Versionen einer Notiz
  oder Datei, mit Hinweis, wenn es mehr gibt.
- **Öffentlich teilen:** Nach **Link anlegen** klappt das Formular ein, die
  neue Adresse steht nur einmal da.
- **Fehlerseite:** Geht etwas schief, erscheint eine deutsche Seite mit
  **Neu laden** und **Zur Übersicht**.
- **Schneller:** Übersicht, Notizen, Freigaben und die Listen für
  KI-Assistenten brauchen deutlich weniger Datenbankabfragen.
- **Behoben:** Größenangaben stehen überall mit Komma („1,5 MB“), das Datum
  im Transkript ist deutsch geschrieben, lange Projektnamen werden in der
  Seitenleiste nicht mehr unnötig gekürzt.
- **Sicherheit:** Beim zweiten Faktor und beim Passwort eines Teilen-Links
  zählt jeder Versuch jetzt vor der Prüfung. Viele gleichzeitige
  Rateversuche kommen damit nicht mehr an der Sperre vorbei.
- **Sicherheit:** Die App darf jetzt das Mikrofon nutzen, nur für die eigene
  Adresse und nur nach deiner Erlaubnis im Browser.
- Für den Betrieb: Vier ergänzende Migrationen (je eine neue Spalte bzw.
  Tabelle), sie laufen beim Start von selbst. Der Worker fragt die Datenbank
  im Leerlauf nur noch alle 15 Sekunden ab (`WORKER_POLL_MS`, bisher 2
  Sekunden); neue Aufträge wecken ihn weiter sofort, geplante laufen
  pünktlich. Ist `SEARCH_MIN_SIMILARITY` im Stack gesetzt, gilt dieser Wert
  weiter statt der neuen Schwelle 0,83 der Suchseite. Der Reverse-Proxy muss
  die Kopfzeilen `Sec-Fetch-*` durchreichen und darf keine eigene
  `Permissions-Policy` setzen, sonst greifen Teilen ohne Rückfrage und
  Sprachnotiz nicht. Für KI-Assistenten: neue Werkzeuge `list_tags`,
  `list_tagged` und `update_tags`, Filter `tags` in Suche und Listen;
  `list_tasks` blendet Checklisten aus (`include_checklists`); bei
  `list_links` entfällt die Grenze von 500 Links je Ort.

## 2026-12-20.3 — Zugriffstokens für Repos löschen ([#119](https://github.com/soschlegel/digital-brain/pull/119))

- **Löschen:** Jedes Zugriffstoken eines Repos hat jetzt **Löschen**. Der
  Eintrag verschwindet sofort aus der Liste. Ein noch gültiges Token ist
  damit sofort ungültig; die Rückfrage sagt es dir vorher.
- **Alle beendeten löschen:** Ein Knopf räumt abgelaufene und widerrufene
  Tokens eines Repos auf einmal weg. Gültige Tokens bleiben dabei immer
  stehen.
- **Widerrufen** gibt es weiter: Es macht ein Token ungültig, lässt den
  Eintrag aber sichtbar. Beendete Tokens, die niemand löscht, räumt die App
  wie bisher nach 30 Tagen selbst weg.
- **Sicherheit:** Löschen darf, wer auch widerrufen darf, also die Person,
  die das Token angelegt hat, und Verwalter des Orts, und nur in der
  Web-Oberfläche. Im Protokoll steht, wer welches Token gelöscht hat, nie
  das Token selbst.
- Für den Betrieb: Keine Migration, keine neuen Variablen.

## 2026-12-20.2 — Aufgaben: Erledigtes klappt in der Notiz ein ([#118](https://github.com/soschlegel/digital-brain/pull/118))

- **Archiv in der gelesenen Notiz:** Abgehakte Aufgaben stehen nicht mehr
  zwischen den offenen. Sie wandern eingeklappt unter ihre Liste, als
  **Erledigt (n)**. Ein Tipp darauf klappt sie auf; nimmst du dort ein
  Häkchen weg, steht die Aufgabe wieder in der Liste. Der Text der Notiz
  bleibt, wie er ist: Im Editor steht jede Zeile an ihrem Platz.
- **Unterpunkte** gehen mit ihrem abgehakten Eintrag ins Archiv und sind
  jetzt eingerückt. Nummerierte Listen bleiben unverändert.
- **Sprung zur Aufgabe:** Führt ein Link aus der Aufgaben-Liste oder einer
  Erinnerung auf eine erledigte Aufgabe, klappt das Archiv von selbst auf.
  Die angesprungene Zeile ist jetzt auch wirklich hervorgehoben.
- **Behoben:** Nach dem Abhaken konnte das nächste Kästchen kurz fälschlich
  als abgehakt erscheinen.
- Für den Betrieb: Keine Migration, keine neuen Variablen.

## 2026-12-20.1 — Aufgaben: Kästchen wieder überall abhakbar ([#116](https://github.com/soschlegel/digital-brain/pull/116))

- **Kästchen in der gelesenen Notiz:** Stand in einer Aufgabenliste eine
  Leerzeile zwischen zwei Einträgen, waren alle Kästchen dieser Liste grau
  und ließen sich nur im Editor ändern. Jetzt hakst du sie auch dort direkt
  ab, ebenso eingerückte Unterpunkte.
- Für den Betrieb: Keine Migration, keine neuen Variablen.

## 2026-12-15.1 — Freigaben: öffentliche Links mit Adresse und QR-Code ([#115](https://github.com/soschlegel/digital-brain/pull/115))

- **Neuer Menüpunkt „Freigaben“.** Deine öffentlichen Links stehen jetzt im
  Hauptmenü zwischen **Transfer** und **Suche**, am Handy unter **Mehr**. Der
  Punkt erscheint, wenn ein Admin öffentliche Links eingeschaltet hat, und
  lässt sich wie die anderen ausblenden. Die bisherige Seite in den
  Einstellungen führt dorthin.
- **Adresse bleibt sichtbar.** Bisher zeigte die App die Adresse nur einmal.
  Jetzt siehst du sie, solange der Link gilt, mit **Kopieren** und, wo der
  Browser es kann, **Teilen …**.
- **QR-Code:** zu jeder Adresse, auch direkt nach dem Anlegen, und als PNG
  oder SVG zum Herunterladen. Er entsteht in deinem Browser, ohne fremden
  Dienst.
- **Ältere Links** gelten weiter, ihre Adresse kennt die App aber nicht.
  Brauchst du sie, leg einen neuen Link an und widerrufe den alten.
- **Sicherheit:** Die Adresse sieht nur, wer den Link angelegt hat, nicht
  Verwalter oder Admins. Sie ist verschlüsselt gespeichert und wird gelöscht,
  wenn der Link endet. Die Datenschutzerklärung (Fassung 11) beschreibt das.
- Für den Betrieb: Eine neue, rein ergänzende Migration läuft beim Start.
  Keine neuen Variablen. Datenbank-Sicherung und `AUTH_SECRET` getrennt
  aufbewahren, denn beides zusammen verrät die aktiven Links. Wird
  `AUTH_SECRET` geändert, gelten die Links weiter, ihre Adressen lassen sich
  aber nicht mehr anzeigen.

## 2026-12-14.2 — Zugriffstokens: ein Passwort für Git, das nur für ein Repo gilt ([#113](https://github.com/soschlegel/digital-brain/pull/113))

- **Neu: Zugriffstokens je Repo.** Ein Zugriffstoken ist ein Passwort für
  Git, das nur für ein Repo gilt und nur für Git. Das passt, wenn ein Repo
  woanders genutzt werden soll, zum Beispiel in der Cloud-Sitzung eines
  KI-Assistenten, ohne einen API-Key herzugeben.
- **Anlegen:** im Repo bei der Clone-URL über **Zugriffstoken nur für dieses
  Repo** oder in den **Einstellungen** des Repos im Abschnitt
  **Zugriffstokens**. Du wählst Name, Recht (**Lesen** oder **Schreiben**)
  und Gültigkeit (1 Tag bis 1 Jahr, voreingestellt 30 Tage). Das Token
  erscheint nur einmal, zusammen mit einem fertigen Clone-Befehl.
- **Was ein Token darf:** nie mehr als die Person, die es angelegt hat.
  Verliert sie ihre Rolle, wird sie gesperrt oder das Projekt archiviert,
  wirkt das sofort. Für KI-Assistenten (MCP), Suche, Dateien und alle
  anderen Teile der App taugt es nicht. Spiegel lassen sich nur lesen.
- **Liste und Widerrufen:** Jeder sieht seine eigenen Tokens mit Ablauf,
  letzter Nutzung und Zustand. Wer das Projekt oder Topic verwaltet, sieht
  alle Tokens des Repos, aber nie das Token selbst. **Widerrufen** wirkt
  sofort. Je Person und Repo sind höchstens 20 Tokens gleichzeitig aktiv.
- **Sicherheit:** Gespeichert wird nur ein Prüfwert des Tokens. Pushes über
  ein Token stehen mit dessen Namen im Protokoll. Ein Token an einem anderen
  Repo bekommt dieselbe Antwort wie bei einem Repo, das es nicht gibt.
- Für den Betrieb: Eine neue, rein ergänzende Migration läuft beim Start.
  Keine neuen Variablen, nichts einzustellen.

## 2026-12-14.1 — KI-Assistenten legen PDFs, Bilder und Office-Dateien ab ([#110](https://github.com/soschlegel/digital-brain/pull/110))

- **Neu: Dateien übergeben, ohne dass sie durch das Sprachmodell gehen.**
  Bisher konnte ein KI-Assistent Dateien nur als Text oder base64 ablegen,
  höchstens 10 MB. Jetzt gibt es zwei weitere Wege:
  - **Upload-Adresse:** Der Assistent fordert für eine Datei eine einmalige
    Adresse an und schickt die Datei direkt dorthin (zum Beispiel mit
    `curl -T`). Die Adresse gilt 10 Minuten und genau einmal; es gilt die
    normale Upload-Größe. Das klappt mit Assistenten, die Befehle ausführen
    können (Claude Code, Claude Desktop mit Dateizugriff).
  - **Von einer Adresse laden:** Der Assistent nennt eine öffentliche
    `https://`-Adresse, und das Brain lädt die Datei selbst (Standard bis
    50 MB). Das ist für Assistenten ohne eigene Befehle gedacht, etwa
    claude.ai.
- **Neuer Haken am API-Key: „Darf Dateien von Adressen laden“.** Er ist
  voreingestellt aus, auch bei bestehenden Keys. Der Weg über eine Adresse
  geht nur, wenn dieser Haken gesetzt ist **und** ein Admin in der
  Administration „Zielseiten gespeicherter Links abrufen“ eingeschaltet hat.
- **Sicherheit:** Von der Upload-Adresse speichert das Brain nur einen
  Prüfwert. Beim Einlösen prüft es Key und Rechte neu; ein widerrufener Key
  wirkt sofort. Beim Laden von einer Adresse gilt derselbe Schutz wie beim
  Abruf gespeicherter Links (keine internen Adressen), und im Protokoll steht
  die Adresse ohne Abfrageteil.
- Für den Betrieb: Der Reverse-Proxy muss für `/api/mcp/upload/…`
  Anfragen bis `MAX_UPLOAD_BYTES` durchlassen. `AUTH_URL` muss die öffentliche
  Adresse der App sein, denn daraus entsteht die Upload-Adresse. Neue,
  optionale Variable `MCP_URL_UPLOAD_MAX_BYTES` (Standard 50 MB). Die
  Migration läuft beim Start und ergänzt nur.
- Für die Entwicklung: Skills für den Paket-Ablauf der KI-Agenten unter
  `.claude/skills/` (keine Änderung für Anwender).

## 2026-12-13.1 — Push-Ziel: eigene Repos zu GitHub, GitLab & Co. übertragen ([#107](https://github.com/soschlegel/digital-brain/pull/107))

- **Neu: Push-Ziel für eigene Repos.** In den **Einstellungen** eines eigenen
  Repos richten Verwalter (in privaten Projekten der Eigentümer) ein
  **Push-Ziel** ein: ein Repo auf GitHub, GitLab, Codeberg, Gitea oder einem
  eigenen Git-Server, erreichbar per `https://`, dazu ein Zugriffstoken. Nach
  jedem Schreiben ins Brain (Push, Commit eines KI-Assistenten, ZIP-Import)
  überträgt die App nach kurzer Ruhezeit den Standard-Branch dorthin; andere
  Branches und Tags bleiben im Brain. Auf der Seite des Repos steht dezent,
  wann zuletzt übertragen wurde; **Jetzt übertragen** stößt es sofort an.
- **Nichts wird überschrieben.** Hat jemand am Ziel etwas geändert, zeigt das
  Repo **Ziel weicht ab** und legt den Brain-Stand am Ziel in den Branch
  `brain/main`. Bei GitHub legt die App dazu einen Pull Request an (wenn das
  Token es darf, sonst gibt es einen Link zum Anlegen), bei GitLab einen
  vorbereiteten Merge Request. **Stand vom Ziel holen** zieht das Brain nach
  oder legt den Stand des Ziels als Branch `ziel/main` ab, den du mit Git
  zusammenführst. Verwalter können nach Rückfrage den **Brain-Stand
  erzwingen** — die App bricht ab, wenn sich das Ziel seit der letzten
  Prüfung noch einmal geändert hat.
- KI-Assistenten sehen in der Repo-Liste den Stand des Push-Ziels, können es
  aber weder einrichten noch erzwingen. Das Token verlässt den Server nie.
- Für den Betrieb: Eine neue, rein ergänzende Migration
  (`20261229100000_push_spiegel`, neue Tabelle). Neue, optionale Variablen
  `GIT_PUSH_MIRROR_DELAY_SECONDS` (Ruhezeit, Standard 20 Sekunden) und
  `GIT_PUSH_MIRROR_TIMEOUT_MS` (Höchstdauer, Standard 15 Minuten) für App
  und Worker. Ziele im eigenen Netz nimmt die App wie bei Spiegeln nicht an.

## 2026-12-12.1 — Technische Pflege: Datenbankanbindung und Live-Aktualisierung ([#106](https://github.com/soschlegel/digital-brain/pull/106))

- Ohne sichtbare Änderung, technische Pflege: Die Anbindung an die
  Datenbank ist auf eine neue Hauptversion umgestellt (Prisma 7). Typische
  Abfragen und die Suche sind dabei etwas schneller geworden.
- **Live-Aktualisierung zuverlässiger.** Kommen viele Änderungen kurz
  hintereinander (z. B. beim gleichzeitigen Bearbeiten und Indexieren),
  erreichen sie andere geöffnete Fenster jetzt immer in der richtigen
  Reihenfolge. Vorher konnte etwa eine ältere Meldung eine neuere überholen.
- Für den Betrieb: Keine neue Migration, keine neuen Variablen. Beim Start
  laufen die Migrationen wie gewohnt; das Startskript ruft die
  Datenbank-Werkzeuge intern anders auf (`prisma.config.ts`). Nach dem
  Update einmal prüfen, dass App und Worker starten und die Anmeldung
  funktioniert.

## 2026-12-11.4 — KI schlägt Termine und Aufgaben vor und liest Scans ([#105](https://github.com/soschlegel/digital-brain/pull/105))

- **Neu: Termine und Aufgaben vorschlagen.** Wo ein Verwalter unter
  **KI-Auswertung** den neuen Haken **Termine und Aufgaben vorschlagen**
  setzt, liest das Modell Notizen, Dateien und Links und ergänzt, was die
  festen Regeln nicht finden: „übernächsten Dienstag“ in einem älteren Brief,
  Fristen wie „binnen 14 Tagen“ oder Aufgaben wie „Antrag bis Freitag
  einreichen“. Die Vorschläge stehen in derselben Zeile „… erkannt“ wie die
  anderen Termine, gekennzeichnet als **KI-Vorschlag** und mit der
  Textstelle als **Beleg**. Termine trägst du wie gewohnt nach Bestätigung
  ein. Aufgaben übernimmst du mit **Als Aufgabe übernehmen** als Zeile mit
  Kästchen: bei einer Notiz in dieselbe Notiz, bei Dateien und Links in die
  Notiz **Aufgaben** am selben Ort. **Verwerfen** blendet einen Vorschlag
  für alle aus. Findet das Modell denselben Tag wie die Regeln, siehst du nur
  einen Vorschlag.
- **Neu: Scans und Fotos mit KI lesen.** Versteht das Modell Bilder und ist
  am Ort **Scans und Fotos lesen** an, liest es gescannte PDFs und Fotos,
  wenn die normale Texterkennung nichts findet oder ausgeschaltet ist. Mit
  **Mit KI lesen** stößt du das auch selbst an. Die Erstauswertung sagt, ob
  der Text „per KI“ oder „regelbasiert ohne KI“ gelesen wurde.
- **Verbrauch je Endpunkt genauer.** Admins sehen unter **KI-Endpunkte**
  Anfragen und Token für heute, 7 und 30 Tage und aufgeklappt je Funktion.
  Bei fremden Diensten steht ein Hinweis zu Kosten und Daten.
- **Nichts geht ungefragt raus.** Die neuen Funktionen sind an Orten, die
  schon eine KI nutzen, zunächst aus. Jede Fassung eines Textes geht nur
  einmal an das Modell. Ist der Rechner mit dem Modell aus, wird nachgeholt.
  Das Modell kann nichts selbst eintragen oder ändern.
- Die Datenschutzerklärung nennt die neuen Funktionen (Fassung 10).
- Für den Betrieb: Neue Migration (rein ergänzend, läuft beim Start). Neue
  optionale Variable `LLM_VISION_MAX_PAGES` (Standard 10). Keine neuen
  Programme im Image.

## 2026-12-11.3 — Alle Aufgaben auf einer Seite ([#105](https://github.com/soschlegel/digital-brain/pull/105))

- **Neu: die Seite Aufgaben.** In der Seitenleiste gibt es den Punkt
  **Aufgaben** (am Handy unter **Mehr** und in der Schublade oben links).
  Dort stehen alle Aufgaben aus allen Projekten und Topics, die du sehen
  darfst. Von der Übersicht kommst du mit **Alle Aufgaben** hin, auch über
  Strg+K.
- **Filtern und gruppieren.** Grenz die Liste nach Projekt und Topic, offen
  oder erledigt, „Meine“ und Fälligkeit (überfällig, heute, nächste 7 Tage,
  ohne Datum) ein und gruppiere nach Fälligkeit oder Projekt. Überfällige
  stehen immer zuerst. Die Filter stehen in der Adresse: Du kannst eine
  Ansicht als Lesezeichen speichern, und der Zurück-Knopf holt den vorigen
  Filter zurück.
- **Direkt abhaken.** Ein Tipp auf das Kästchen hakt die Aufgabe in ihrer
  Notiz ab. Wo du nur lesen darfst oder das Projekt archiviert ist, ist das
  Kästchen gesperrt und ein Hinweis sagt, warum.
- **Ruhige Liste.** Projekte, die du ausgeblendet hast, und archivierte
  Projekte lässt die Seite zuerst weg, wie die Übersicht. Mit
  **Einbeziehen** nimmst du sie dazu. Bei sehr vielen Aufgaben zeigt die
  Seite je 100 auf einmal.

## 2026-12-11.2 — Kleine Korrekturen ([#105](https://github.com/soschlegel/digital-brain/pull/105))

- **Besser lesbar auf breiten Bildschirmen.** Text in Notizen läuft nicht
  mehr über die ganze Fensterbreite, sondern bricht nach etwa 75 Zeichen um.
  Tabellen, Code und Bilder bleiben so breit wie bisher. Auch die Dateiliste
  und die Aufgaben auf der Übersicht ziehen sich auf sehr breiten Schirmen
  nicht mehr auseinander.
- **Hinweis, wenn „Öffentlich teilen“ ausgeschaltet ist.** Admins sehen im
  Menü **Mehr** einer Notiz oder eines Links jetzt „Öffentlich teilen ist
  ausgeschaltet“ mit einem Link zur Einstellung in der Administration. Alle
  anderen sehen weiterhin nichts davon.
- **Klareres Rollen-Etikett im Archiv.** Wer ein archiviertes Projekt
  verwaltet, sieht dort **Verwalten (archiviert)** statt nur „Lesen“: Ändern
  geht nicht, Wiederherstellen und Löschen schon. Die Rechte bleiben, wie sie
  waren.
- **Aktuelle Bilder in der Hilfe.** Die Abbildungen in der Hilfe zeigen jetzt
  die heutige Oberfläche (Seitenleiste, Vollbild-Knopf, dreispaltige
  Notizen).

## 2026-12-11.1 — Erstauswertung ohne KI und Texterkennung ([#105](https://github.com/soschlegel/digital-brain/pull/105))

- **Neu: Erstauswertung von Dateien und Links, ganz ohne KI.** Auf der
  Seite eines PDFs, einer anderen Datei mit Text oder eines abgerufenen
  Links steht jetzt immer eine **Kurzfassung** aus den ersten
  aussagekräftigen Sätzen mit ein paar Stichworten, gekennzeichnet als
  **regelbasiert, ohne KI**. Ist an einem Ort eine KI eingeschaltet, geht
  deren Kurzfassung vor.
- **Eckdaten auf einen Blick.** Der neue Abschnitt **Erstauswertung** zeigt
  bei PDFs Titel, Autor, Seitenzahl, Erstelldatum und Sprache, bei Links die
  Website, das Datum der Veröffentlichung und die ungefähre Lesedauer.
- **Termine, Beträge und IBANs.** Ausdrückliche Daten im Text („am 12.01. um
  18 Uhr“) erscheinen als Terminvorschlag und lassen sich wie bei Notizen
  nach Bestätigung in den Kalender übernehmen. Geldbeträge und IBANs (nur
  mit gültiger Prüfziffer) sind farbig hervorgehoben.
- **Neu: Texterkennung für Scans und Fotos.** Gescannte PDFs ohne Text und
  Fotos liest die App selbst, auf Deutsch und Englisch, direkt auf dem
  Server. Der erkannte Text ist danach durchsuchbar und fließt in die
  Erstauswertung ein. Admins können sie in der **Administration**
  ausschalten.
- **Schneller im Hintergrund.** Große PDFs halten andere Arbeit des Servers
  (Erinnerungen, Suchindex, Link-Abruf) nicht mehr auf.
- Für den Betrieb: Das Image enthält jetzt Tesseract mit deutschen und
  englischen Sprachdaten und pdftoppm. Nach dem Update wertet der Worker
  einmal alle vorhandenen Dateien und Links aus — gedrosselt, eine Quelle
  alle 15 Sekunden (`INSIGHT_BACKFILL_SPACING_SECONDS`), ohne den Suchindex
  neu aufzubauen. Neue, optionale Variablen: `OCR_MAX_PAGES` (20),
  `OCR_TIMEOUT_SECONDS` (900), siehe `docs/betrieb/variablen.md`. Die
  Datenbank bekommt neue Tabellen (Migration läuft beim Start).

## 2026-12-10.5 — KI-Assistenten können in Repos committen ([#102](https://github.com/soschlegel/digital-brain/pull/102))

- **Neu: Repos per KI-Assistent beschreiben.** Ein API-Key mit dem neuen
  Haken **Darf in Repos schreiben (Commits)** erlaubt einem verbundenen
  Assistenten, Dateien direkt in ein eigenes Repo zu schreiben — als ein
  Commit, statt sie dir als ZIP zu geben. Er legt Dateien an, ändert oder
  löscht einzelne; alles andere im Repo bleibt unverändert. Auch ein neuer
  Branch ist möglich.
- **Sicher vor Überschreiben.** Der Assistent nennt den Stand, auf dem er
  aufsetzt. Hat inzwischen jemand anderes gepusht, wird nichts geschrieben;
  er liest dann erst neu. In Spiegel und archivierte Projekte schreibt er
  nie, und nur dort, wo der Key **Schreiben** hat und du selbst bearbeiten
  darfst.
- **Nachvollziehbar.** Im Verlauf und auf der Seite des Commits steht
  „über API-Key“ mit dem Namen des Keys; als Autor erscheinst du.
- Der Haken ist bei allen vorhandenen Keys aus. Setzen kannst du ihn unter
  **Einstellungen**, **API-Keys**, **Bearbeiten**.

## 2026-12-10.4 — Abhängigkeiten aktualisiert ([#102](https://github.com/soschlegel/digital-brain/pull/102))

- Für den Betrieb: Zwei Hinweise von `npm audit` in Entwicklungswerkzeugen
  (`cross-spawn`, `minimatch`) sind durch aktualisierte Versionen behoben.
  Für Anwender ändert sich nichts.

## 2026-12-10.3 — Neuigkeiten ohne Sternchen ([#102](https://github.com/soschlegel/digital-brain/pull/102))

- **Behoben: In „Neuigkeiten“ standen Sternchen im Text.** Hervorhebungen
  erscheinen jetzt fett, wie sie gemeint sind.

## 2026-12-10.2 — Posteingang: E-Mail-Verläufe als ein Eintrag ([#102](https://github.com/soschlegel/digital-brain/pull/102))

- **Neu: Verläufe.** Antworten und Weiterleitungen zu einer Mail stehen im
  Posteingang als **ein Eintrag** mit Betreff, Absendern, Datum der jüngsten
  Mail und der Zahl der Mails, auch wenn sie in verschiedenen Ordnern bzw.
  Labels liegen. Mit **Verläufe zusammenfassen: an/aus** bekommst du auf
  Wunsch wieder die Liste aller einzelnen Mails; die App merkt sich das.
- **Verlauf lesen.** Die jüngste Mail steht oben, die älteren darunter zum
  Aufklappen. Zitierter Text aus der vorigen Mail ist eingeklappt. Die
  Anhänge aller Mails stehen gesammelt da; dieselbe Datei, die in mehreren
  Mails steckt, nur einmal. Vermutliche Signaturbilder und Logos sind beim
  Übernehmen zuerst abgewählt.
- **Verlauf übernehmen.** Der ganze Verlauf wird **eine Notiz**: die Mails
  der Reihe nach, jede mit Datum und Absender, ohne wiederholte Zitate, die
  Anhänge je einmal als Dateien.
- **Neue Mails nachtragen.** Kommt zu einem übernommenen Verlauf eine neue
  Antwort, steht in der Liste **teilweise übernommen**. **Neue Mails zur
  Notiz hinzufügen** hängt sie an die vorhandene Notiz an (als neue
  Version); alternativ entsteht eine neue Notiz.
- **Betrieb:** Eine Datenbank-Migration läuft beim Update von selbst
  (eine neue Spalte für die persönliche Einstellung). Keine neuen Variablen.

## 2026-12-10.1 — YouTube-Untertitel als Transkript ([#102](https://github.com/soschlegel/digital-brain/pull/102))

- **Neu: Transkript für YouTube-Links.** Ist ein gespeicherter Link ein
  YouTube-Video, holt **Transkript von YouTube holen** auf der Seite des
  Links die Untertitel, die das Video schon hat — auch automatisch erzeugte.
  Das Video selbst wird nicht geladen. Vorgabe sind deutsche Untertitel des
  Kanals, sonst die in der Sprache des Videos; unter **Sprache** lässt sich
  jede andere Spur wählen.
- Der Text steht in Absätzen mit Zeitmarken. Ein Klick öffnet das Video bei
  YouTube in einem neuen Tab genau an dieser Stelle. Dazu **Kopieren** und
  **Als Notiz übernehmen**.
- Die Suche findet Videos über das Gesagte und zeigt „Transkript bei 1:23“;
  der Treffer führt zum Link und hebt den Absatz hervor. KI-Assistenten lesen
  das Transkript mit `get_link`.
- Klappt es nicht, sagt der Abschnitt warum: keine Untertitel, YouTube hat
  abgelehnt, Video nicht abrufbar. Voraussetzung ist, dass ein Admin
  **Links abrufen** eingeschaltet hat. Die Datenschutzerklärung nennt den
  Abruf bei YouTube.

## 2026-12-09.6 — Audio und Video transkribieren ([#102](https://github.com/soschlegel/digital-brain/pull/102))

- **Neu: Audio und Video abspielen.** Sprachnachrichten (auch `.opus` aus
  WhatsApp), Besprechungen und Videos spielt ein Player direkt auf der Seite
  der Datei ab, mit Spulen.
- **Neu: Transkript.** Unter dem Player schreibt **Transkribieren** mit, was
  gesprochen wird. Der Text steht in Absätzen mit Zeitmarken; ein Klick
  springt im Player an die Stelle. Dazu **Kopieren**, **Als Notiz
  übernehmen** und **Abbrechen**. Die Suche findet Aufnahmen über jedes
  gesagte Wort und springt zur Stelle; in der Dateiliste steht
  **Transkript vorhanden**. Ist am Ort eine KI-Kurzfassung eingeschaltet,
  entsteht sie aus dem Transkript.
- **Neu: Automatisch transkribieren.** Verwalter schalten unter
  **KI-Auswertung** je Projekt oder Topic ein, dass neue Aufnahmen von selbst
  transkribiert werden — beim Hochladen, Teilen, aus dem Posteingang und
  über KI-Assistenten — und wählen den Weg: über einen KI-Endpunkt, auf
  diesem Server oder Endpunkt mit dem Server als Rückfall.
- **Neu: zwei Wege.** Ein Admin kann KI-Endpunkten die Fähigkeit
  **Transkription** geben (Whisper-kompatibel, z. B. auf einem Rechner im
  eigenen Netz) und/oder unter **Administration → Transkription auf diesem
  Server** die Umwandlung direkt auf dem Server einschalten. Ist ein
  Endpunkt aus, warten Aufträge oder der Server übernimmt.
- KI-Assistenten lesen Transkripte mit `get_file` und stoßen mit
  `transcribe_file` eine Transkription an.
- Datenschutzerklärung (Fassung 8): nennt die Transkription, sobald sie
  eingerichtet ist — fremder Dienst, eigenes Netz oder dieser Server.
- Sicherheit: Hochgeladene Aufnahmen verarbeiten ffmpeg und whisper.cpp in
  eigenen Prozessen mit festen Argumenten, nur auf Dateien im Datenordner,
  ohne Netz, mit Zeitlimit und niedriger Priorität. Das Modell lädt nur ein
  Admin, von Hugging Face, mit geprüfter Prüfsumme.

Für den Betrieb (Update):

- Das Image wird rund 0,5 GB größer (ffmpeg aus Debian, whisper.cpp
  v1.9.6). Die Whisper-Modelle sind nicht im Image: Erst „Modell laden“ in
  der Administration holt sie nach `DATA_DIR/models/` (nicht sichern nötig).
- Transkription auf dem Server ist aus, bis ein Admin sie einschaltet. Sie
  läuft im Worker auf einer eigenen Bahn, höchstens eine zugleich; andere
  Hintergrundarbeit läuft weiter. Der Worker braucht dafür je nach Modell
  bis rund 0,9 GB Arbeitsspeicher mehr.
- Migration `20261223100000_transkription` (rein ergänzend: Tabelle für
  Transkripte, neue Felder an Endpunkten und Zuweisungen).
- Neue optionale Variablen `TRANSCRIPTION_THREADS`,
  `TRANSCRIPTION_CONCURRENCY`, `TRANSCRIPTION_MAX_HOURS`,
  `TRANSCRIPTION_TIMEOUT_FACTOR`, `TRANSCRIPTION_MIN_TIMEOUT_SECONDS`,
  `TRANSCRIPTION_QUEUE_MAX` (`docs/betrieb/transkription.md`); ein
  Whisper-Endpunkt im Heimnetz: `docs/betrieb/whisper-endpunkt.md`.

## 2026-12-09.5 — Inhalte öffentlich teilen ([#99](https://github.com/soschlegel/digital-brain/pull/99))

- **Neu: Notizen und Links öffentlich teilen.** Unter **Mehr → Öffentlich
  teilen …** erzeugst du eine Adresse, mit der auch Menschen ohne Konto den
  Inhalt lesen können — nur lesen, immer im aktuellen Stand, auf Wunsch mit
  **Passwort** und **Ablauf** (1, 7 oder 30 Tage, bis zu einem Datum oder
  unbegrenzt). Die Adresse siehst du nur einmal; mit **Kopieren** bzw. am
  Handy **Teilen …** gibst du sie weiter. Teilen darf, wer den Inhalt
  bearbeiten darf, in privaten Projekten nur der Eigentümer.
- Die geteilte Seite zeigt Titel und Inhalt mit eingebundenen Bildern und
  Anhängen, aber nichts sonst: keine Projekte, keine Namen, keine anderen
  Inhalte. Verweise auf andere Inhalte stehen dort nur als Text.
- **Öffentlich geteilt** steht mit Ablaufdatum unter dem Titel — jeder, der
  den Inhalt lesen darf, sieht das. Unter **Einstellungen → Geteilte Links**
  siehst du deine Links mit Zahl der Abrufe und widerrufst sie mit einem
  Klick; Verwalter sehen die Links ihres Orts auf der Seite **Mitglieder**.
- Verschieben oder Löschen beendet einen Link; die Rückfrage beim
  Verschieben sagt das vorher.
- Die Funktion ist zunächst **aus** und erscheint erst, wenn ein Admin sie
  unter **Verwaltung → Administration** einschaltet. Die
  Datenschutzerklärung nennt sie dann.
- Für den Betrieb: Eingeschaltet sind die Seiten unter `/s/…` ohne
  Anmeldung aus dem Internet erreichbar. Die Zugriffslogs des
  Reverse-Proxys enthalten die vollständige Adresse eines Links samt
  Geheimnis — Zugang zu diesen Logs beschränken oder den Pfad dort kürzen
  (docs/betrieb/reverse-proxy.md). Eine Migration legt die neue Tabelle an;
  vorhandene Daten bleiben unberührt.
- **Behoben: „Gespeichert.“ erschien beim wiederholten Speichern zu früh.**
  Wer in einem Formular zweimal hintereinander speicherte (etwa eine Rolle
  ändern und gleich wieder zurück), sah die Bestätigung schon, bevor das
  zweite Speichern fertig war.

## 2026-12-09.4 — Leiste unten bleibt auch auf der Suche ([#97](https://github.com/soschlegel/digital-brain/pull/97))

- **Behoben: Am Handy fehlte die Leiste unten auf der Seite Suche** und
  überall, wo ein Eingabefeld den Fokus hatte, ohne dass die Tastatur offen
  war. Die Leiste verschwindet jetzt nur noch, solange die Bildschirmtastatur
  wirklich zu sehen ist.

## 2026-12-09.1 — Projekte ausblenden und archivieren, neue Ortswahl ([#94](https://github.com/soschlegel/digital-brain/pull/94))

- **Geändert: Die Leiste unten am Handy hat wieder fünf Einträge.** Drei
  Bereiche, **Neu** genau in der Mitte und **Mehr**. **Transfer** steht jetzt
  unter **Mehr** und in der Schublade oben links.
- **Neu: Projekte für dich ausblenden.** Ein Projekt, das dich gerade nicht
  betrifft, nimmst du mit **Ausblenden** (im Projektkopf oder am Auge in
  der Seitenleiste) aus Seitenleiste, „Zuletzt geändert“, **Heute** und
  deinen Erinnerungen. Für alle anderen ändert sich nichts. In der Liste
  **Projekte** steht es unten unter **Ausgeblendet**, unter **Einstellungen
  → Navigation** holst du es mit **Einblenden** zurück. Suche und
  Schnellwechsler finden es weiter, gekennzeichnet.
- **Neu: Projekte archivieren.** Abgeschlossene Projekte frierst du unter
  **Einstellungen → Profil** mit **Archivieren** ein. Danach sind sie für
  alle nur noch lesbar, auch über KI-Assistenten und Git: lesen, suchen und
  exportieren geht, anlegen, ändern, verschieben und abhaken nicht.
  Erinnerungen, Spiegel, die Sicherung nach GitHub und KI-Kurzfassungen
  ruhen. Archivierte Projekte stehen in der Liste **Projekte** unter
  **Archiv** und tragen überall das Etikett **Archiviert**; in der Suche
  stehen sie hinten (Filter **Archiv einschließen**). **Wiederherstellen**
  geht jederzeit an derselben Stelle.
- **Neu: Ortswahl mit Suche und Baum.** Wo du ein Projekt oder Topic
  wählst — Verschieben, Schnellnotiz, Teilen vom Handy, Übernahme aus
  Posteingang und Transfer, Filter der Suche —, öffnet sich jetzt eine
  Auswahl mit Suchfeld (Projekte und Topics), **Zuletzt benutzt** und
  aufklappbaren Projekten, vollständig mit der Tastatur bedienbar. Am Handy
  über den ganzen Bildschirm, erst Projekte, dann ihre Topics.
- Für den Betrieb: Eine Migration ergänzt zwei Spalten am Projekt und eine
  Tabelle für ausgeblendete Projekte; bestehende Projekte bleiben aktiv.
  Keine neue Variable.

## 2026-12-08.8 — Schublade am Handy bleibt bildschirmhoch ([#93](https://github.com/soschlegel/digital-brain/pull/93))

- **Behoben: Die Schublade am Handy rutschte beim Scrollen nach oben weg.**
  Bei vielen Projekten endete ihre Fläche mitten auf dem Bildschirm. Jetzt
  scrollt nur die Liste, die Schublade bleibt über die ganze Höhe stehen.

## 2026-12-08.7 — ABAP: Paketbaum, Übersetzungen, Werkzeuge für Assistenten ([#92](https://github.com/soschlegel/digital-brain/pull/92))

- **Neu: Paketbaum.** Die Ansicht **ABAP-Objekte** zeigt die Pakete jetzt
  als aufklappbaren Baum wie im SAP-System, mit Beschreibung und der Zahl
  der Objekte direkt im Paket und mit allen Unterpaketen. Die Paketnamen
  bildet die App aus den Ordnern nach der Ordnerlogik von abapGit (FULL,
  PREFIX, MIXED). Den Namen des obersten Pakets kennt das Repo nicht; er
  steht als **(Wurzelpaket)**, abgeleitete Namen darunter beginnen mit „…“.
  Oben stehen Startordner, Ordnerlogik und Hauptsprache.
- **Filtern über alle Ebenen:** Das Feld **Filtern** findet Objekte und
  Pakete auch tief im Baum und klappt den Weg dorthin auf.
- **Objektseite:** Oben steht der Weg durch die Pakete; **im Paket …**
  führt zurück in den Baum, genau an diese Stelle. Neu sind die Abschnitte
  **Übersetzungen** (je Sprache eine Tabelle mit Original und Übersetzung)
  und **Basisinfo** bei CDS-Views (genutzte Datenquellen und Assoziationen).
- **ZIP-Import mit Zusammenfassung:** Nach dem Import steht oben im Repo,
  was im ZIP war, zum Beispiel „240 Dateien in 18 Ordnern übernommen · 18
  Pakete, 96 Objekte“. Fehlt ein Unterpaket, sieht man so sofort, dass es
  schon im ZIP fehlte.
- **KI-Assistenten** lesen ABAP-Repos jetzt gezielt: Paketbaum, Objektlisten
  nach Paket, Art oder Name und ein ganzes Objekt mit allen Teilen in einem
  Schritt. Repos bleiben für Assistenten schreibgeschützt.
- **Neu: Links zu den Anbietern.** Unter **Einstellungen → Posteingang →
  Anleitungen** führt je Anbieter ein Link direkt zur Seite für das
  App-Passwort bzw. zur Anleitung des Anbieters.

## 2026-12-08.6 — Schublade am Handy mit allen Bereichen ([#91](https://github.com/soschlegel/digital-brain/pull/91))

- **Geändert: Die Schublade am Handy zeigt nicht mehr nur Projekte.** Oben
  stehen jetzt dieselben Bereiche wie in der Seitenleiste am Desktop
  (Übersicht, Heute, Notizen, Posteingang, Projekte, Transfer, Suche, mit
  Zählern), darunter wie bisher die Projekte. Deine Auswahl unter
  **Einstellungen → Navigation** gilt auch dort.

## 2026-12-08.5 — Anleitungen zum Aufklappen ([#90](https://github.com/soschlegel/digital-brain/pull/90))

- **Geändert: Ausführliche Anleitungen sind zugeklappt.** Unter
  **Einstellungen → Posteingang** stehen die Anleitungen jetzt je Anbieter
  als aufklappbare Einträge (Gmail mit Server und Port), und in der
  **Administration** sind die langen Erläuterungen zu Betreiber-Angaben,
  KI-Connector und Google Kalender eingeklappt. Die Formulare stehen dadurch
  weiter oben.

## 2026-12-08.4 — Posteingang: Übernehmen bei langen Labelnamen ([#89](https://github.com/soschlegel/digital-brain/pull/89))

- **Behoben: „Als Notiz übernehmen“ scheiterte mit einer englischen
  Fehlermeldung** („Too big: expected string …“), wenn der Ordner bzw. das
  Label der E-Mail einen längeren Namen hatte. Die Übernahme funktioniert
  jetzt unabhängig von der Länge des Labelnamens.

## 2026-12-08.2 — Einstellungen neu, Navigation anpassbar, Schnellwechsler ([#88](https://github.com/soschlegel/digital-brain/pull/88))

- **Neu: Schnellwechsler.** Strg+K (am Mac ⌘K), die Taste `/` oder ein
  Klick auf **Suchen oder springen …** öffnen ein Feld, mit dem du per
  Tastatur zu Projekten, Topics, Seiten der App (auch Einstellungen) und zu
  Notizen, Dateien, Links, Grafiken und Repos nach ihrem Titel springst. Ohne
  Eingabe stehen dort die zuletzt besuchten Orte, die letzte Zeile startet
  die Volltextsuche. Am Handy öffnet ihn die Lupe oben rechts. Im
  Notiz-Editor fügt Strg+K weiter einen Link ein.
- **Einstellungen neu gegliedert:** Links steht eine Leiste mit den Gruppen
  **Persönlich**, **Verbindungen** und — für Admins — **Instanz** samt
  Verwaltung. Oben findet **Einstellung suchen** Bereiche auch über
  Stichworte wie „Passwort“. Am Handy kommt erst die Liste, dann die Seite.
  Alle bisherigen Adressen und Lesezeichen gelten weiter.
- **Navigation nach deinem Geschmack:** Unter **Einstellungen →
  Navigation** schaltest du Punkte der Seitenleiste ab oder dazu (neu
  wählbar: **Suche** und **Hilfe**). Das wirkt auch auf die Leiste unten am
  Handy; was dort keinen Platz hat, steht unter **Mehr**. Angeheftete
  Projekte löst du hier, und die Projekte stehen auf Wunsch „zuletzt benutzt
  zuerst“.
- **Hell oder dunkel:** Unter **Einstellungen → Darstellung** wählst du
  **Hell**, **Dunkel** oder **Wie das System** — für dich auf allen Geräten,
  ohne Flackern beim Laden.
- **Symbol je Projekt:** Neben der Farbe kann ein Projekt ein Symbol
  bekommen (Haus, Garten, Arbeit, Reise und rund 20 weitere), sichtbar in
  der Seitenleiste, im Projektkopf, in Listen, unter **Notizen** und im
  Schnellwechsler.
- **Notizen aufgeräumt:** Im Baum ist nur noch das gewählte Projekt
  aufgeklappt, „Direkt am Projekt“ steht nur, wo dort Notizen liegen, und
  „+ Topic“ nur beim gewählten Projekt. Einen Ort unter **Notizen** zu
  öffnen, nimmt jetzt auch den Punkt „Neues“ weg.
- Für den Betrieb: Eine Migration (neue Tabelle für persönliche
  Einstellungen, Spalte für das Projektsymbol, Postgres-Erweiterung
  `pg_trgm` mit Indizes für die Titelsuche). `pg_trgm` steckt im Image
  `pgvector/pgvector:pg17`; die Migration legt sie beim Update selbst an,
  wie schon `vector` — mit dem Datenbank-Benutzer des Stacks, ohne
  Handarbeit. Sicherungen enthalten sie. Keine neue Variable, keine neue
  Abhängigkeit.

## 2026-12-08.1 — Notizen in drei Spalten, Projektseite neu gegliedert ([#85](https://github.com/soschlegel/digital-brain/pull/85))

- **Neu: Notizen auf einen Blick.** Der Punkt **Notizen** in der
  Seitenleiste zeigt alle Notizen, die du lesen darfst, in drei Spalten:
  links deine Projekte und Topics mit der Zahl der Notizen, in der Mitte die
  Notizen des gewählten Orts mit den ersten zwei Zeilen, offenen Aufgaben
  und Anhängen (sortiert nach „Zuletzt geändert“ oder „Titel“), rechts die
  Notiz selbst mit Bearbeiten, Versionen und allem Gewohnten. Was du
  gerade siehst, steht in der Adresse: Neuladen, Zurück im Browser und das
  Weitergeben eines Links funktionieren. Ein Suchfeld durchsucht alle
  Notizen.
- **Am Handy:** In der Leiste unten steht jetzt **Notizen** statt
  **Projekte** (die Projekte öffnest du weiter über den Knopf oben links).
  Notizen kommen dort eine Ebene nach der anderen — Projekte, Notizen eines
  Orts, Notiz — mit einem Knopf zurück oben.
- **Projektseite neu gegliedert:** Links steht eine Leiste mit **Inhalt**
  (Übersicht, Notizen, Aufgaben, Links, Dateien, Grafiken, Repos, an
  Notizen und Aufgaben mit Zahl) und **Einstellungen** (Profil,
  Mitglieder, KI-Auswertung, Export und Sicherung). Die Übersicht zeigt
  nur noch Inhalt: Beschreibung, Topics, zuletzt Geändertes und offene
  Aufgaben dieses Orts. Bearbeiten mit Farbe, Privat und Löschen findest
  du jetzt unter **Einstellungen → Profil**, den ZIP-Export und die
  Sicherung nach GitHub unter **Export und Sicherung**. In schmaleren
  Fenstern und am Handy wird die Leiste zur wischbaren Zeile, die
  Einstellungen stecken dort hinter **Einstellungen**. Für Topics gilt
  dasselbe.
- Bisherige Adressen von Projekten, Topics und ihren Reitern gelten weiter.
- Für den Betrieb: Keine Migration, keine neue Variable, keine neue
  Abhängigkeit.

## 2026-12-07.4 — Neue Oberfläche: Seitenleiste, Projektfarben ([#84](https://github.com/soschlegel/digital-brain/pull/84))

- **Neu: Seitenleiste.** Statt der Kopfzeile steht links eine Leiste mit
  der Suche („Suchen oder springen …“, auch mit `/` oder Strg+K), den
  Hauptpunkten **Übersicht**, **Heute** (mit der Zahl fälliger Aufgaben),
  **Projekte** und **Transfer** (mit verbundenem Postfach auch
  **Posteingang**), darunter alle deine Projekte mit ihren
  Topics zum Aufklappen. Das Konto-Menü mit Einstellungen, Hilfe und
  Abmelden sitzt jetzt unten in der Leiste.
- **Neu: Punkt bei Neuem.** Ein kleiner Punkt an einem Projekt oder Topic
  zeigt, dass dort seit deinem letzten Besuch jemand anderes etwas geändert
  hat. Öffnest du den Ort, verschwindet er.
- **Neu: Farbe je Projekt.** Jedes Projekt hat jetzt eine Farbe, die du
  unter **Projekt bearbeiten** aus zehn Farben wählen kannst. Sie erscheint
  in der Seitenleiste, im Kopf des Projekts, in der Projektliste, bei
  „Zuletzt geändert“ und in den Suchtreffern. Bestehende und neue Projekte
  bekommen von selbst gut unterscheidbare Farben.
- **Neu: Anheften und schmale Leiste.** Wichtige Projekte heftest du oben an
  (Nadel am Projekt oder **Anheften** im Projektkopf). Die Leiste lässt sich
  zu einer schmalen Symbolleiste einklappen; die App merkt sich das.
- **Übersicht neu geordnet:** Kacheln für heute Fälliges, den Posteingang
  (falls verbunden) und den Transfer,
  darunter „Zuletzt geändert“ mit Projektfarbe und Uhrzeit rechts, daneben
  die Schnellnotiz. Die Projektkacheln sind in die Seitenleiste umgezogen.
- **Am Handy:** Oben öffnet ein Knopf deine Projekte als Schublade, die Lupe
  führt zur Suche. In der Leiste unten bringt dich **Neu** direkt in die
  Schnellnotiz, die auf der Übersicht zuerst nur eine Zeile ist.
- **Frischeres Design** im dunklen und hellen Modus mit ruhigeren Flächen,
  klaren Listen und gut lesbaren Kontrasten. Die Übersicht eines Projekts
  fasst Export, Sicherung nach GitHub und „Privat“ unter **Export und
  Sicherung** zusammen, Löschen steht im **Gefahrenbereich**.
- Für den Betrieb: Eine Migration ergänzt eine Spalte für die Projektfarbe
  (bestehende Projekte bekommen dabei reihum eine Farbe) und zwei kleine
  Tabellen (angeheftete Projekte, letzte Besuche je Person und Ort); sonst
  bleiben bestehende Daten unverändert. Keine neue Variable, keine
  neue Abhängigkeit. Installierte Apps übernehmen die neuen Farben der
  Leisten, sobald der Browser das App-Manifest neu einliest.

## 2026-12-07.3 — Posteingang: mehrere Postfächer ([#83](https://github.com/soschlegel/digital-brain/pull/83))

- **Neu: bis zu fünf Postfächer.** Unter **Einstellungen → Posteingang**
  verbindest du mit **+ Postfach** weitere Postfächer, etwa „Privat“ und
  „Arbeit“ — jedes mit eigener Bezeichnung, eigenen Zugangsdaten und eigenen
  Ordnern bzw. Gmail-Labels. Die Liste zeigt je Postfach, wie die letzte
  Prüfung ausging, dazu **Bearbeiten**, **Prüfen** und **Entfernen**.
- **Eine Liste für alle.** Der Posteingang zeigt die Mails aller Postfächer
  zusammen, die neuesten zuerst, jede mit ihrem Postfach. Mit dem Filter
  siehst du nur ein Postfach oder einen Ordner.
- **Ein Postfach hängt, die anderen nicht.** Ist ein Postfach gerade nicht
  erreichbar oder die Anmeldung klappt nicht, steht darüber eine Zeile wie
  „Arbeit: Anmeldung abgelehnt“ — die Mails der anderen siehst du trotzdem.
  Die Postfächer werden gleichzeitig abgefragt, das Warten dauert also nicht
  länger als beim langsamsten.
- Entfernen eines Postfachs lässt die anderen und deine übernommenen Notizen
  unberührt. Übernommene Mails werden weiterhin je Postfach erkannt.
- Für den Betrieb: Das Update ergänzt zwei Spalten in der Datenbank; ein schon
  verbundenes Postfach bekommt den Benutzernamen als Bezeichnung. Keine neue
  Variable. Die Datenschutzerklärung nennt jetzt mehrere Postfächer (neue
  Fassung).

## 2026-12-07.1 — Posteingang: E-Mails übernehmen ([#82](https://github.com/soschlegel/digital-brain/pull/82))

- **Neu: Posteingang.** Verbinde unter **Einstellungen → Posteingang** dein
  E-Mail-Postfach (IMAP mit Passwort bzw. App-Passwort) und wähle bis zu
  zehn Ordner — bei Gmail sind das deine Labels, auch verschachtelte, auf
  Wunsch samt Unterordnern. Unter **Posteingang** im Konto-Menü (am Handy
  unter **Mehr**) siehst du deren Mails, die neuesten zuerst, mit dem
  Ordner bzw. Label jeder Mail und einem Filter. Liegt eine Mail in mehreren
  Labels, steht sie nur einmal da.
- **Mails als Notiz übernehmen.** Eine Mail wird auf Knopfdruck zur Notiz in
  einem Projekt oder Topic deiner Wahl, mit Von, An, Datum und Betreff oben.
  Gewählte Anhänge kommen als Dateien daneben und sind in der Notiz
  verlinkt. Danach wird die Notiz durchsuchbar, Termine werden erkannt, wie
  bei jeder Notiz. Hast du eine Mail schon übernommen, sagt die App das und
  zeigt dir die Notiz.
- **Nur lesend und vorsichtig.** Die App verschickt, löscht, verschiebt und
  markiert in deinem Postfach nichts. HTML-Mails zeigt sie nur als Text,
  Bilder und Zählpixel lädt sie nie. Dein Passwort liegt verschlüsselt und
  wird nie wieder angezeigt; Mails selbst speichert die App erst, wenn du sie
  übernimmst. Admins und KI-Assistenten sehen dein Postfach nicht.
- Die Hilfe hat ein neues Thema **Posteingang** mit Tipps zu App-Passwörtern
  und Gmail-Labels. Manche Anbieter lassen IMAP mit Passwort gar nicht mehr
  zu; solche Postfächer lassen sich nicht verbinden.
- Für den Betrieb: Der Posteingang ist zuerst ausgeschaltet; ein Admin
  schaltet ihn unter Verwaltung → Administration ein. Die Datenschutzerklärung
  nennt ihn dann (neue Fassung). Das Update ergänzt zwei Tabellen in der
  Datenbank; vorhandene Daten bleiben unberührt. Keine neue Variable. Der
  App-Container braucht ausgehend die Ports 993 bzw. 143 zu den Mailservern.

## 2026-12-04.5 — Inhalte in ein anderes Projekt verschieben ([#81](https://github.com/soschlegel/digital-brain/pull/81))

- **Neu: Verschieben in ein anderes Projekt.** Notizen, Links, Dateien,
  Grafiken und Repos lassen sich jetzt nicht nur in ein anderes Topic,
  sondern auch in ein anderes Projekt verschieben — direkt ans Projekt oder
  in eines seiner Topics. Die Auswahl zeigt alle Orte, an denen du
  bearbeiten darfst, nach Projekten gruppiert. Du brauchst das Recht
  **Bearbeiten** am alten und am neuen Ort.
- **Rückfrage vor dem Projektwechsel.** Die App sagt dir vorher, wer den
  Inhalt danach sieht: die Mitglieder des neuen Projekts, nicht mehr die des
  alten. Verweist eine Notiz auf Inhalte im alten Projekt (auch eingebettete
  Bilder), nennt sie, wie viele es sind — die bleiben dort. Bei Repos nennt
  sie die neue Clone-Adresse.
- **Alles zieht mit.** Versionen, Aufgaben, die automatische Kurzfassung und
  die Suche wandern mit; Verweise auf den Inhalt führen an den neuen Ort.
  Nach dem Verschieben landest du gleich beim Inhalt am neuen Ort, auch bei
  Grafiken.
- **Gleiche Namen werden nicht überschrieben.** Liegt am Ziel schon eine
  Datei mit demselben Namen im Ordner oder ein Repo mit demselben Kurznamen,
  lehnt die App ab — benenne vorher um.
- **Neu für KI-Assistenten: Verschieben.** Mit einem Key, der an beiden
  Orten schreiben darf, kann ein Assistent Inhalte verschieben — gedacht nur
  auf deine ausdrückliche Bitte.
- **Neu für KI-Assistenten: „Mit welchem Key arbeitest du?“** Jeder
  verbundene Assistent kann jetzt sagen, welchen API-Key er benutzt: Name
  (so, wie er gerade heißt) und Anfang des Keys, Laufzeit, letzte Nutzung,
  Zugriffe und für wen er handelt. Den Key selbst bekommt er nie zu sehen.

## 2026-12-04.4 — Diagramm groß ansehen ([#80](https://github.com/soschlegel/digital-brain/pull/80))

- **Neu: Ansicht im Mermaid-Editor umschalten.** Über dem Editor wählst du
  **Quelltext**, **Geteilt** oder **Vorschau**. Bei **Vorschau** siehst du
  nur das Diagramm; zusammen mit **Vollbild** füllt es das ganze Fenster.

## 2026-12-04.3 — Kein ausgegrauter „Ändern“-Knopf ([#79](https://github.com/soschlegel/digital-brain/pull/79))

- **Geändert: „Ändern“ erscheint erst bei Bedarf.** In der Benutzerverwaltung
  und bei den Mitgliedern steht neben der Rollen-Auswahl kein ausgegrauter
  Knopf mehr. **Ändern** erscheint, sobald du eine andere Rolle gewählt hast,
  und verschwindet nach dem Speichern wieder.

## 2026-12-04.2 — Aufgeräumte Datei- und Repo-Seiten ([#78](https://github.com/soschlegel/digital-brain/pull/78))

- **Geändert: Die Seite einer Datei beginnt mit der Vorschau.** Oben
  stehen nur noch die Knöpfe **Herunterladen**, **Neue Version** und
  **Mehr** — wie bei Notizen und Links. **Neue Version** klappt das Feld
  zum Hochladen einer neuen Fassung auf. Suchindex, **Neu indexieren**,
  **Umbenennen**, **Verschieben** und **Datei löschen** findest du im Menü
  **Mehr**. Wartet der Suchindex oder ist er fehlgeschlagen, steht das
  klein neben den Knöpfen.
- **Geändert: Der Suchindex eines Repos steht in den Einstellungen.** Die
  Ansicht **Dateien** zeigt nur noch einen kleinen Hinweis, solange der
  Index wartet oder fehlgeschlagen ist.
- **Geändert: Deine Rolle auf den Projektkarten** der Übersicht und der
  Liste **Projekte** steht jetzt als kleines Etikett, etwa **Rolle:
  Verwalten** — passend zum Etikett im Kopf des Projekts.

## 2026-12-04.1 — Nutzer löschen, Bilder groß ansehen, App-Fenster ([#77](https://github.com/soschlegel/digital-brain/pull/77))

- **Behoben: „Ändern“ in der Benutzerverwaltung zeigt jetzt, dass es
  gespeichert hat.** Die Rolle wurde schon bisher gespeichert, aber ohne
  jede Rückmeldung. Jetzt steht **Rolle gespeichert.** neben dem Knopf, und
  der Knopf ist erst aktiv, wenn du eine andere Rolle gewählt hast. Dasselbe
  gilt für **Ändern** bei den Mitgliedern eines Projekts oder Topics und für
  andere Formulare, die nach dem Speichern stehen bleiben („Gespeichert.“).
- **Neu: Nutzer löschen.** Admins können Personen löschen, die noch nichts
  hinterlassen haben — vor allem Einladungen, die nie angenommen wurden.
  Wer schon Inhalte oder Spuren hat, lässt sich weiter nur sperren; die
  Seite der Person sagt, warum.
- **Geändert: Gesperrte Nutzer** stehen in der Benutzerverwaltung in einer
  eigenen, eingeklappten Zeile **Gesperrte Nutzer** unter der Liste.
- **Neu: Bilder groß ansehen.** Ein Klick auf ein Bild in einer Notiz (auch
  in der Vorschau des Editors), bei den Dateien oder im Transfer zeigt es
  bildschirmfüllend. **Esc**, **×** oder ein Klick daneben schließen,
  **Original öffnen** zeigt es in einem neuen Tab.
- **Geändert: Die installierte App öffnet Links im vorhandenen Fenster.**
  Ein Link zu deinem Digital Brain aus einer Mail, einem Chat oder einer
  Erinnerung holt das offene App-Fenster nach vorn, statt ein neues zu
  öffnen (Chrome und Edge). Auch Links in Notizen, die als volle Adresse auf
  dein Digital Brain zeigen, bleiben im selben Fenster. Was du am Gerät
  einstellen kannst, steht in der Hilfe unter „Am Handy“.
- **Neu: Einstellungen → App.** Dort startest du die Installation als App
  jederzeit von Hand oder findest die Anleitung für dein Gerät. Solange die
  App nicht installiert ist, führt **App installieren** im Konto-Menü bzw.
  unter **Mehr** dorthin.
- Für den Betrieb: Keine Migration, keine neue Variable. Damit bereits
  installierte Apps die neue Fensterregel übernehmen, liest der Browser das
  App-Manifest neu ein (geschieht von selbst nach einiger Zeit; sonst App
  einmal neu installieren).

## 2026-12-03.5 — Repos am Handy besser lesbar ([#76](https://github.com/soschlegel/digital-brain/pull/76))

- **Behoben: Repo-Ansicht am Handy.** Die Reiter eines Repos (Dateien,
  ABAP-Objekte, Verlauf, Einstellungen) brechen nicht mehr um, sondern
  lassen sich seitlich wischen. In der Liste der ABAP-Objekte steht die
  Beschreibung auf schmalen Bildschirmen unter dem Namen; lange Namen
  laufen nicht mehr aus der Karte.

## 2026-12-03.4 — Sicherung nach GitHub tritt zurück ([#75](https://github.com/soschlegel/digital-brain/pull/75))

- **Geändert: Sicherung nach GitHub als eingeklappte Zeile.** Auf der
  Übersicht eines Projekts oder Topics steht die Sicherung jetzt unten als
  eine Zeile mit dem letzten Stand. Ein Klick klappt sie auf; schlägt eine
  Sicherung fehl, öffnet sie sich von selbst.

## 2026-12-03.3 — Aufgeräumte Oberfläche ([#74](https://github.com/soschlegel/digital-brain/pull/74))

- **Kopfzeile in einer Zeile.** Oben stehen nur noch **Übersicht**,
  **Projekte**, **Suche**, **Transfer** und das Suchfeld. **Einstellungen**,
  **Hilfe**, für Admins **Verwaltung** und **Benutzerverwaltung** sowie
  **Abmelden** findest du im neuen Konto-Menü ganz rechts (runder Knopf mit
  deinem Anfangsbuchstaben). Am Handy bleibt alles unter **Mehr**.
- **Notizen: der Text zuerst.** Suchindex, **Neu indexieren**,
  **Verschieben** und **Löschen** stecken jetzt im Knopf **Mehr** neben
  **Bearbeiten** und **Versionen**. Wartet der Index oder klappt er nicht,
  zeigt ein kleiner Hinweis das trotzdem an. Erkannte Termine stehen in
  einer aufklappbaren Zeile wie „2 Termine erkannt“. Bei Links ist es
  genauso.
- **Am Handy** hat die Kopfzeile kein Suchfeld mehr (unten gibt es
  **Suche**, auf der Übersicht ein eigenes Feld), und eine Notiz beginnt
  schon auf dem ersten Bildschirm.
- **Suchtreffer besser lesbar.** Ausschnitte zeigen keine Markdown-Zeichen
  mehr, Diagramme und Code stehen als „[Diagramm]“ bzw. „[Code]“, deine
  Suchwörter sind hervorgehoben. Mehrere Stellen derselben Quelle stehen
  auf einer Karte, jede mit eigenem Sprung an ihre Stelle — bei Notizen
  direkt zum Abschnitt. Die Angaben zur Relevanz stehen unter **Details**.
- **Anlegen auf Knopfdruck.** „Neues Projekt“, „Neues Topic“, „Neue
  Aufgabe“, neue Links und Grafiken öffnest du mit **+ Projekt**,
  **+ Topic**, **+ Aufgabe**, **+ Link** und **+ Grafik**. Ist die Liste
  noch leer, ist das Formular gleich offen.
- **Deine Rolle als Etikett.** Neben dem Namen eines Projekts oder Topics
  steht „Deine Rolle: …“. Auf den Topic-Karten nur, wenn sie dort anders
  ist als im Projekt.
- **Übersicht entlastet.** „Zuletzt geändert“ zeigt die Art als Symbol und
  die Zeit kurz („vor 2 Std.“, „gestern“; die genaue Zeit beim Darüberzeigen),
  Namen statt E-Mail-Adressen und bei deinen eigenen Änderungen gar keinen
  Namen. Das große Suchfeld steht nur noch am Handy auf der Übersicht.

## 2026-12-03.2 — ABAP lesbar im Repo, ZIP importieren ([#73](https://github.com/soschlegel/digital-brain/pull/73))

- **Neu: ZIP importieren.** Im Reiter **Repos** gibt es **ZIP importieren**:
  Ein ZIP — etwa ein Export aus abapGit oder ein von GitHub geladenes ZIP —
  wird zu einem neuen Repo oder zu einem neuen Stand in einem vorhandenen
  eigenen Repo. Der neue Stand entspricht genau dem ZIP; was fehlt, fällt
  weg und bleibt im Verlauf. Ein erneuter Export zeigt so sauber, was sich
  geändert hat. Ein gemeinsamer Wurzelordner im ZIP wird weggelassen.
- **Neu: ABAP-Objekte.** Repos mit ABAP-Code im abapGit-Format haben die
  Ansicht **ABAP-Objekte**: Objekte nach Paket und Art (Klasse, Interface,
  Programm, Funktionsgruppe, Tabelle, Datenelement, CDS-View …) mit Namen
  und Kurzbeschreibung, mit Filter. Ein Objekt zeigt alle seine Teile auf
  einer Seite (bei Klassen z. B. Hauptteil, lokale Teile, Testklassen),
  dazu Eckdaten wie die Felder einer Tabelle; die XML-Dateien stehen
  eingeklappt am Ende.
- ABAP-Code (`.abap`) wird jetzt überall farbig hervorgehoben und in der
  Suche als Code mit Zeilenangabe gefunden.
- **Sicherheit:** Das ZIP wird nie auf die Platte entpackt. Abgelehnt
  werden Pfade, die aus dem ZIP herausführen, Symlinks, ein `.git`-Ordner,
  verschlüsselte Dateien und zu große Inhalte (höchstens 50 MB, 5 000
  Dateien, entpackt 200 MB) — auch, wenn das ZIP falsche Größen angibt.
  Importieren darf, wer im Projekt bzw. Topic bearbeiten darf.

## 2026-12-03.1 — Topics per KI-Assistent anlegen ([#72](https://github.com/soschlegel/digital-brain/pull/72))

- **Neu: Topics aus dem KI-Assistenten anlegen.** Ein API-Key hat den
  Schalter **Darf Topics anlegen** (beim Anlegen und Bearbeiten unter
  *Einstellungen → API-Keys*, voreingestellt aus). Ist er an, kann der
  Assistent z. B. „im Projekt RRPS je Thema ein Topic anlegen“ und dort
  gleich Notizen und Dateien ablegen. Das geht nur, wenn der Key beim ganzen
  Projekt **Schreiben** darf und du das Projekt selbst verwaltest. Umbenennen
  oder löschen kann der Assistent Topics nicht; private Projekte bleiben
  verschlossen. Jedes Anlegen steht im Protokoll.
- **Behoben:** Manche Assistenten (z. B. Claude Code) bekamen beim Lesen
  einer Notiz nur die Eckdaten, nicht den Text. Notizen, Dateien, Links,
  Grafiken, Repo-Dateien, Commits und Suchtreffer liefern ihren Inhalt jetzt
  auch in den strukturierten Daten — weiterhin als Daten gekennzeichnet, nicht
  als Anweisung.
- Die Hilfe zu Repos nennt jetzt, dass Spiegel externer Repos von selbst
  abgeholt werden (voreingestellt stündlich).
- Für den Betrieb: Das Update ergänzt eine Spalte an den API-Keys
  (Standard „aus“); bestehende Keys dürfen dadurch nichts Neues.

## 2026-12-02.2 — Sicherung nach GitHub, Karten nebeneinander ([#71](https://github.com/soschlegel/digital-brain/pull/71))

- **Neu: Sicherung nach GitHub.** Ein Projekt oder Topic lässt sich als
  Kopie in ein **privates GitHub-Repo** schreiben — Notizen als Markdown,
  Dateien im Original, Links, Grafiken als Quelltext, Aufgaben. Einrichten
  auf der Übersicht des Projekts bzw. Topics im Abschnitt **Sicherung nach
  GitHub** (Repo, Branch, Zugriffstoken); das braucht das Verwaltungsrecht,
  bei privaten Projekten das Eigentum.
- Gesichert wird mit **Jetzt sichern** oder auf Zuruf an den KI-Assistenten
  („übertrage das nach GitHub“). Der Assistent kann nur die Sicherung
  anstoßen und den Stand lesen, nie Ziel oder Token.
- Die Sicherung geht nur in eine Richtung: Das Brain bleibt die Wahrheit, es
  gibt keine Wiederherstellung aus GitHub. Gelöschtes verschwindet aus dem
  aktuellen Stand und bleibt im Verlauf des Repos. Dateien über 100 MB
  werden ausgelassen und im Repo aufgelistet.
- **Sicherheit:** Vor jedem Lauf prüft die App, dass das Ziel **privat**
  ist; in öffentliche Repos wird nie geschrieben. Wurde der Branch auf
  GitHub geändert, bricht die Sicherung ab und überschreibt nichts. Das
  Token liegt verschlüsselt vor und wird nie wieder angezeigt.
- Die Karten auf **Administration** sowie auf der Übersicht von Projekt und
  Topic stehen auf breiten Bildschirmen **nebeneinander** statt
  untereinander. **Aufgaben** sind einzelne Karten in mehreren Spalten.
- Behoben: Die **Bildvorschau** einer Datei wurde auf breiten Bildschirmen
  in die Breite gezogen. Bilder behalten jetzt ihr Seitenverhältnis.
- **Betrieb:** Der Worker braucht für die Sicherung ausgehenden Zugriff auf
  `api.github.com` und `github.com` (HTTPS). Das Update ergänzt eine Tabelle
  in der Datenbank.

## 2026-12-02.1 — Private Projekte ([#70](https://github.com/soschlegel/digital-brain/pull/70))

- Ein Projekt lässt sich als **privat** kennzeichnen: beim Anlegen mit dem
  Haken **Privates Projekt** oder später in den Einstellungen des Projekts.
  Das kann nur, wem das Projekt gehört.
- In einem privaten Projekt sehen auch **Admins keine Inhalte**: keine
  Notizen, Dateien, Links, Grafiken, Repos, Topics und Mitglieder — weder in
  der Oberfläche noch in Suche, Export, Git oder über einen KI-Assistenten.
  Wer dort ausdrücklich als Mitglied eingetragen ist, behält seine Rolle.
- Private Projekte tragen die Marke **Privat** in der Projektliste und im
  Kopf des Projekts.
- **Für Admins:** Unter **Verwaltung → Private Projekte** stehen Name,
  Eigentümer und Anlagedatum. Löschen geht dort erst, nachdem du den
  Projektnamen eingetippt hast. In der Benutzerverwaltung erscheinen solche
  Projekte nur noch als Zahl; Rechte lassen sich dort nicht vergeben.
- **Sicherheit:** Der Schutz gilt in der Anwendung, es ist keine
  Verschlüsselung. Wer den Server betreibt (Datenbank, Dateien, Sicherungen)
  oder einen zugewiesenen KI-Endpunkt, kann technisch weiter an die Daten.
  Ändert ein Admin Adresse oder Schnittstelle eines KI-Endpunkts, verlieren
  private Projekte dessen Zuweisung und wählen bewusst neu.
- **Betrieb:** Das Update ergänzt eine Spalte in der Datenbank; vorhandene
  Projekte bleiben unverändert und nicht privat.

## 2026-12-01.1 — Volle Fensterbreite und besseres Vollbild ([#65](https://github.com/soschlegel/digital-brain/pull/65))

- Die Oberfläche nutzt jetzt die **ganze Fensterbreite**. Die feste
  Obergrenze für die Seitenbreite entfällt, der Rand wächst mit dem Fenster.
  Kacheln sowie die Listen von Projekten und Topics füllen die Zeile. Am
  Handy bleibt alles wie bisher.
- **PDF-Betrachter:** **↔** (An Breite anpassen) vergrößert die Seite auf
  breiten Bildschirmen höchstens auf 200 %, damit sie nicht riesig wird.
  **+** und **−** ändern den Zoom jetzt immer sichtbar, auch an der Grenze.
- **Vollbild** im **Mermaid-Editor** neu: Quelltext und Vorschau reichen bis
  zum unteren Rand (am Handy untereinander). **Speichern**, **Export SVG**
  und **Export PNG** bleiben oben erreichbar.
- **Vollbild** in **Excalidraw** und im **Notizeditor** verbessert:
  - **Esc** beendet das Vollbild. In Excalidraw schließt Esc zuerst, was
    gerade offen ist (Text, Menü, Werkzeug); im Textfeld der Notiz drückst
    du Esc zweimal kurz hintereinander.
  - Im Notiz-Vollbild bleiben Titel, Werkzeugleiste, **Speichern** und
    **Schließen** (beim Anlegen **Anlegen** und **Abbrechen**) sichtbar.
  - Das Textfeld füllt die ganze Höhe des Fensters.
  - Beim Umschalten geht nichts verloren, auch nichts Ungespeichertes.

## 2026-11-29.13 — Export als ZIP ([#64](https://github.com/soschlegel/digital-brain/pull/64))

- Neu auf der **Übersicht** jedes Projekts und Topics: **Exportieren**. Nach
  einer kurzen Übersicht (wie viele Notizen, Dateien, Links, Grafiken, wie
  groß) lädt **Als ZIP herunterladen** alles herunter, was du dort lesen
  darfst — beim Projekt samt allen Topics, die du lesen darfst.
- Im ZIP: Notizen als Markdown-Dateien mit Titel, Datum und Autor im Kopf,
  Dateien im Original in ihren Ordnern, Links als `links.md` und
  `links.json`, Grafiken als Mermaid- bzw. Excalidraw-Datei (mit
  Vorschaubild), Aufgaben als `aufgaben.md`, Repos mit ihrer Clone-Adresse.
  Bilder und Verweise in Notizen zeigen im ZIP auf die passende Datei. Eine
  `README.md` erklärt den Aufbau und was fehlt.
- Nicht enthalten: ältere Versionen, die Git-Repositories selbst, der
  abgerufene Text von Webseiten, Mitglieder und Rechte. Der Export ist
  **keine Sicherung** der Instanz.
- Für den Betrieb: Exports entstehen beim Herunterladen und können bei
  großen Projekten lange laufen — Zeitlimits des Reverse-Proxys beachten
  (`docs/betrieb/reverse-proxy.md`). Neue Abhängigkeit `yazl` (ZIP).
  Keine Migration, keine neue Variable.

## 2026-11-29.12 — KI-Auswertung mit eigenen LLM-Endpunkten ([#63](https://github.com/soschlegel/digital-brain/pull/63))

- Neu in der **Verwaltung**: Reiter **KI-Endpunkte**. Admins richten
  Sprachmodelle ein — ein lokales Modell auf einem Rechner im eigenen Netz
  (Ollama, LM Studio und andere OpenAI-kompatible Dienste) oder Claude über
  die Anthropic-API. Mit **Verbindung testen**, Status und Verbrauch (Anfragen
  und ungefähre Token, heute und 30 Tage).
- Neu auf der Übersicht von Projekten und Topics (für Verwalter): Abschnitt
  **KI-Auswertung**. Dort wählst du ein Modell (Topics können erben oder
  „keine KI“ wählen) und schaltest **Fragen beantworten** und
  **Zusammenfassen** ein. Fremde Dienste sind deutlich gekennzeichnet.
  Standard ist überall „keine KI“; Inhalte gehen nur an das Modell ihres
  Ortes.
- **Suche:** Mit **Antwort erzeugen** schreibt das Modell aus den besten
  Treffern eine Antwort mit Quellen [1], [2] — nur auf Wunsch, Stück für
  Stück, abbrechbar, nicht gespeichert. Treffer aus Orten ohne KI oder mit
  anderem Modell werden nicht verwendet und genannt.
- **Kurzfassung und Stichworte:** Notizen, Dateien und Links bekommen im
  Hintergrund eine kurze Zusammenfassung mit Stichworten, als „automatisch
  erzeugt“ gekennzeichnet, löschbar und neu erzeugbar. Die Suche findet
  Inhalte auch über diese Stichworte. KI-Assistenten sehen sie bei
  `get_note`, `get_file` und `get_link`.
- Ist der Rechner mit dem Modell aus, funktioniert alles andere wie bisher;
  Kurzfassungen werden nachgeholt, sobald er wieder erreichbar ist.
- Datenschutzerklärung (Fassung 4): nennt die KI-Auswertung, solange
  Endpunkte eingerichtet sind — getrennt nach „im eigenen Netz“ und
  „fremder Dienst“.
- Sicherheit: Nur Admins legen Endpunkte an; Schlüssel werden verschlüsselt
  gespeichert und nie angezeigt. Das Modell bekommt keine Werkzeuge, seine
  Ausgabe wird nur als Text gezeigt und lädt nichts von außen nach.

Für den Betrieb (Update):

- Migration `20261206100000_llm` (rein ergänzend: neue Tabellen für
  Endpunkte, Zuweisungen, Verbrauch und Kurzfassungen). Ohne eingerichtete
  Endpunkte ändert sich nichts.
- Neue optionale Variable `LLM_SUMMARY_DELAY_SECONDS` (Worker, Standard 120).
- Anleitung für ein lokales Modell unter Windows:
  `docs/betrieb/lokales-llm.md`; Claude: `docs/betrieb/zugangsdaten.md`,
  Abschnitt 11. Hinter nginx die Antwort nicht puffern
  (`docs/betrieb/reverse-proxy.md`).

## 2026-11-29.11 — Erinnerungen für Aufgaben ([#62](https://github.com/soschlegel/digital-brain/pull/62))

- Neu unter **Einstellungen → Erinnerungen**: **Push auf diesem Gerät
  einschalten**. Die App erinnert dich dann mit einer Mitteilung an fällige
  Aufgaben — am Android-Handy am besten in der über Chrome installierten App,
  am PC in Chrome, Edge oder Firefox, auf iPhone und iPad in der App vom
  Home-Bildschirm (ab iOS 16.4). Der Browser fragt erst nach deinem Klick.
- Erinnert wird an Aufgaben mit `@`dir: mit Uhrzeit vorher (Standard
  30 Minuten), mit Datum morgens zur Erinnerungszeit (Standard 8 Uhr),
  Überfälliges einmal am nächsten Morgen. Morgens kommt **eine**
  Zusammenfassung statt vieler Mitteilungen; auf Wunsch stehen dort auch
  nicht zugewiesene Aufgaben aus Projekten, in denen du bearbeiten darfst.
- Einstellbar: Erinnerungszeit, Vorlauf, **Ruhezeit** (Standard 22 bis 7 Uhr,
  danach gebündelt), ob Titel und Ort in der Mitteilung stehen, Zähler am
  App-Symbol und **Hier nicht erinnern** je Projekt oder Topic. Unter
  **Meine Geräte** gibt es **Testmitteilung senden** und **Entfernen**.
- Auf der **Übersicht** steht oben **Heute**: was heute fällig und was
  überfällig ist, dazu die nächste Aufgabe. Überfälliges zeigt der Punkt
  **Übersicht** als rote Zahl.
- Datenschutz: Mitteilungen laufen verschlüsselt über den Push-Dienst deines
  Browsers (Google, Mozilla, Apple oder Microsoft); der Dienst kann sie nicht
  lesen. Die Datenschutzerklärung nennt ihn als Empfänger (Fassung 3).
- **Betrieb:** keine neue Variable — das Schlüsselpaar für Push legt die App
  selbst an. App und Worker verbinden sich dafür ausgehend per HTTPS nur mit
  den Push-Diensten (`fcm.googleapis.com`, `*.push.services.mozilla.com`,
  `*.notify.windows.com`, `*.push.apple.com`); wer ausgehende Verbindungen
  beschränkt, gibt sie frei. Als Kontakt für die Push-Dienste dient die
  Kontakt-E-Mail der Betreiberangaben. Wer `AUTH_SECRET` ändert, muss Push
  auf allen Geräten neu einschalten. Die Migration legt nur neue Tabellen an.

## 2026-11-29.10 — Gespeicherte Links durchsuchbar ([#59](https://github.com/soschlegel/digital-brain/pull/59))

- Neu in **Verwaltung → Administration**: **Zielseiten gespeicherter Links
  abrufen**. Standardmäßig aus. Eingeschaltet ruft der Server die Seite
  hinter jedem gespeicherten Link einmal ab — beim Speichern, wenn sich die
  Adresse ändert, und auf Wunsch mit **Neu abrufen**. Vorhandene Links
  werden nach dem Einschalten nach und nach abgerufen.
- Der Text der Seite kommt in die **Suche**: Ein Treffer, der nur auf der
  Seite steht, führt zum Link und ist als „Aus dem Text der abgerufenen
  Zielseite“ gekennzeichnet.
- Die **Link-Seite** zeigt, ob und wann abgerufen wurde, warum ein Abruf
  scheiterte oder nicht erlaubt war, und den Text der Seite zum Aufklappen.
  In der Liste steht ein kurzer Hinweis.
- War der Titel nur aus der Adresse gebildet oder die Beschreibung leer,
  übernimmt der Link Titel und Beschreibung der Seite. Was du selbst
  eingetragen hast, bleibt.
- KI-Assistenten sehen bei `get_link` den Stand des Abrufs und auf Wunsch
  den Seitentext (seitenweise, als fremder Inhalt markiert). Neu ist
  `refetch_link` zum erneuten Abrufen (braucht Schreibrecht).
- Sicherheit: Abgerufen werden nur öffentliche Adressen über `http://` und `https://`
  auf den Standard-Ports. Interne Adressen (Heimnetz, Router, der Server
  selbst, Cloud-Metadaten) werden abgelehnt — auch über Weiterleitungen und
  DNS. Keine Anmeldung, keine Cookies, kein JavaScript, keine Bilder oder
  weiteren Seiten; höchstens 3 MB und 15 Sekunden je Seite.
- Datenschutz: Der Betreiber einer Zielseite sieht die IP-Adresse des Servers und den
  Zeitpunkt, aber nichts über dich. Die Datenschutzerklärung nennt das,
  solange der Abruf eingeschaltet ist.

Für den Betrieb (Update):

- Migration `20261205100000_bookmark_fetch` (rein ergänzend: neuer Zustand,
  eine Spalte, ein Index). Keine neue Variable. Eingeschaltet braucht der
  **Worker** ausgehenden Zugang ins Internet (Ports 80/443), siehe
  `docs/betrieb/fehlersuche.md`.

## 2026-11-29.9 — Viele kleine Verbesserungen ([#58](https://github.com/soschlegel/digital-brain/pull/58))

- **Formulare behalten deine Eingaben**, wenn die App sie ablehnt. Bisher
  war nach einer Fehlermeldung (zum Beispiel „Kurzname schon vergeben“)
  alles Getippte weg. Jetzt bleibt es stehen, und du berichtigst nur, was
  nicht passt.
- **Notiz-Editor:** Tippst du `@`, schlägt eine Liste die Personen des
  Projekts oder Topics vor. Die Auswahl setzt einen Namen ein, den die App
  eindeutig zuordnet — so wird jemand sicher für eine Aufgabe zuständig.
  Am Handy tippst du den Namen einfach an.
- **Aufgaben:** Die Gruppe „Diese Woche“ heißt jetzt **Nächste 7 Tage** und
  reicht von morgen bis heute in einer Woche. Am Sonntag stehen Aufgaben für
  Montag also nicht mehr unter „Später“.
- **Kurzname ändern:** Änderst du den Kurznamen eines Projekts oder Topics,
  weist die App darauf hin, dass sich die Adressen ändern — beim Projekt mit
  der Zahl der Repos, deren Clone-Adressen sich ändern — und fragt vor dem
  Speichern nach.
- **Benutzerverwaltung:** Die Nutzerliste lässt sich nach Name oder E-Mail
  durchsuchen und nach Status filtern. Am Handy steht
  **Benutzerverwaltung** direkt unter **Mehr**. **Topic-Abweichungen
  entfernen** gilt jetzt ganz oder gar nicht.
- **Beschädigte oder passwortgeschützte PDFs** gelten als „nicht
  indexierbar“ mit Grund statt als Fehler. KI-Assistenten bekommen beim
  Lesen solcher Dateien die Angaben zur Datei und einen klaren Hinweis statt
  eines internen Fehlers.

Für den Betrieb:

- Der Stack reicht jetzt auch die Feinabstimmungs-Variablen durch:
  `GIT_MAX_PUSH_BYTES`, `GIT_HTTP_TIMEOUT_MS`, `BACKUP_WAIT_SECONDS`,
  `RATE_LIMIT`, `CSP_REPORT` (Dienst `app`) sowie `GIT_MIRROR_MAX_BYTES`,
  `GIT_MIRROR_TIMEOUT_MS`, `WORKER_POLL_MS` (Dienst `worker`). Leer
  gelassen gilt wie bisher der Standard; ein leerer Wert, `0` oder Unsinn
  wird nie als „aus“ gelesen. Beschreibung in `docs/betrieb/variablen.md`.
  Keine Migration.
- Neue direkte Abhängigkeit `@codemirror/autocomplete` (war schon als
  Unterabhängigkeit im Image).

## 2026-11-29.8 — Benutzerverwaltung mit Rechten je Nutzer ([#50](https://github.com/soschlegel/digital-brain/pull/50))

- Die **Verwaltung** hat jetzt zwei Reiter: **Administration** (Zwei-Faktor-
  Pflicht, Betreiber, Adresse des KI-Connectors, Google Kalender) und
  **Benutzerverwaltung** (Nutzer einladen, Rolle ändern, sperren, MFA
  zurücksetzen).
- Neu: eine Seite je Person. Dort stehen alle Projekte mit ihren Topics und
  die Rolle der Person. Admins vergeben hier die **Rolle im Projekt** und
  bei Bedarf eine eigene Rolle je Topic. Bei jedem Topic steht, was wirksam
  ist, zum Beispiel „Bearbeiten – vom Projekt geerbt“. Suche und eingeklappte
  Projekte halten auch lange Listen am Handy übersichtlich.
- Die Rolle im Projekt gilt für alle Topics, auch für später angelegte. Das
  war schon so und ist jetzt auf der Seite sichtbar. **Topic-Abweichungen
  entfernen** stellt mit einem Klick wieder überall die Projekt-Rolle her.
- Auf den Reitern **Mitglieder** führen die E-Mail-Adressen Admins direkt
  zur Seite der Person.

Für den Betrieb:

- Die Nutzerliste steht jetzt unter `/verwaltung/benutzer`; `/verwaltung`
  zeigt die Einstellungen der Installation. Keine Migration, keine neuen
  Variablen.

## 2026-11-29.7 — Datenschutzerklärung und Nutzungsbedingungen ([#49](https://github.com/soschlegel/digital-brain/pull/49))

- Zwei neue Seiten, die ohne Anmeldung lesbar sind: **Datenschutz** und
  **Nutzungsbedingungen**. Beide sind unten auf der Anmeldeseite verlinkt
  und beschreiben, welche Daten die App verarbeitet und was für die Nutzung
  gilt.
- Admins tragen unter **Verwaltung → Betreiber** Name, Kontaktadresse und
  optional eine Anschrift ein. Diese Angaben stehen dann auf den Seiten und
  sind damit öffentlich sichtbar.

Für den Betrieb:

- Die Adressen `/datenschutz`, `/nutzungsbedingungen` und `/login` lassen
  sich bei Google im Branding des Zustimmungsbildschirms eintragen
  (`docs/betrieb/zugangsdaten.md`, Abschnitt 9.1). Die Texte sind keine
  Rechtsberatung. Keine Migration, keine neuen Variablen.

## 2026-11-29.6 — Geteilte Texte mit Adresse als Link speichern ([#48](https://github.com/soschlegel/digital-brain/pull/48))

- Teilen am Handy: Schickt eine App Text und Adresse zusammen (zum Beispiel
  ein Shop: „Angebot: … https://…“), bietet Digital Brain jetzt trotzdem
  **Als Link speichern** an. Bisher ging das nur, wenn ausschließlich eine
  Adresse geteilt wurde. Der übrige Text wird die Beschreibung des Links.
- **Als Link speichern** steht auf der Seite „Geteiltes übernehmen“ jetzt
  ganz oben, wenn eine Adresse erkannt wurde.

Für den Betrieb:

- Behebt den fehlgeschlagenen Image-Bau des vorigen Releases (Doku): Dessen
  Inhalte kommen erst mit diesem Image an. Keine Migration, keine neuen
  Variablen.

## 2026-11-29.5 — Doku ausgebaut ([#47](https://github.com/soschlegel/digital-brain/pull/47))

- Die Hilfe in der App ist ausführlicher: Jedes Thema hat jetzt Bilder aus
  der App, Tipps und typische Stolpersteine. „Erste Schritte“ erklärt, wie
  Projekte, Topics, Rechte, Inhalte, Suche, API-Keys und KI-Assistenten
  zusammenhängen, und führt in fünf Minuten durch den Anfang.
- Neu in der Hilfe: „Markdown in Kürze“ bei den Notizen, Bausteine für
  Mermaid-Abläufe bei den Grafiken, Schritt für Schritt Claude Code und
  claude.ai verbinden, ein Umzug der Zwei-Faktor-Anmeldung aufs neue Handy
  und eine Checkliste für Admins.
- Die Bilder zeigen erfundene Beispieldaten; ein Skript erzeugt sie aus der
  laufenden App neu.

Für den Betrieb:

- Neue Anleitungen unter `docs/betrieb/`: ein Wegweiser (`README.md`), alle
  Variablen mit Standard und Wirkung (`variablen.md`), Reverse-Proxy mit
  Beispielen für Caddy, nginx, Synology und Traefik samt `TRUST_PROXY`,
  `APP_PORT` und `PUBLIC_URL` (`reverse-proxy.md`) und typische
  Fehlerbilder mit Abhilfe (`fehlersuche.md`).
- `portainer.md` führt durchgehend Schritt für Schritt durch die
  Installation und beschreibt das Aktualisieren mit den Knöpfen aktueller
  Portainer-Versionen (**Edit stack settings**, **Pull and redeploy**).
- Google Kalender: Hinweis, dass Verbindungen im Status „Test“ nach sieben
  Tagen verfallen, und wie man die Google-App veröffentlicht.
- Keine neuen Variablen, keine Migration.

## 2026-11-29.4 — Aufgaben aus Notizen, Termine in den Kalender ([#45](https://github.com/soschlegel/digital-brain/pull/45))

- Aufgaben: Jede Zeile `- [ ] …` in einer Notiz ist jetzt eine Aufgabe. Der
  neue Reiter „Aufgaben“ (gleich nach „Notizen“) sammelt sie je Projekt und
  Topic, geordnet nach Fälligkeit: Überfällig, Heute, Diese Woche, Später,
  Ohne Datum. Filter „Alle“ / „Meine“, erledigte ein- und ausblendbar, ein
  Tipp auf die Notiz springt direkt an die Zeile.
- Abhaken geht in der Liste, auf der Übersicht und in der gelesenen Notiz —
  die App setzt das Häkchen in der Zeile der Notiz. Hat jemand die Zeile
  inzwischen geändert, hakt sie nichts Falsches ab, sondern sagt Bescheid.
- Fälligkeit und Zuständigkeit direkt in der Zeile: „bis Freitag“, „am 12.3.“,
  „morgen 15 Uhr“ …; `@Name` ordnet die Aufgabe einer Person des Projekts
  oder Topics zu („Meine“).
- „Neue Aufgabe“: schnell eine Zeile anlegen — in eine gewählte Notiz oder
  in die Sammel-Notiz „Aufgaben“ des Ortes.
- Die Übersicht zeigt „Offene Aufgaben“: deine zuerst, die fälligen oben.
- Termine: Steht in einer Notiz „Morgen Besuch Eltern“ oder „Freitag 18 Uhr
  Kino“, zeigt die Notiz „Termin erkannt“. „Morgen“ gilt ab dem Zeitpunkt, an
  dem die Zeile geschrieben wurde. Die App nutzt feste Regeln und rät nicht;
  Mehrdeutiges lässt sie weg.
- „In den Kalender“ öffnet einen kleinen Dialog (Titel, Datum, Uhrzeit oder
  ganztägig, Dauer, Beschreibung mit Link zur Notiz). Von dort geht es mit
  einem Tipp in den Google Kalender (vorausgefüllt, ohne Einrichtung) oder
  als .ics-Datei in jeden anderen Kalender. Danach steht „Im Kalender“ da;
  „Kein Termin“ blendet einen Vorschlag aus. Auch an Aufgaben mit Fälligkeit.
- Optional: direkt in einen Google-Kalender eintragen. Jede Person verbindet
  dafür ihr Google-Konto (Einstellungen → Kalender) und wählt je Projekt oder
  Topic ihren Zielkalender — ein gemeinsamer Familienkalender geht bei beiden.
  Erst sichtbar, wenn ein Admin es einschaltet.
- KI-Assistenten können Aufgaben auflisten, anlegen und abhaken, erkannte
  Termine lesen und einen fertigen Kalender-Link vorschlagen — eintragen
  kann nur der Mensch.

Für den Betrieb:

- Drei neue Migrationen (rein ergänzend: Aufgaben-Index, Termin-Merker,
  Google-Kalender-Verbindungen). Sie laufen beim Start automatisch; der
  Worker zieht danach die Aufgaben vorhandener Notizen nach (Job
  `tasks.backfill`, einmal beim Start und dann alle 6 Stunden).
- Keine neuen Variablen. Das direkte Eintragen in Google Kalender nutzt den
  vorhandenen Google-Client (`AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`), ist
  standardmäßig aus und braucht bei Google die Calendar API, zwei Bereiche,
  Testnutzer und eine zusätzliche Weiterleitungs-URI — Schritt für Schritt in
  `docs/betrieb/zugangsdaten.md`, Abschnitt 9. Danach unter Verwaltung
  einschalten.
- Sicherheit: Der Google-Link ist nur eine Navigation (CSP unverändert).
  Beim direkten Eintragen ruft der Server nur feste Google-Adressen auf;
  Tokens liegen verschlüsselt in der Datenbank und werden beim Trennen bei
  Google widerrufen.

## 2026-11-29.3 — PDFs überall ansehen, Dokumente mit Notizen verlinken ([#44](https://github.com/soschlegel/digital-brain/pull/44))

- PDFs zeigt die App jetzt in einem eigenen Betrachter — auch am Handy und in
  der installierten App. Bisher lud Chrome auf Android ein PDF beim Öffnen
  der Datei nur herunter, statt es anzuzeigen.
- Der Betrachter blättert und scrollt durch die Seiten, zeigt „3 / 12“, kann
  vergrößern, verkleinern, an die Breite anpassen und auf Vollbild gehen.
  Text lässt sich markieren und kopieren. Dazu **Herunterladen** und
  **Im Browser öffnen** (neuer Tab) als Ausweg.
- Große PDFs lädt er stückweise; die erste Seite ist schnell da, und
  gezeichnet werden nur die Seiten, die gerade zu sehen sind.
- Ältere Fassungen einer Datei lassen sich über **Ansehen** in der
  Versionsliste anschauen. PDFs in der Transfer-Ablage haben einen Knopf
  **Ansehen**, PDFs in Repos erscheinen direkt auf der Seite der Datei.
- Beim Herunterladen zeigt der Browser wieder die Dateigröße und den
  Fortschritt an.
- Sicherheit: Eigene Programme im PDF (JavaScript) laufen nie; Links aus
  dem PDF öffnen nur `http`- und `https`-Adressen in einem neuen Tab. Der
  Betrachter lädt nichts aus dem Internet — alles kommt von der eigenen App.
- Im Notiz-Editor heißt „Notiz verlinken“ jetzt **Verweis einfügen**: Damit
  verlinkst du nicht nur Notizen, sondern auch vorhandene Dateien (etwa ein
  PDF), gespeicherte Links und Grafiken — Treffer vom selben Ort zuerst.
  Bilder werden eingebettet. Die Verweise bleiben gültig, wenn das Ziel
  umbenannt oder verschoben wird.
- In der gelesenen Notiz zeigt ein kleines Zeichen, worauf ein Verweis zeigt
  (Notiz, Datei, Link, Grafik).
- Neu auf den Seiten von Dateien, Links, Grafiken und Notizen: **Verwendet
  in** listet die Notizen, die darauf verweisen — nur solche, die du lesen
  darfst. **In Notiz verlinken** kopiert einen fertigen Verweis zum Einfügen.
- KI-Assistenten sehen beim Lesen einer Notiz deren Verweise und bei
  Dateien, Links und Grafiken, in welchen Notizen sie verwendet werden.

Für den Betrieb:

- Eine neue Migration (rein ergänzend: Tabelle für Verweise aus Notizen),
  sie läuft beim Start automatisch. Danach ermittelt der Worker einmalig die
  Verweise aller vorhandenen Notizen im Hintergrund (Job
  `content.note-references.backfill`); bis er durch ist, fehlen bei älteren
  Notizen die Einträge unter „Verwendet in“. Keine neuen Variablen.
- Neue Abhängigkeit `pdfjs-dist` (Mozilla pdf.js), ausgeliefert aus dem
  Image unter `/api/pdfjs/…` (ohne Anmeldung, nur Bibliotheksdateien).
  Details: `docs/betrieb/abhaengigkeiten.md`.
- Automatisch aktualisieren: Der Image-Bau setzt nach jedem fertigen Image
  den Branch `deploy`. Wer den Stack in Portainer darauf zeigen lässt und
  „GitOps updates“ (Polling, „Re-pull image“) einschaltet, bekommt neue
  Releases ohne Handgriff. Anleitung: `docs/betrieb/portainer.md`. Wer bei
  `main` bleibt, aktualisiert wie bisher von Hand.

## 2026-11-29.2 — Links sammeln ([#43](https://github.com/soschlegel/digital-brain/pull/43))

- Neuer Reiter „Links“ in jedem Projekt und Topic, direkt neben „Notizen“:
  Adresse einfügen, „Link speichern“ — fertig. Titel und Beschreibung sind
  freiwillig; ohne Titel nimmt die App Website und Pfad der Adresse.
- Die Liste zeigt Titel, Website, Beschreibung und wer den Link wann
  gespeichert hat, mit Filter. Ein Tipp auf den Titel öffnet die Seite in
  einem neuen Tab. Über „Details“ lässt sich ein Link bearbeiten, in ein
  anderes Topic verschieben oder löschen.
- Ist eine Adresse am selben Ort schon gespeichert, sagt die App das und
  bietet den vorhandenen Link an (oder „Trotzdem anlegen“).
- Die Suche findet Links nach Titel, Beschreibung und Adresse (neuer Filter
  „Links“). Neue Links erscheinen unter „Zuletzt geändert“.
- Schnellnotiz: Steht im Feld nur eine Adresse, gibt es „Als Link speichern“.
  Beim Teilen einer Webseite vom Android-Handy ebenso.
- KI-Assistenten können Links auflisten, lesen, speichern und ändern (nicht
  löschen) — mit denselben Rechten wie in der App.
- Datenschutz und Sicherheit: Die App ruft die gespeicherten Seiten nicht ab —
  kein Vorschaubild, kein Symbol, kein Titel von der fremden Seite. Erlaubt
  sind nur `http://`- und `https://`-Adressen ohne Zugangsdaten darin.

Für den Betrieb:

- Eine neue Migration (rein ergänzend: Tabelle für Links, neue Quellart für
  den Suchindex). Sie läuft beim Start automatisch. Keine neuen Variablen.

## 2026-11-29.1 — Listen am Handy lesbarer, Abhängigkeiten aktualisiert ([#41](https://github.com/soschlegel/digital-brain/pull/41))

- Notizliste am Handy: Der Titel steht in voller Länge da, Indexstatus und
  Stand rechtsbündig in einer zweiten Zeile darunter.
- Liste der API-Keys am Handy: Die Angaben eines Keys nutzen die ganze Breite,
  „Bearbeiten“ und „Widerrufen“ stehen darunter.
- Unter der Haube: Die App läuft auf aktualisierten
  Bausteinen (u. a. Next.js 16), alle Funktionen bleiben wie gewohnt.
- Sicherheit: Alle von `npm audit` gemeldeten Schwachstellen in
  mitgelieferten Paketen sind behoben (vorher 18, jetzt 0). Keine davon war
  über die laufende App mit fremden Eingaben ausnutzbar; die meisten
  betrafen nur Bauwerkzeuge oder den Grafik-Editor im eigenen Browser.

Für den Betrieb:

- Keine neuen Variablen, keine Migration, Start und Update wie bisher.
- Das Image ist rund 110 MB größer (neue Next.js-Version und deren
  Build-Ausgabe).
- Hintergründe und bewusst ausgelassene Updates (u. a. Prisma 7):
  `docs/betrieb/abhaengigkeiten.md`.

## 2026-11-28.17 — Lizenz ([#36](https://github.com/soschlegel/digital-brain/pull/36))

- Digital Brain steht jetzt unter der PolyForm Noncommercial License 1.0.0:
  Nutzung, Änderung und Weitergabe sind für nicht kommerzielle Zwecke erlaubt,
  kommerzielle Nutzung nur mit gesonderter Erlaubnis. An der App selbst ändert
  sich nichts.

## 2026-11-28.16 — API-Keys nachträglich bearbeiten ([#35](https://github.com/soschlegel/digital-brain/pull/35))

- Unter „Einstellungen → API-Keys“ hat jeder Key jetzt „Bearbeiten“. Dort
  änderst du Name, Laufzeit, die Zugriffe auf Projekte und Topics (Lesen oder
  Schreiben) und das Transfer-Recht — ohne einen neuen Key anzulegen.
- Der Key selbst bleibt dabei gleich; Programme, die ihn benutzen, musst du
  nicht anpassen. Die Änderungen gelten sofort beim nächsten Aufruf, eine
  Einschränkung also auch.
- Ein abgelaufener Key lässt sich mit einer neuen Laufzeit wieder aktivieren.
  Widerrufene Keys bleiben gesperrt.
- Die Liste zeigt die Zugriffe übersichtlicher. Zugriffe auf Projekte oder
  Topics, auf die du selbst keinen Zugriff mehr hast, sind als „kein Zugriff
  mehr“ markiert; beim nächsten Speichern fallen sie weg.
- Sicherheit: Jede Änderung steht mit altem und neuem Stand im Audit-Log
  (`apikey.update`). Keys lassen sich weiterhin nur in der Web-Oberfläche
  verwalten, nicht über einen Key.

Für den Betrieb:

- Keine neuen Variablen und keine Migration.

## 2026-11-28.15 — Hilfe in der App und Neuigkeiten ([#33](https://github.com/soschlegel/digital-brain/pull/33))

- Neue Seite „Hilfe“ (in der Navigation, am Handy unter „Mehr“): verständliche
  Erklärungen zu Anmeldung, Zwei-Faktor-Anmeldung, Projekten, Notizen,
  Dateien, Suche, Grafiken, Repos, Transfer, Handy, KI-Assistenten und
  Einstellungen. Admins finden dort außerdem ein Thema zur Verwaltung.
- An den wichtigsten Stellen führt ein kleines „Wie funktioniert das?“ direkt
  zur passenden Erklärung.
- Neue Seite „Neuigkeiten“ mit allen bisherigen Änderungen. Nach einem Update
  zeigt die App einmal den Hinweis „Was ist neu?“; mit „Gelesen“ ist er weg.
  Der Browser merkt sich, was du schon gesehen hast.
- „Teilen an Digital Brain“ meldet dem Handy jetzt ausdrücklich, welche
  Dateiarten es annimmt (Bilder, Videos, Texte, PDF, Office-Dokumente). Das
  Teilen-Ziel gibt es nur, wenn die App über Chrome installiert wurde; nach
  einer Änderung muss sie einmal neu installiert werden.

Für den Betrieb:

- Das Image enthält jetzt `docs/anwender/` und `CHANGELOG.md`; beides liest die
  App zur Laufzeit. Admins sehen die Hinweise „Für den Betrieb“ auch auf der
  Seite „Neuigkeiten“. Neue Variablen und Migrationen gibt es nicht.

## 2026-11-28.14 — Hotfix: nach der Anmeldung auf falscher Adresse ([#32](https://github.com/soschlegel/digital-brain/pull/32))

- Behoben: Hinter einem Reverse-Proxy landete man nach der Anmeldung über
  GitHub oder Google auf `0.0.0.0:3000` („Seite nicht erreichbar“). Die
  Anmeldung selbst war gelungen; die Weiterleitung danach zeigte auf die
  interne Adresse des Servers statt auf die öffentliche.
- Der Hinweis „Als App installieren“ auf der Übersicht ist am Handy wieder
  lesbar; die Knöpfe stehen dort unter dem Text.

## 2026-11-28.13 — Mobil und als App installierbar ([#31](https://github.com/soschlegel/digital-brain/pull/31))

- Auf dem Handy gibt es eine untere Leiste mit Übersicht, Projekte, Suche,
  Transfer und „Mehr“. Tabellen, Formulare, Reiter und der Notiz-Editor sind
  für schmale Bildschirme überarbeitet; nichts läuft mehr seitlich aus dem
  Bild. Excalidraw hat einen Vollbild-Knopf.
- Digital Brain lässt sich als App installieren (Home-Bildschirm). Ohne Netz
  erscheint eine Offline-Seite; Inhalte werden dabei nie auf dem Gerät
  zwischengespeichert.
- „Teilen an Digital Brain“: In der installierten App auf Android taucht
  Digital Brain im Teilen-Menü auf. Geteiltes (Text, Links, Fotos, Dateien)
  wird erst nach Bestätigung gespeichert — an Transfer oder als Notiz/Datei
  in einem Projekt. Auf iOS gibt es kein Teilen-Ziel.
- Transfer hat „Foto aufnehmen“ und „Einfügen“. Die Schnellnotiz steht auf
  dem Handy ganz oben.

Für den Betrieb:

- Installieren und Offline-Seite brauchen https. Am Reverse-Proxy ist nichts
  zu ändern; neue Variablen gibt es nicht.

## 2026-11-28.12 — Lücken geschlossen ([#29](https://github.com/soschlegel/digital-brain/pull/29))

- Grafiken aktualisieren sich live: Übersicht und Grafik-Listen laden sich bei
  Änderungen von anderen Geräten neu, die Editoren überschreiben nichts und
  zeigen einen Hinweis.
- Fehlt die Vorschau einer Excalidraw-Zeichnung (z. B. nach einer Änderung
  über MCP), wird sie nachgeholt.
- Der Rücksprung zur ursprünglichen Seite funktioniert jetzt auch bei
  abgelaufener Sitzung und offener MFA-Abfrage.
- Mermaid-Diagramme und Syntaxhervorhebung erscheinen auch im Repo-README, in
  Markdown-Dateien der Repo-Ansicht und in der Datei-Vorschau.
- Die Adresse des claude.ai-Connectors lässt sich in der Verwaltung pflegen
  (Rückfall: `MCP_CONNECTOR_URL`). Anleitung: `docs/betrieb/claude-connector.md`.
- API-Keys haben ein eigenes Transfer-Recht (aus, ablegen, lesen und ablegen).
  Über MCP gibt es dafür die neuen Werkzeuge `list_transfer` und
  `get_transfer_item`.
- Übrig gebliebene Upload-Platzhalter werden beim Öffnen einer Notiz entfernt.

Für den Betrieb:

- Die Sperre nach Fehlversuchen am MCP-Endpunkt zählt jetzt nach der
  einheitlichen Regel von `TRUST_PROXY`. Hinter einem Reverse-Proxy
  `TRUST_PROXY=1` setzen, mit einem Gateway davor `2`; sonst zählen alle
  Clients gemeinsam und sperren sich gegenseitig aus.
- Neu angelegte Keys bekommen das Ablegen in Transfer nicht mehr automatisch.
  Vorhandene Keys mit Schreibrecht behalten es. Eine neue, rein ergänzende
  Migration läuft beim Start.

## 2026-11-28.11 — Hotfix: Anmeldung bei PUBLIC_URL ohne https:// ([#28](https://github.com/soschlegel/digital-brain/pull/28))

- Behoben: Die Anmeldung scheiterte mit einem Serverfehler, wenn `PUBLIC_URL`
  ohne `https://` eingetragen war. Die App ergänzt das Schema jetzt, entfernt
  einen Schrägstrich am Ende und weist im Log darauf hin.
- Für den Betrieb: `PUBLIC_URL` trotzdem mit `https://` eintragen; die Vorlage
  `stack.env.example` nennt das ausdrücklich.

## 2026-11-28.10 — Notizen-Editor ausgebaut ([#24](https://github.com/soschlegel/digital-brain/pull/24))

- Neuer Editor mit Markdown-Hervorhebung, Werkzeugleiste und Tastenkürzeln
  (Strg+B/I/E/K/S); Ansichten Text, Geteilt und Vorschau, Vollbild, Wort- und
  Zeichenzahl.
- Automatisches Speichern zwei Sekunden nach der letzten Eingabe, mit
  sichtbarem Status. Automatische Stände werden zu einer Version
  zusammengefasst. Bei Konflikten wird nichts überschrieben.
- Bilder und Dateien lassen sich einfügen (Zwischenablage, Hineinziehen,
  Knopf), außerdem Links auf andere Notizen.
- Mermaid-Blöcke erscheinen als Diagramm, Codeblöcke mit
  Syntaxhervorhebung.
- Geändert: „Speichern“ bleibt im Editor; zur Ansicht geht es über
  „Schließen“.
- Behoben: Serverfehler „aborted (ECONNRESET)“, wenn der Browser während
  einer Aktion die Verbindung schloss.
- Eine neue, rein ergänzende Migration läuft beim Start.

## 2026-11-28.9 — Übersicht, Live-Aktualisierung, Rücksprung ([#23](https://github.com/soschlegel/digital-brain/pull/23))

- Neue Startseite „Übersicht“ mit zuletzt Geändertem, Schnellnotiz,
  Projektkacheln und Hinweis auf offene Transfer-Einträge.
- Suchfeld in der Kopfzeile (`/` oder Strg+K).
- Notizen, Dateien, Repos und die Übersicht laden sich bei Änderungen von
  anderen Geräten selbst neu; der Notiz-Editor überschreibt nichts.
- Repos lassen sich zwischen Topics verschieben, die Clone-Adresse bleibt
  gleich.
- Im Repo-README funktionieren relative Links und Bilder.
- Nach Anmeldung und MFA-Abfrage geht es zur ursprünglich aufgerufenen Seite
  zurück (nur interne Ziele).
- Mitglieder werden per E-Mail-Adresse hinzugefügt; Admins behalten die
  Nutzerliste.

## 2026-11-28.8 — Betrieb, Sicherung, Aufräumen, Härtung ([#22](https://github.com/soschlegel/digital-brain/pull/22))

- Datensicherung: Dumps beim Start, regelmäßig (`BACKUP_EVERY_HOURS`) und vor
  jeder Migration, Aufbewahrung `BACKUP_KEEP_DAYS`.
- Verwaiste Dateiinhalte, Indexeinträge, Repo-Verzeichnisse und
  Transfer-Dateien werden aufgeräumt.
- Sicherheit: Content-Security-Policy, HSTS bei https, weitere
  Sicherheits-Kopfzeilen, Begrenzung von Anmelde-, Such- und Upload-Anfragen.
- Suche: Ähnlichkeitsschwelle (`SEARCH_MIN_SIMILARITY`, Standard 0,80),
  Titel im Volltext, Syntaxhervorhebung in der Code-Vorschau.
- Excalidraw: automatisch gespeicherte Stände werden innerhalb von 10 Minuten
  zu einer Version zusammengefasst.
- Das Image ist kleiner (1,58 statt 2,25 GB).
- Neue Anleitungen `docs/betrieb/portainer.md` und `docs/betrieb/sicherung.md`.

Für den Betrieb (Update eines laufenden Stacks):

- Der Stack besteht jetzt aus `db`, `backup`, `app` und `worker`; der
  Einmal-Container `init` entfällt. Auf dem Host muss nur `DATA_ROOT`
  existieren, die Ordner `postgres/` und `app/` bleiben unverändert.
- Hinter einem Reverse-Proxy `TRUST_PROXY=1` setzen.
- Der beendete Container `init` des alten Stacks kann stehen bleiben: in
  Portainer beim Aktualisieren „Prune services“ einschalten oder ihn einmal
  von Hand löschen.
- Zwei neue, rein ergänzende Migrationen laufen beim Start.

## 2026-11-28.7 — MCP-Server für KI-Assistenten ([#7](https://github.com/soschlegel/digital-brain/pull/7))

- MCP unter `/api/mcp`, Anmeldung mit einem API-Key als Bearer-Token.
- Lesen: Suche, Notizen, Dateien (Text, PDF/DOCX als Text, kleine Bilder),
  Grafiken, Repos (Baum, Datei, Verlauf, Commit).
- Schreiben mit Schreib-Keys: Notizen, Dateien und Grafiken anlegen und
  ändern, Text an die eigenen Geräte senden. Ändern verlangt immer eine
  `base_version`, damit nichts überschrieben wird.
- Anleitung „Mit KI-Assistenten verbinden“ auf der API-Key-Seite.
- Sicherheit: Wirksam ist das Minimum aus Nutzerrecht und Key-Scope; kein
  Löschen und keine Verwaltung über MCP; gespeicherte Inhalte sind als Daten
  markiert (Schutz gegen Prompt-Injection); Fehlversuche und Anfragegröße
  sind begrenzt.
- Neue Variablen `MCP_CONNECTOR_URL`, `MCP_ALLOWED_ORIGINS`,
  `MCP_MAX_UPLOAD_BYTES`.

## 2026-11-28.6 — Transfer zwischen Geräten ([#6](https://github.com/soschlegel/digital-brain/pull/6))

- Dateien und Texte per Drag & Drop, Dateiauswahl oder Einfügen ablegen; sie
  erscheinen sofort auf allen eigenen angemeldeten Geräten. Dort kopieren,
  herunterladen, aus dem Browser herausziehen (Chromium), in ein
  Projekt/Topic übernehmen oder löschen.
- Einträge verfallen nach 24 Stunden (`DROP_TTL_HOURS`), verlängerbar;
  Kontingent je Nutzer.
- Der Indexstatus aktualisiert sich über Ereignisse statt per Polling.
- Für den Betrieb: Der Reverse-Proxy muss WebSocket-Upgrades für `/api/ws`
  durchreichen. Neue Variablen `MAX_DROP_BYTES`, `MAX_DROPS_PER_USER`,
  `MAX_DROP_TOTAL_BYTES`, `DROP_TTL_HOURS`.

## 2026-11-28.5 — Git: eigene Repos, Spiegel, Code-Suche ([#5](https://github.com/soschlegel/digital-brain/pull/5))

- Eigene Repositories je Projekt/Topic, per HTTPS klonen und pushen
  (Passwort = API-Key).
- Spiegel externer Repositories (nur `https://`, nur lesend), Abholen im
  Intervall und auf Knopfdruck; Zugriffstoken werden verschlüsselt gespeichert.
- Anzeige mit Dateibaum, Syntaxhervorhebung, README, Verlauf, Diff, Branches
  und Tags; der Code des Standard-Branches ist durchsuchbar.
- Sicherheit: Git läuft ohne Shell und ohne Hooks, Spiegel erreichen keine
  internen Adressen, und nach 10 falschen Keys in 10 Minuten wird die
  Adresse zehn Minuten gesperrt.

## 2026-11-28.4 — Grafiken: Mermaid und Excalidraw ([#4](https://github.com/soschlegel/digital-brain/pull/4))

- Mermaid-Editor mit Live-Vorschau, Vorlagen und Export als SVG und PNG.
- Excalidraw zum freien Zeichnen mit automatischem Speichern und Export als
  PNG und SVG; Schriften kommen aus der App.
- Übersicht mit Vorschaukarten, Versionen ansehen und wiederherstellen.
- Grafiken sind über die Suche auffindbar.

## 2026-11-28.3 — Notizen, Dateien und semantische Suche ([#3](https://github.com/soschlegel/digital-brain/pull/3))

- Notizen in Markdown mit Vorschau, Versionen und Verschieben.
- Dateien hochladen (Auswahl, Drag & Drop), Ordner, umbenennen, verschieben,
  ersetzen mit Versionen, herunterladen, Vorschau.
- Semantische Suche: Inhalte aus Notizen, Text-/Code-Dateien, PDF und DOCX
  werden lokal eingebettet; Bedeutungs- und Volltextsuche werden
  zusammengeführt, Treffer ohne Leserecht erscheinen nie.
- Neue Variable `MAX_UPLOAD_BYTES` (Standard 100 MB).

## 2026-11-28.2 — Zwei-Faktor-Anmeldung und Sicherheitskorrektur ([#2](https://github.com/soschlegel/digital-brain/pull/2))

- Sicherheit: `/api/auth/session` gab bisher zu viel zurück, nämlich die
  ganze Datenbankzeile von Sitzung und Nutzer einschließlich des
  Sitzungs-Tokens. Jetzt liefert sie nur Id, E-Mail, Name, Bild, Rolle und
  Status. Dieses Update sollte zeitnah eingespielt werden.
- MFA (TOTP) nach der Anmeldung über GitHub/Google: Einrichtung per QR-Code
  in den Einstellungen, 10 Wiederherstellungscodes, Sperre nach Fehlversuchen.
- In der Verwaltung lässt sich MFA für alle zur Pflicht machen; Admins können
  die MFA einzelner Nutzer zurücksetzen.
- Eine Sitzung ohne bestätigten zweiten Faktor erreicht keine Seiten und keine
  Sitzungsdaten. API-Keys (MCP, Git) sind von MFA nicht betroffen.
- Eine neue, rein ergänzende Migration läuft beim Start.

## 2026-11-28.1 — Fundament ([#1](https://github.com/soschlegel/digital-brain/pull/1))

Erstes Release.

- Anmeldung über GitHub und Google, nur für eingeladene Nutzer; der erste
  Admin kommt aus `INITIAL_ADMIN_EMAIL`.
- Projekte und Topics mit Mitgliedern und Rollen pro Projekt und Topic.
- API-Keys pro Person, eingeschränkt auf Projekte oder Topics (lesen oder
  schreiben).
- Betrieb als Docker-Stack für Portainer; das Image wird über GitHub Actions
  gebaut.
- Notizen, Dateien, Suche, Grafiken, Repos, Transfer und MCP waren noch als
  „Kommt bald“ markiert.
