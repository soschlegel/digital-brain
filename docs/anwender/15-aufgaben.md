# Aufgaben

Aufgaben schreibst du direkt in deine Notizen: Jede Zeile wie `- [ ] Milch kaufen` ist eine Aufgabe. Schneller geht es mit **Neu** und dem Umschalter **Aufgabe** oder mit **+ Aufgabe** auf der Seite **Aufgaben**. Die App sammelt alle Aufgaben für dich im Reiter **Aufgaben**, auf der Seite **Aufgaben** und auf der Übersicht. Die Notiz bleibt dabei das Original: Hakst du eine Aufgabe ab, ändert sich genau diese Zeile in der Notiz.

## Eine Aufgabe schreiben

Schreib in einer Notiz eine Zeile, die mit `- [ ] ` beginnt, zum Beispiel:

```
- [ ] Geschenk für Oma besorgen bis @Freitag @Bea
- [ ] Steuer machen @12.3.
- [x] Brot kaufen
```

Im Editor hilft der Knopf **Aufgabenliste** in der Werkzeugleiste. `- [x]` heißt: erledigt. Zeilen in Codeblöcken zählen nicht als Aufgaben.

### Fälligkeit

Fällig wird eine Aufgabe, wenn du ein `@` direkt vor das Datum setzt: `@27.12.` oder `@morgen`. Nach dem `@` versteht die App dieselben Angaben wie bei Terminen: `@Freitag`, `@12. März`, `@in 3 Tagen`, `@nächste Woche` oder `@Ende des Monats`, gern auch mit Uhrzeit (`@Freitag 15 Uhr`). Wörter davor dürfen stehen bleiben: „bis @Freitag“. Nennst du nur einen Monat, etwa `@Mai`, ist die Aufgabe am Ersten fällig; im laufenden Monat an dessen letztem Tag.

Ein Datum ohne `@` bleibt einfach Text. „Rechnung vom 3.1. prüfen“ ist also nicht am 3.1. fällig. Stehen mehrere Daten mit `@` in der Zeile, zählt das erste.

In den Aufgabenlisten steht die Fälligkeit als Datum neben der Aufgabe, zum Beispiel **Mi, 23.12.**. Die Stelle mit dem `@` lässt die Liste im Text weg: Aus „Schornsteinfeger anrufen @morgen“ wird dort „Schornsteinfeger anrufen“, sonst stünde am nächsten Tag noch „morgen“ da. In der Notiz selbst bleibt deine Zeile, wie du sie geschrieben hast.

Relative Angaben wie `@morgen` gelten ab dem Zeitpunkt, an dem du die Zeile geschrieben hast. Ein `@morgen` von vorgestern ist also gestern gewesen, und die Aufgabe steht dann unter **Überfällig**. `@3 Uhr` ohne „nachmittags“ ist mehrdeutig, schreib besser `@heute 15 Uhr`.

Ein Datum ohne Jahr wie `@12.3.` meint den nächsten 12. März. Liegt der Tag höchstens ein Vierteljahr (90 Tage) zurück, meint es diesen, und die Aufgabe ist überfällig. Willst du den Tag im nächsten Jahr, schreib das Jahr dazu: `@20.12.2027`.

### Datum ohne @: Vorschläge

Hast du das `@` vergessen, hilft die App: Unter der Aufgabe steht **Datum erkannt**, zum Beispiel mit **Fr, 1.1.**, und zwei Knöpfe:

- **Übernehmen** setzt das `@` in deine Zeile. Die Aufgabe ist damit fällig.
- **Kein Fälligkeitsdatum** blendet den Vorschlag aus, für alle, die die Aufgabe sehen. An der Notiz ändert sich nichts. Schreibst du später ein anderes Datum in die Zeile, fragt die App dafür neu.

![Eine Aufgabe mit dem Vorschlag „Datum erkannt“ und den Knöpfen „Übernehmen“ und „Kein Fälligkeitsdatum“](../../public/hilfe-bilder/aufgabe-vorschlag.png)

