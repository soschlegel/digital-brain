# Whisper-Endpunkt auf dem Arbeitsrechner (Transkription)

Statt auf dem NAS kann ein stärkerer Rechner im eigenen Netz Audio und Video
in Text umwandeln — „wenn er an ist“. Digital Brain spricht dafür die
OpenAI-kompatible Schnittstelle `POST …/v1/audio/transcriptions`
(multipart mit `file`, `model`, `language`, `response_format`). Ist der
Rechner aus, warten die Aufträge oder — je nach Einstellung des Ortes —
übernimmt der Server ([transkription.md](transkription.md)). Technik:
[../komponenten/transkription.md](../komponenten/transkription.md).

Geeignete Server (Stand Dezember 2026, mit Digital Brain nur gegen einen
Schein-Server geprüft):

- **speaches** (früher faster-whisper-server) — Docker-Image, CPU oder
  NVIDIA-GPU, Modelle der faster-whisper-Familie. Beispiel unten.
- **LocalAI** — viele Modellarten, darunter Whisper, gleiche Schnittstelle.
- **whisper.cpp** `whisper-server` — mit `--inference-path
  /v1/audio/transcriptions` unter dem Pfad, den Digital Brain erwartet.
- **OpenAI** selbst (fremder Dienst, kostenpflichtig, Modell z. B.
  `whisper-1`; die Aufnahme verlässt dann das eigene Netz).

## 1. speaches mit Docker Desktop (Windows)

Nach der offiziellen Anleitung (speaches.ai, „Installation“), CPU-Variante:

```
docker run --rm --detach --publish 8000:8000 --name speaches --volume hf-hub-cache:/home/ubuntu/.cache/huggingface/hub ghcr.io/speaches-ai/speaches:latest-cpu
```

Mit NVIDIA-Grafikkarte gibt es `ghcr.io/speaches-ai/speaches:latest-cuda`
(Docker Desktop mit GPU-Unterstützung). Ein Modell lädst du laut
speaches-Doku („Speech-to-Text“) mit dem Hilfsprogramm `speaches-cli`, zum
Beispiel ein mehrsprachiges (für Deutsch keine `.en`-Variante wählen):

```
uvx speaches-cli model download Systran/faster-whisper-small
```

Der Modellname, wie er hier steht, ist später der **Modellname für
Transkription** in Digital Brain.

Probe auf dem Rechner selbst (mit einer eigenen kurzen Aufnahme):

```
curl -s http://localhost:8000/v1/audio/transcriptions -F "file=@probe.wav" -F "model=Systran/faster-whisper-small" -F "response_format=verbose_json"
```

Kommt JSON mit `text` und `segments` zurück, passt es.

## 2. Im Netz erreichbar machen

Wie beim lokalen Sprachmodell ([lokales-llm.md](lokales-llm.md#2-windows-firewall-freigeben-nur-privates-netz)):
Port **8000** in der Windows-Firewall **nur für private Netzwerke**
freigeben, dem Rechner eine **feste Adresse** geben (DHCP-Reservierung),
den Port **nicht** im Router nach außen öffnen. Vom NAS aus testen:

```
curl http://192.168.1.20:8000/v1/models
```

## 3. In Digital Brain eintragen

1. **Verwaltung → KI-Endpunkte → Neuer KI-Endpunkt**: Name (z. B.
   „Whisper Arbeitsrechner“), Schnittstelle **OpenAI-kompatibel**, Adresse
   `http://192.168.1.20:8000/v1`, **Modell** beliebig (wird für die
   Transkription nicht genutzt, wenn unten eins steht), **Im eigenen Netz**.
2. Abschnitt **Transkription (Audio und Video)**: **Kann transkribieren**
   anhaken, **Modell für Transkription** z. B.
   `Systran/faster-whisper-small`, **Größte Datei (MB)** lassen (24; die App
   teilt längere Aufnahmen in Abschnitte zu höchstens 10 Minuten).
3. **Zeitlimit** großzügig wählen — es gilt je Abschnitt, mindestens aber
   120 s.
4. **Verbindung testen** prüft nur die Modellliste (`/v1/models`); die
   Transkription selbst zeigt sich beim ersten Auftrag.
5. Verwalter schalten im Projekt bzw. Topic unter **KI-Auswertung** den
   Endpunkt und **Audio und Video transkribieren** ein und wählen den
   **Weg** (Vorgabe: Endpunkt, sonst auf diesem Server).

> **Datenschutz:** Die Tonspur geht an den Endpunkt. Im eigenen Netz
> verlässt sie das Netz nicht; bei einem fremden Dienst steht ein Hinweis
> in der Oberfläche, und die Datenschutzerklärung nennt es (ohne Namen).

## Was die App sendet

Je Abschnitt eine WAV-Datei (16 kHz, mono, 16 Bit), `model`,
`response_format=verbose_json` und `timestamp_granularities[]=segment`,
`language` (aus der Administration, z. B. `de`; bei „automatisch erkennen“
ohne). Lehnt der Dienst `verbose_json` ab (400/415/422), folgt ein zweiter
Versuch mit `json` — dann gibt es nur eine Zeitmarke je Abschnitt.
Weiterleitungen werden nicht verfolgt, ein API-Schlüssel geht nur als
`Authorization: Bearer …`.
