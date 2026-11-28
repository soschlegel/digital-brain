# Zwei-Faktor-Anmeldung

Die Zwei-Faktor-Anmeldung schützt dein Konto doppelt: Neben der Anmeldung über GitHub oder Google brauchst du einen kurzen Code von deinem Handy. Wer sich dein Konto ohne dein Handy zu verschaffen versucht, kommt nicht hinein.

## Wozu das Ganze?

Ein Code aus einer Authenticator-App ist nur wenige Sekunden gültig und ändert sich ständig. Selbst wenn jemand dein Passwort bei GitHub oder Google kennt, kommt er in Digital Brain nicht weiter. Die Zwei-Faktor-Anmeldung ist freiwillig. Ein Admin kann sie aber für alle zur Pflicht machen. Dann richtest du sie bei der nächsten Anmeldung ein.

> **Gut zu wissen:** Die Zwei-Faktor-Anmeldung gilt nur für die Anmeldung im Browser. API-Keys für KI-Assistenten und Git sind davon nicht betroffen.

## Einrichten

Du brauchst eine Authenticator-App auf dem Handy, zum Beispiel Aegis, 2FAS oder den Google oder Microsoft Authenticator.

1. Öffne **Einstellungen** und dann den Reiter **Sicherheit**.
2. Drück bei **Zwei-Faktor-Anmeldung** auf **Einrichtung starten**.
3. Scanne den QR-Code mit der Authenticator-App. Geht das nicht, tipp das **Secret zum Abtippen** von Hand ein.
4. Gib den 6-stelligen Code, den die App jetzt anzeigt, bei **Code aus der App** ein und drück auf **Bestätigen**.
5. Die App zeigt dir jetzt zehn **Wiederherstellungscodes**. Sie erscheinen nur dieses eine Mal. Speichere sie sicher, zum Beispiel in einem Passwortmanager, oder drucke sie aus. Mit **Kopieren** landen sie in der Zwischenablage. Danach drückst du auf **Fertig**.

Danach steht auf der Seite **Aktiv seit** und das Datum.

## Anmelden mit Code

Nach der Anmeldung über GitHub oder Google erscheint die Seite **Zweiter Faktor**. Gib dort den aktuellen Code aus deiner App ein und drück auf **Bestätigen**. Danach geht es dorthin, wo du hinwolltest.

Tippst du den Code mehrmals falsch ein, musst du kurz warten. Je öfter es schiefgeht, desto länger dauert die Pause.

## Handy verloren? Wiederherstellungscodes

Hast du keinen Zugriff auf die App, klappe auf der Seite **Zweiter Faktor** den Punkt **Kein Zugriff auf die App? Wiederherstellungscode verwenden** auf. Gib einen deiner Codes ein und drück auf **Mit Wiederherstellungscode anmelden**.

Jeder Code funktioniert nur einmal. Unter **Sicherheit** steht, wie viele noch übrig sind. Werden es wenige, erzeuge neue: Gib einen aktuellen Code ein und drück auf **Neue Codes erzeugen**. Die alten Codes sind danach ungültig.

Sind auch die Codes weg, kann ein Admin deine Zwei-Faktor-Anmeldung in der **Verwaltung** zurücksetzen. Danach richtest du sie neu ein.

## Wieder abschalten

Unter **Sicherheit** findest du **MFA abschalten**. Du brauchst dafür einen gültigen Code. Hat ein Admin die Zwei-Faktor-Anmeldung zur Pflicht gemacht, geht das Abschalten nicht.

## Gut zu wissen

- Richtest du die Zwei-Faktor-Anmeldung neu ein, musst du dich auf deinen anderen Geräten beim nächsten Aufruf mit einem Code bestätigen.
- Die Uhrzeit auf deinem Handy muss stimmen. Geht ein Code nicht durch, prüf sie.