Der Vorschlag bleibt stehen, bis du dich entscheidest. Du findest ihn in jeder Aufgabenliste, auf der Seite der Aufgabe und in der gelesenen Notiz. Auf der Seite **Aufgaben** sammelt **Vorschläge** alle auf einmal, mit **Alle übernehmen** und **Alle verwerfen** für die gezeigte Seite. Entscheiden darf, wer die Notiz bearbeiten darf; in archivierten Notizen geht es nicht.

![Die Seite „Aufgaben“ mit der Ansicht „Vorschläge“: drei Aufgaben mit erkanntem Datum, darüber „Alle übernehmen“ und „Alle verwerfen“](../../public/hilfe-bilder/aufgaben-vorschlaege.png)

Auch beim Eintippen einer neuen Aufgabe meldet sich die App. Unter dem Feld steht dann zum Beispiel **Fällig morgen, Di 29.12.?**. Ein Tipp darauf setzt das `@` in den Text. Lässt du es stehen, wird die Aufgabe ohne Fälligkeit angelegt.

> **Früher war das anders:** Bis Ende 2026 wurde jedes erkannte Datum von selbst zur Fälligkeit. Aufgaben aus dieser Zeit sind nicht verloren: Ihr Datum steht als Vorschlag da. Auf der Seite **Aufgaben** übernimmst du sie unter **Vorschläge** in einem Rutsch.

### Zuständig: @Name

Schreib `@` und einen Namen in die Zeile, zum Beispiel `@Bea`. Gehört genau eine Person dieses Projekts oder Topics zu dem Namen, ist sie zuständig. Verglichen wird mit dem Anzeigenamen, seinem ersten Wort und dem Teil der E-Mail-Adresse vor dem @. Passt der Name auf niemanden oder auf mehrere, bleibt die Aufgabe ohne Zuständige. Heißt jemand hier wie ein Tag oder ein Monat, zum Beispiel August, ist mit `@August` die Person gemeint. Für die Fälligkeit schreibst du dann ein Datum wie `@1.8.`. Wer zuständig ist, kann sich erinnern lassen (siehe [Erinnerungen](17-erinnerungen.md)).

Damit du nicht raten musst, hilft der Notiz-Editor: Tippst du `@`, erscheint eine Liste mit den Personen dieses Projekts oder Topics. Tipp weiter, um sie einzugrenzen, zum Beispiel `@Be`. Wähl die Person mit den Pfeiltasten und der Eingabetaste oder tipp sie an. Der Editor setzt dann genau den Namen ein, den die App eindeutig zuordnen kann. Esc schließt die Liste. Im Feld **Neue Aufgabe** und in der Schnellnotiz gibt es die Liste nicht, dort schreibst du den Namen selbst.

## Der Reiter Aufgaben

In jedem Projekt und Topic gibt es den Reiter **Aufgaben** gleich nach **Notizen**. Im Projekt siehst du die Aufgaben des Projekts und aller Topics, die du sehen darfst. Im Topic siehst du nur die Aufgaben dieses Topics.

Die offenen Aufgaben stehen nach Fälligkeit geordnet in Gruppen: **Überfällig** (rot), **Heute**, **Nächste 7 Tage**, **Später** und **Ohne Datum**. **Nächste 7 Tage** reicht von morgen bis heute in einer Woche, egal welcher Wochentag gerade ist. Am Sonntag steht eine Aufgabe für Montag also dort und nicht unter **Später**. Oben wählst du:

- **Offen**, **Erledigt** oder **Alle**.
- **Alle** oder **Meine**: Bei „Meine“ siehst du nur Aufgaben, bei denen du mit @Name zuständig bist.

