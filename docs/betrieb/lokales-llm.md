# Lokales Sprachmodell (LLM) als KI-Endpunkt einrichten

Digital Brain kann ein Sprachmodell nutzen, das auf einem Rechner im
eigenen Netz läuft — etwa dem Arbeitsrechner, „wenn er an ist“. Es
beantwortet dann Fragen in der Suche und fasst Notizen, Dateien und Links im
Hintergrund zusammen, aber nur in Projekten und Topics, denen es
ausdrücklich zugewiesen ist. Technik: [../komponenten/llm.md](../komponenten/llm.md).
Claude als fremden Dienst einrichten:
[zugangsdaten.md](zugangsdaten.md#11-claude-als-ki-endpunkt-anthropic-api).

Diese Anleitung beschreibt Windows mit **Ollama** oder **LM Studio**.
Beide bieten eine OpenAI-kompatible Schnittstelle (`/v1/chat/completions`,
`/v1/models`), die Digital Brain spricht. Beschriftungen und Ports stammen
aus der jeweiligen offiziellen Doku (Stand November 2026, Quellen unten);
sie können sich mit neuen Versionen ändern.

> **Was passiert, wenn der Rechner aus ist?** Nichts Schlimmes. Suche,
> Indexierung und alles andere laufen weiter. „Antwort erzeugen“ meldet
> „nicht erreichbar“, die Treffer bleiben. Kurzfassungen warten in der
> Warteschlange (ohne Fehlversuche zu verbrauchen) und werden nachgeholt,
> sobald der Rechner wieder antwortet — der Server fragt zunächst nach 30 s,
> dann in wachsenden Abständen, höchstens alle 30 Minuten.

## 1. Modellserver installieren

### Mit Ollama

1. Ollama für Windows von ollama.com installieren und starten.
2. Ein Modell laden, z. B. in der Eingabeaufforderung:
   ```
   ollama pull <modellname>
   ```
   Welche Modelle es gibt, steht in der Modellbibliothek auf ollama.com.
3. Im eigenen Netz lauschen lassen (Standard ist nur `127.0.0.1`, Port
   **11434**): Ollama über das Symbol in der Taskleiste beenden, in den
   Windows-Einstellungen nach „Umgebungsvariablen“ suchen, „Umgebungsvariablen
   für dieses Konto bearbeiten“ öffnen, eine Variable `OLLAMA_HOST` mit dem
   Wert `0.0.0.0:11434` anlegen, speichern und Ollama über das Startmenü neu
   starten.
4. Ollama verlangt lokal keinen API-Schlüssel (das Feld in Digital Brain
   bleibt leer).

Quellen: docs.ollama.com/faq („How do I configure Ollama server?“, „Setting
environment variables on Windows“), docs.ollama.com/api/openai-compatibility.

### Mit LM Studio

1. LM Studio von lmstudio.ai installieren, ein Modell herunterladen und
   laden.
2. Reiter **Developer** öffnen und den Schalter **Start server**
   einschalten.
3. In den Servereinstellungen **Serve on Local Network** einschalten (sonst
   lauscht der Server nur auf `localhost`). Der Port steht unter **Server
   Port**; die Beispiele der Doku nutzen **1234**.
4. Optional **Require Authentication** einschalten und den Schlüssel in
   Digital Brain als API-Schlüssel eintragen (empfohlen, wenn der Rechner
   im Netz erreichbar ist).

Quellen: lmstudio.ai/docs/developer/core/server,
lmstudio.ai/docs/developer/core/server/serve-on-network,
lmstudio.ai/docs/developer/core/server/settings,
lmstudio.ai/docs/developer/openai-compat.

## 2. Windows-Firewall freigeben (nur privates Netz)

Windows fragt beim ersten Lauschen meist selbst nach — dann **nur „Private
Netzwerke“** erlauben. Sonst von Hand: „Windows Defender Firewall mit
erweiterter Sicherheit“ → **Eingehende Regeln** → **Neue Regel** → Port →
TCP, Port `11434` (Ollama) bzw. `1234` (LM Studio) → Verbindung zulassen →
**nur „Privat“** anhaken → Name z. B. „LLM für Digital Brain“.

Das Netzwerkprofil des Rechners muss „Privates Netzwerk“ sein
(Einstellungen → Netzwerk und Internet → Eigenschaften der Verbindung).
Den Port **nicht** im Router nach außen freigeben.

## 3. Feste Adresse für den Rechner

Der Server muss den Rechner immer unter derselben Adresse finden:

- im Router eine **feste IP** (DHCP-Reservierung) für den Rechner
  einrichten, z. B. `192.168.1.20`, oder
- einen Namen verwenden, den das NAS auflösen kann (z. B. `rechner.lan` aus
  dem Router-DNS).

## 4. Vom NAS aus testen

Auf dem NAS (SSH) bzw. in einem Container des Stacks:

```
curl http://192.168.1.20:11434/v1/models
```

(LM Studio: Port `1234`.) Kommt eine JSON-Liste mit Modellen zurück, ist
alles erreichbar. **Docker-Netz:** Die Container des Stacks erreichen
Adressen im LAN über das Standard-Bridge-Netz ohne weitere Einstellung.
Klappt `curl` auf dem NAS, aber nicht im Container (`docker exec -it
<worker-container> sh`, falls `curl` fehlt: `wget -qO- <adresse>`), prüfe
Firewall-Regeln des NAS für Docker. `localhost` meint im Container den
Container selbst — immer die LAN-Adresse des Rechners eintragen.

## 5. In Digital Brain eintragen

1. Als Admin **Verwaltung → KI-Endpunkte** öffnen.
2. **Neuer KI-Endpunkt:** Name (z. B. „Arbeitsrechner“), Schnittstelle
   **OpenAI-kompatibel**, Adresse `http://192.168.1.20:11434/v1` (bzw.
   `:1234/v1`), Modell genau so, wie es der Server nennt (Ollama:
   `ollama list`; LM Studio: Name in der Modellliste), **Im eigenen Netz**
   wählen.
3. Grenzen: **Kontext** (Zeichen) passend zum Modell — kleine lokale
   Modelle vertragen oft nur wenige tausend Token, dann eher 8000–12000
   Zeichen; **Zeitlimit** großzügig (lokal auf CPU kann eine Antwort lange
   dauern, z. B. 180 s); **Gleichzeitig** 1.
4. **Verbindung testen.** Die Meldung nennt auch, wenn das Modell nicht in
   der Liste des Servers steht.
5. Projekt- bzw. Topic-Verwalter wählen den Endpunkt im Abschnitt
   **KI-Auswertung** auf der Übersicht ihres Projekts bzw. Topics und
   schalten **Fragen beantworten**, **Zusammenfassen** und/oder **Termine
   und Aufgaben vorschlagen** ein. Ohne diese Zuweisung nutzt kein Ort das
   Modell. Bestehende Zuweisungen bekommen neue Funktionen nicht von selbst:
   Der Verwalter schaltet sie ausdrücklich ein.
6. Versteht das Modell Bilder (ein Vision-Modell, in Ollama z. B. an der
   Angabe „vision“ in der Modellbeschreibung erkennbar), beim Endpunkt
   **Versteht Bilder** anhaken. Dann können Verwalter **Scans und Fotos
   lesen** einschalten: Das Modell liest gescannte Seiten, wenn die
   Texterkennung des Servers (Tesseract) nichts findet oder ausgeschaltet
   ist. Die Seiten gehen dabei als Bilder (PNG, höchstens 1568 Pixel
   Kantenlänge) an den Rechner.

## Modellgröße und Qualität

- Größere Modelle antworten besser, brauchen aber mehr Arbeitsspeicher bzw.
  Grafikspeicher und sind langsamer. Ohne Grafikkarte sind kleine Modelle
  (wenige Milliarden Parameter) meist das Äußerste, was flüssig läuft.
- Für Zusammenfassungen und Termin-/Aufgabenvorschläge verlangt Digital
  Brain eine JSON-Antwort; Vorschläge ohne wörtlichen Beleg im Text fallen
  weg. Kleine
  Modelle halten sich nicht immer daran — unbrauchbare Antworten werden
  verworfen („Die Antwort des Modells war unbrauchbar“), nicht gespeichert.
  Kommt das oft vor, ein größeres Modell wählen.
- Konkrete Modelle empfiehlt diese Anleitung bewusst nicht; sie wurden mit
  Digital Brain nicht geprüft. Deutschsprachige Texte gelingen Modellen mit
  mehrsprachigem Training besser.
- Modelle mit eingebautem „Nachdenken“ brauchen mehr Antwort-Token; dann
  die Grenze **Antwort (Token)** erhöhen (z. B. 4096). Dasselbe hilft, wenn an
  gelesenen Scans „hat die KI vorzeitig aufgehört“ steht: Eine volle Seite
  braucht schnell mehr als 2000 Token.

## Verbrauch und Status

Die Seite **KI-Endpunkte** zeigt je Endpunkt Status (erreichbar, letzter
Fehler, nächster Versuch), wie viele Orte ihn nutzen und den Verbrauch
(Anfragen, Fehler, ungefähre Token heute, in 7 und in 30 Tagen; aufklappbar
30 Tage je Funktion). Bei fremden Diensten steht ein Kosten- und
Datenhinweis darunter.

## Feinabstimmung

`LLM_SUMMARY_DELAY_SECONDS` (Worker, Standard 120): Ruhezeit nach der
letzten Änderung, bevor eine Quelle zusammengefasst bzw. auf Termine und
Aufgaben ausgewertet wird. `LLM_VISION_MAX_PAGES` (Worker, Standard 10):
höchstens so viele Seiten je Datei liest das Bildmodell
([variablen.md](variablen.md#feinabstimmung)).