Die Zeilen sehen in allen Aufgabenlisten gleich aus. Unter dem Text stehen grau Datum, Zuständige und Ort. Ein Tipp auf den Ort springt in die Notiz, direkt an die Zeile der Aufgabe. Rechts trägt das Kalender-Symbol eine Aufgabe mit Datum in den Kalender ein, und **Details** öffnet die Aufgabe selbst (siehe [Anmerkungen zu einer Aufgabe](#anmerkungen-zu-einer-aufgabe)).

![Der Reiter „Aufgaben“ eines Projekts mit Gruppen nach Fälligkeit, darüber die Zeile „8 Einträge aus Checklisten ausgeblendet“](../../public/hilfe-bilder/aufgaben.png)

## Alle Aufgaben auf einer Seite

Der Punkt **Aufgaben** in der Seitenleiste (am Handy in der Leiste unten und in der Schublade oben links) zeigt alle Aufgaben aus allen Projekten und Topics, die du sehen darfst, auf einer Seite. Von der Übersicht kommst du mit **Alle Aufgaben** hin, über den Schnellwechsler (Strg+K) mit „Aufgaben“.

Nennen Aufgaben ein Datum ohne `@`, steht darüber, wie viele es sind. **Vorschläge** zeigt nur diese (siehe [Datum ohne @: Vorschläge](#datum-ohne-vorschlaege)).

Mit **+ Aufgabe** oben legst du gleich hier eine Aufgabe an (siehe [Schnell eine Aufgabe anlegen](#schnell-eine-aufgabe-anlegen)).

Darunter grenzt du die Liste ein. Am Handy stecken die Filter hinter dem Knopf **Filter**, damit die Liste gleich oben beginnt. Eine Zahl am Knopf zeigt, wie viele Filter gerade wirken. Auf größeren Bildschirmen stehen die Filter immer offen da.

- **Offen**, **Erledigt** oder **Alle**.
- **Alle** oder **Meine**: Bei „Meine“ siehst du nur Aufgaben, bei denen du mit @Name zuständig bist.
- **Projekt** und, wenn das Projekt Topics hat, **Topic**.
- **Fälligkeit**: **Überfällig**, **Heute**, **Nächste 7 Tage** (heute bis in einer Woche) oder **Ohne Datum**.
- **Nach Fälligkeit** oder **Nach Projekt** gruppieren. Nach Fälligkeit stehen die Gruppen wie im Reiter **Aufgaben**, überfällige zuerst. Nach Projekt steht je Projekt eine Gruppe, darin ebenfalls die überfälligen zuerst.

Die Filter stehen in der Adresse der Seite. Du kannst eine Ansicht also als Lesezeichen speichern oder weitergeben, und der Zurück-Knopf des Browsers holt den vorigen Filter zurück. Wer die Adresse öffnet, sieht trotzdem nur, was er selbst sehen darf.

Projekte, die du selbst ausgeblendet hast, und archivierte Projekte lässt die Seite zuerst weg, wie die Übersicht. Unter den Filtern steht dann, wie viele es sind, und **Einbeziehen** nimmt sie dazu. Wählst du ein solches Projekt bei **Projekt** aus, siehst du seine Aufgaben immer. Archivierte Topics fehlen ebenso, außer du wählst das Topic aus oder nimmst sie mit **Einbeziehen** dazu. Kästchen aus [archivierten Notizen](03-projekte-und-topics.md#notizen-und-links-archivieren) stehen hier nie, nur in der Notiz selbst.

Sind es sehr viele Aufgaben, zeigt die Seite je 100 und unten **Weiter** und **Zurück**. Die Zahl hinter einer Gruppe zählt dann nur die Aufgaben auf dieser Seite. Im Reiter **Aufgaben** ist es genauso.

Abhaken kannst du direkt in der Liste. Wo du nur lesen darfst, ist das Kästchen grau und darunter steht **Nur Leserecht**. In archivierten Projekten steht **Archiviert – nur lesen**: Dort lässt sich nichts abhaken, bis jemand das Projekt wiederherstellt.

## Anmerkungen zu einer Aufgabe

Eine Aufgabe ist nur eine Zeile. Was dort keinen Platz hat, schreibst du in ihre **Anmerkung**: erst eine Idee, später Einzelheiten, eine Anleitung oder Verweise auf andere Inhalte.

So öffnest du eine Aufgabe:

- Am Computer klickst du in einer Aufgabenliste auf den Text der Aufgabe oder auf **Details**.
- Am Handy tippst du auf die kleine Sprechblase unter der Aufgabe. Ein Tipp auf den Text hakt dort weiterhin ab.
- In der gelesenen Notiz steht die Sprechblase rechts neben jeder Aufgabe.

Hat eine Aufgabe schon eine Anmerkung, ist die Sprechblase farbig, und am Computer steht in den Listen daneben **Anmerkung** statt **Details**.

Auf der Seite der Aufgabe siehst du Fälligkeit, Zuständige und Ort, kannst sie abhaken und mit **In der Notiz … zeigen** zu ihrer Zeile springen. Darunter schreibst du mit **Anmerkung hinzufügen** oder **Anmerkung bearbeiten**. Der Text versteht dieselben Zeichen wie eine [Notiz](05-notizen.md#der-editor). **Verweis einfügen** verlinkt Notizen, Dateien, Links und Grafiken, **Projekt verlinken** ein Projekt oder Topic. Drück am Ende auf **Speichern**: Anders als eine Notiz speichert die Anmerkung nicht von selbst, und es gibt keine älteren Versionen. Speicherst du sie leer, wird sie gelöscht.

![Die Seite einer Aufgabe: oben Text und Ort, darunter die Anmerkung mit „Anmerkung bearbeiten“ und das verknüpfte Projekt „Gartenhaus“](../../public/hilfe-bilder/aufgabe-anmerkung.png)

Gut zu wissen:

- Die Anmerkung steht nicht im Text der Notiz, gehört aber zu ihr: Wer die Notiz lesen darf, sieht auch die Anmerkung. Bearbeiten darf sie, wer die Notiz bearbeiten darf. Auf öffentlich geteilten Seiten erscheint sie nicht.
- Die Suche findet auch den Text der Anmerkungen. Beim Treffer steht dann **Aus der Anmerkung zur Aufgabe**, und ein Klick führt dich gleich zu ihr.
- Verweist eine Anmerkung auf eine Notiz, eine Datei, einen Link oder eine Grafik, steht die Aufgabe dort unter [Verwendet in](05-notizen.md#verwendet-in).
- Kästchen in einer Anmerkung werden nicht zu Aufgaben.
- Hat jemand die Anmerkung geändert, während du schreibst, überschreibt die App nichts. Sie sagt dir das beim Speichern, und dein Text bleibt im Feld stehen.

### Wenn die Aufgabe verschwindet

Verschiebst du die Zeile in der Notiz, hakst sie ab oder formulierst sie etwas um, bleibt die Anmerkung an der Aufgabe. Löschst du die Zeile oder schreibst sie ganz neu, geht die Anmerkung nicht verloren: In der Notiz erscheint unter dem Text **Anmerkungen ohne Aufgabe** mit dem alten Wortlaut. Dort wählst du eine andere Aufgabe dieser Notiz und drückst auf **Zuordnen**, oder du nimmst **Löschen**. Kommt die Zeile mit demselben Wortlaut zurück, zum Beispiel weil du sie ausgeschnitten und an anderer Stelle wieder eingefügt hast, hängt die App die Anmerkung von selbst wieder an. Löschst du die ganze Notiz, sind auch ihre Anmerkungen weg.

## Verknüpfte Projekte

Aus einer Idee wird manchmal ein eigenes Projekt. Damit du beides wiederfindest, verknüpfst du die Aufgabe damit:

1. Öffne die Aufgabe (siehe [Anmerkungen zu einer Aufgabe](#anmerkungen-zu-einer-aufgabe)).
2. Wähle unter **Verknüpfte Projekte** ein Projekt oder ein Topic.
3. Drück auf **Verknüpfen**.

Das Projekt steht dann mit Farbe und Namen an der Aufgabe, ein Klick führt hin. Umgekehrt zeigt die **Übersicht** des Projekts oder Topics die Aufgabe unter **Verknüpfte Aufgaben**. Eine Aufgabe kann mit mehreren Projekten und Topics verknüpft sein. **Entfernen** löst die Verknüpfung, am Projekt und an der Aufgabe ändert sich sonst nichts.

![Der Abschnitt „Verknüpfte Aufgaben“ auf der Übersicht des Projekts „Gartenhaus“ mit der Aufgabe aus dem Topic Garten](../../public/hilfe-bilder/verknuepfte-aufgaben.png)

Gut zu wissen:

- Verknüpfen und entfernen kannst du, wenn du die Notiz der Aufgabe bearbeiten und das Projekt oder Topic lesen darfst.
- Steht dort **nicht freigegeben**, ist die Aufgabe mit etwas verknüpft, das du nicht lesen darfst, zum Beispiel mit einem privaten Projekt. Mehr verrät die App nicht. Denk daran, wenn du selbst ein privates Projekt verknüpfst: Andere sehen, dass es eine Verknüpfung gibt, aber nicht womit.
- Unter **Verknüpfte Aufgaben** siehst du nur Aufgaben, die du lesen darfst, auch erledigte. Gibt es keine, fehlt der Abschnitt. Ist die Übersicht schon offen, erscheinen neue Verknüpfungen von selbst, gelöste verschwinden.
- Löschst du die Zeile der Aufgabe, stehen ihre Verknüpfungen in der Notiz unter **Verknüpfungen ohne Aufgabe**. Du ordnest sie dort einer anderen Aufgabe zu oder löschst sie. Kommt die Zeile mit demselben Wortlaut zurück, sind sie von selbst wieder da.
- Export, Sicherung nach GitHub und öffentlich geteilte Seiten enthalten die Verknüpfungen nicht.

## Checklisten: Kästchen, die keine Aufgaben sind

Eine Packliste, eine Einkaufsliste für den Urlaub oder ein Forschungsstand mit vielen Punkten hat Kästchen, ist aber keine Liste von Dingen, die anstehen. Damit solche Punkte die echten Aufgaben nicht verdecken, führst du die Notiz als **Checkliste**:

1. Öffne die Notiz.
2. Tipp oben auf **Mehr**.
3. Unter **Checkliste** tippst du auf **Als Checkliste führen**.

Neben dem Titel steht dann **Checkliste**. Die Kästchen bleiben in der Notiz, wie sie sind: Du hakst sie dort ab, **+ Eintrag** und **Erledigt (n)** funktionieren wie immer. Sie erscheinen aber nicht mehr im Reiter **Aufgaben**, auf der Seite **Aufgaben**, auf der Übersicht, unter **Heute**, in den Zählern und in den Erinnerungen. Zurück geht es an derselben Stelle mit **Wieder als Aufgaben führen**. Am Text der Notiz ändert sich dabei nichts, es entsteht keine neue Version.

![Eine Notiz als Checkliste: Etikett „Checkliste“ neben dem Titel, im geöffneten Menü „Mehr“ der Knopf „Wieder als Aufgaben führen“](../../public/hilfe-bilder/notiz-checkliste.png)

Auf der Seite **Aufgaben** und im Reiter **Aufgaben** steht, wie viele Einträge aus Checklisten ausgeblendet sind. **Einblenden** zeigt sie doch, mit „(Checkliste)“ hinter dem Namen der Notiz. Legst du mit **+ Aufgabe** eine neue Aufgabe an, stehen Checklisten nicht zur Wahl, damit sie gleich in der Liste erscheint. Neue Punkte für eine Checkliste trägst du in ihrer Notiz ein.

Stammen auf der Seite **Aufgaben** viele offene Kästchen ohne Datum aus einer Notiz, weist die App darauf hin: **Packliste oder Sammlung?** mit einem Link auf die Notiz. Umstellen musst du selbst, die App stellt nie von allein um.

Umstellen darf, wer die Notiz bearbeiten darf. In archivierten Projekten geht es nicht.

## Abhaken

Tipp auf das Kästchen vor der Aufgabe, im Reiter **Aufgaben**, auf der Seite **Aufgaben**, auf der Übersicht, auf der Übersicht eines Projekts oder Topics oder in der gelesenen Notiz. Die App setzt das Häkchen in der Zeile der Notiz. Ein zweiter Tipp nimmt es wieder weg. Am Handy reicht es, ungefähr auf das Kästchen zu tippen; in den Aufgabenlisten hakt auch ein Tipp auf den Text der Aufgabe ab. Der Name der Notiz darunter führt dagegen in die Notiz.

### Rückgängig

Hakst du in einer Aufgabenliste ab, verschwindet die Aufgabe aus der Liste der offenen. Unten erscheint dann für einige Sekunden **Erledigt** mit dem Text der Aufgabe und dem Knopf **Rückgängig**. Ein Tipp darauf macht die Aufgabe wieder offen, sie steht dann wieder in der Liste. Ist die Meldung schon weg, findest du die Aufgabe über den Filter **Erledigt** und nimmst das Häkchen dort weg. Im Editor bleibt es Text: Dort änderst du `[ ]` und `[x]` selbst.

Jedes Abhaken ist eine Änderung der Notiz. Hakst du mehrere Aufgaben kurz nacheinander ab, fasst die App das zu einer Version zusammen, wie beim automatischen Speichern (siehe [Versionen](05-notizen.md#versionen)). Hat jemand die Zeile inzwischen geändert oder gelöscht, hakt die App nichts ab und sagt dir das. Lade die Seite dann neu.

Abhaken darf, wer die Notiz bearbeiten darf. Mit Leserecht siehst du die Aufgaben, kannst sie aber nicht abhaken.

### Erledigte in der gelesenen Notiz

In der gelesenen Notiz stehen abgehakte Aufgaben nicht zwischen den offenen. Sie sammeln sich eingeklappt direkt unter ihrer Liste, unter **Erledigt** mit ihrer Zahl, zum Beispiel **Erledigt (3)**. Ein Tipp darauf klappt sie auf, ein zweiter wieder zu.

- Hakst du eine Aufgabe ab, wandert sie samt ihren Unterpunkten nach unten unter **Erledigt**. Nimmst du dort das Häkchen weg, kommt sie zurück in die Liste.
- Ein aufgeklapptes **Erledigt** bleibt offen, während du weiter abhakst.
- Führt dich ein Link zu einer erledigten Aufgabe, etwa aus dem Reiter **Aufgaben**, klappt die App **Erledigt** von selbst auf und hebt die Zeile hervor.
- Nummerierte Listen (`1. [ ] …`) bleiben, wie sie sind, mit ihren Nummern. Zeilen ohne Kästchen bleiben mit ihrem Aufzählungspunkt an ihrem Platz.

Das betrifft nur die Anzeige. Im Text der Notiz, im Editor und in Versionen bleibt jede Zeile, wo du sie geschrieben hast.

## Schnell eine Aufgabe anlegen

Es gibt vier Wege. Fälligkeit und @Name in der Zeile wirken überall gleich.

### Mit + Eintrag in der Notiz

Unter jeder Aufgabenliste einer Notiz steht ein Feld **+ Eintrag** (über **Erledigt**, falls es das gibt). Tipp hinein, schreib den Eintrag und drück die Eingabetaste oder **Hinzufügen**. Die App hängt `- [ ] …` ans Ende genau dieser Liste an, mit demselben Listenzeichen. Das Feld bleibt offen, also kannst du wie auf einem Einkaufszettel gleich den nächsten Eintrag tippen. Bei Listen mit Unterpunkten kommt der neue Eintrag auf die oberste Ebene, unter den letzten Punkt samt seinen Unterpunkten.

![Am Handy unter der Aufgabenliste einer Notiz: das Feld „+ Eintrag“ mit getipptem Text und dem Knopf „Hinzufügen“, darunter „Erledigt (2)“](../../public/hilfe-bilder/mobil-eintrag.png)

Das Feld gibt es nur, wo du die Notiz bearbeiten darfst, und nur unter Listen mit Kästchen, nicht unter gewöhnlichen Aufzählungen. In archivierten Projekten, in alten Versionen und auf öffentlich geteilten Seiten fehlt es. Hat jemand die Liste inzwischen geändert, sodass die App sie nicht mehr eindeutig findet, trägt sie nichts ein und sagt dir das. Dein Text bleibt dann im Feld; lade die Seite neu und füge ihn noch einmal hinzu.

Liegt die Notiz in einem öffentlich geteilten Topic, erscheint beim Tippen ein Hinweis: Auch Besucher mit dem Link sehen den Eintrag (siehe [Hinweis beim Anlegen](21-oeffentlich-teilen.md#hinweis-beim-anlegen)).

### Mit Neu

Tipp am Handy unten auf **Neu** (am Computer steht die Schnellnotiz auf der Übersicht). Oben stellst du von **Notiz** auf **Aufgabe** um. Schreib die Aufgabe in die eine Zeile, zum Beispiel „Schornsteinfeger anrufen @morgen“, wähl bei **Ablegen in** den Ort und drück auf **Aufgabe anlegen** (oder die Eingabetaste). Die Aufgabe landet in der Notiz „Aufgaben“ dieses Ortes; gibt es sie noch nicht, legt die App sie an. Die App merkt sich, ob du zuletzt eine Notiz oder eine Aufgabe angelegt hast, und auch den Ort.

![Die Schnelleingabe am Handy nach „Neu“, umgestellt auf „Aufgabe“, mit einer Zeile Text, dem Ort und dem Knopf „Aufgabe anlegen“](../../public/hilfe-bilder/mobil-neu-aufgabe.png)

### Auf der Seite Aufgaben

Oben auf der Seite **Aufgaben** steht **+ Aufgabe**. Er klappt das Feld **Neue Aufgabe** und die Wahl des **Orts** auf. Hast du die Liste auf ein Projekt oder Topic eingegrenzt, ist dieses schon gewählt, sonst der zuletzt benutzte Ort. Auch hier kommt die Aufgabe in die Notiz „Aufgaben“ des Ortes.

### Im Reiter Aufgaben

Oben rechts im Reiter **Aufgaben** steht der Knopf **+ Aufgabe**. Er klappt das Feld **Neue Aufgabe** auf (ist die Liste noch leer, ist es schon offen). Schreib die Aufgabe hinein, gern mit Fälligkeit und @Name, und drück auf **Aufgabe anlegen**. Unter **In Notiz** wählst du, wohin die Zeile kommt:

- **Sammel-Notiz „Aufgaben“**: Die App hängt die Zeile an die Notiz „Aufgaben“ dieses Ortes an. Gibt es sie noch nicht, legt die App sie an.
- Eine bestimmte Notiz: Die Zeile kommt ans Ende dieser Notiz. Zur Wahl stehen die 50 zuletzt geänderten.

## Auf der Übersicht

Ganz oben steht **Heute**: was heute fällig und was überfällig ist, dazu die nächste Aufgabe (siehe [Heute auf der Übersicht](17-erinnerungen.md#heute-auf-der-uebersicht)). Darunter zeigt die Übersicht die nächsten offenen Aufgaben aus allen Projekten und Topics, die du sehen darfst, ohne die schon unter **Heute** genannten. Deine eigenen stehen oben, darin die fälligen zuerst. **Alle Aufgaben** daneben führt zur [Seite mit allen Aufgaben](#alle-aufgaben-auf-einer-seite).

## Mit KI-Assistenten

Ein verbundener KI-Assistent kann Aufgaben auflisten, anlegen und abhaken und ihre Anmerkungen lesen und schreiben und sie mit Projekten verknüpfen, mit denselben Rechten wie dein API-Key (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)).

## Typische Stolpersteine

- **„Meine Zeile erscheint nicht als Aufgabe.“** Sie muss genau mit `- [ ] ` beginnen: Bindestrich, Leerzeichen, eckige Klammern mit Leerzeichen dazwischen, Leerzeichen. Zeilen in Codeblöcken zählen nicht.
- **„Meine Aufgabe ist nicht fällig, obwohl ein Datum dasteht.“** Vor dem Datum fehlt das `@`. Drück beim Vorschlag unter der Aufgabe auf **Übernehmen** oder schreib das `@` selbst davor, ohne Leerzeichen.
- **„Die Fälligkeit stimmt nicht.“** Relative Angaben wie `@morgen` gelten ab dem Zeitpunkt, an dem du die Zeile geschrieben hast. Schreib im Zweifel ein Datum wie `@12.3.`.
- **„@Ben wird nicht zugeordnet.“** Ben muss an diesem Ort Mitglied sein, und der Name muss eindeutig sein. Passt er auf zwei Personen, nimm den Teil der E-Mail-Adresse vor dem @.
- **„Ich habe aus Versehen abgehakt.“** Tipp gleich danach unten auf **Rückgängig**. Ist die Meldung weg: Stell den Filter auf **Erledigt** und nimm das Häkchen dort weg.
- **„In der Liste fehlt das ‚@morgen‘ aus meiner Zeile.“** Das ist Absicht: Die Liste zeigt stattdessen das Datum daneben. In der Notiz steht die Zeile unverändert.
- **„Die Anmerkung zu meiner Aufgabe ist weg.“** Wurde die Zeile gelöscht oder ganz neu geschrieben? Dann steht die Anmerkung in der Notiz unter **Anmerkungen ohne Aufgabe**.
- **„Der Browser fragt, ob ich die Seite verlassen will.“** Dein Häkchen wird gerade noch gespeichert. Bleib kurz auf der Seite, dann ist es sicher.
- **„Ich kann nicht abhaken.“** Du darfst die Notiz nur lesen, oder die Zeile wurde inzwischen geändert. Lade die Seite neu.
- **„Keine Verbindung – nicht gespeichert.“** Das Netz war kurz weg. Tipp noch einmal, sobald du wieder online bist. Dein Text bleibt so lange stehen. Steht dort **wahrscheinlich nicht gespeichert**, schau vorher kurz in die Liste, damit der Eintrag nicht doppelt dasteht.
- **„Erledigtes ist verschwunden.“** Erledigte Aufgaben sind ausgeblendet. Stell den Filter auf **Erledigt** oder **Alle**. In der gelesenen Notiz stehen sie eingeklappt unter **Erledigt** unter ihrer Liste.
- **„Meine Packliste verstopft die Aufgaben.“** Führ die Notiz als Checkliste (**Mehr** → **Als Checkliste führen**, siehe [Checklisten](#checklisten-kaestchen-die-keine-aufgaben-sind)).
- **„Eine Aufgabe fehlt in der Liste.“** Steht sie in einer Notiz mit dem Etikett **Checkliste**? Dann ist sie ausgeblendet. **Einblenden** zeigt sie.
- **„Ein Datum von neulich wird nicht vorgeschlagen.“** Absicht: Ein Datum ohne `@` und ohne Jahr, das beim Schreiben höchstens 90 Tage zurücklag, gilt als Rückblick. Mit `@` davor zählt es trotzdem.
- **„Auf der Seite Aufgaben fehlt ein Projekt.“** Ausgeblendete und archivierte Projekte stehen dort erst nach **Einbeziehen** oder wenn du das Projekt bei **Projekt** wählst.
