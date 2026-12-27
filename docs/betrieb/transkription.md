# Transkription von Audio und Video

Digital Brain wandelt Sprache in Audio- und Videodateien in Text um — über
einen KI-Endpunkt mit Whisper-Schnittstelle ([whisper-endpunkt.md](whisper-endpunkt.md))
oder direkt auf dem Server mit [whisper.cpp](https://github.com/ggml-org/whisper.cpp).
Beides ist **aus**, bis du es einschaltest. Technische Beschreibung:
[../komponenten/transkription.md](../komponenten/transkription.md).

## Was im Image steckt

| Teil | Version | Lizenz | Herkunft |
|---|---|---|---|
| ffmpeg / ffprobe | 5.1.x aus Debian 12 (bookworm), gemessen 5.1.9 | LGPL/GPL (Debian-Paket `ffmpeg`) | Paketquellen des Basis-Images |
| whisper.cpp (`/opt/whisper/whisper-cli` und Bibliotheken) | v1.9.6 | MIT | aus dem Quelltext gebaut (Dockerfile, Stufe `whisper`) |

Die Modelle stecken **nicht** im Image (siehe unten).

**Imagegröße** (gemessen 08.12.2026, `docker build --target runner`,
linux/amd64): vorher 1,83 GB (1 834 213 924 Byte), nachher 2,31 GB
(2 308 496 050 Byte), also rund **+474 MB**. Davon whisper.cpp rund 20 MB,
der Rest ist ffmpeg mit seinen Bibliotheken aus den Debian-Paketquellen.
Der Bau von whisper.cpp dauerte lokal (4 Kerne) rund 9 Minuten; er hängt
nicht vom App-Code ab und kommt danach aus dem Build-Cache (im
GitHub-Workflow `cache-from: type=gha`).

**CPU des NAS:** Das Image wird für linux/amd64 gebaut. whisper.cpp ist
ohne Bindung an die Bau-CPU gebaut und bringt Varianten von SSE4.2 bis
AVX-512 mit; beim Start lädt es die schnellste, die der Prozessor kann. Auf
einer NAS ohne AVX (z. B. ältere Celeron-Modelle) läuft es, aber
entsprechend langsamer.

## Auf dem Server einschalten

1. **Administration** → **Transkription auf diesem Server**: einschalten
   (speichert sofort). Darunter unter **Modell und Sprache** **Modellgröße**
   und **Sprache der Aufnahmen** wählen, **Speichern**.
2. Bei der Größe **Modell laden** drücken. Der Worker lädt die Datei einmalig
   und prüft Größe und SHA-256 (fest im Code hinterlegt).
3. Steht dort **Bereit**, wählen Verwalter je Projekt/Topic unter
   **KI-Auswertung** den Weg und ob neue Aufnahmen automatisch transkribiert
   werden.

| Modell | Datei | Arbeitsspeicher (laut whisper.cpp) | Einordnung |
|---|---|---|---|
| tiny | 75 MB | ~273 MB | am schnellsten, mehr Fehler |
| base (Vorgabe) | 141 MB | ~388 MB | Mittelweg |
| small | 465 MB | ~852 MB | genauer, deutlich langsamer |

**Dauer:** gemessen nur auf einem Desktop-Prozessor (x86-64 mit AVX2): tiny,
2 Threads, 10 s deutsche Sprache in rund 2,6 s. Auf einer NAS-CPU ist mit
einem Vielfachen zu rechnen; als **Richtwert (nicht gemessen)**: tiny/base
etwa so schnell wie die Aufnahme lang ist, small mehrfach langsamer. Am
besten mit einer typischen eigenen Aufnahme ausprobieren.

**Last:** Es läuft höchstens eine Transkription gleichzeitig (eigene Bahn
im Worker), mit niedriger Priorität (nice 19) und begrenzten Threads
(Vorgabe: halbe Kernzahl). Suchindex, Erinnerungen und Spiegel laufen
weiter, werden aber langsamer. Der Arbeitsspeicher des Containers
`worker` muss das Modell plus etwas Puffer fassen.

## Speicherorte und Sicherung

- Modelle: `DATA_DIR/models/` (`ggml-tiny.bin`, `ggml-base.bin`,
  `ggml-small.bin`). **Nicht sichern nötig** — jederzeit neu ladbar
  („Löschen“ in der Administration gibt den Platz frei).
- Arbeitsdateien: `DATA_DIR/transkription/` (Tonspur als WAV, je Lauf),
  werden nach jedem Lauf gelöscht; eine Stunde Aufnahme braucht dort
  vorübergehend rund 115 MB.
- Transkripte liegen in der Datenbank (Tabelle `Transcript`) und sind mit
  den üblichen Dumps gesichert ([sicherung.md](sicherung.md)).

## Netz

Der Server geht für die Transkription nur an zwei Stellen nach außen:

- **Modell laden** (nur auf Admin-Klick): `https://huggingface.co` und
  dessen CDN (`*.hf.co`), Speicher `ggerganov/whisper.cpp`, festgelegt auf
  einen Commit. Andere Ziele lehnt die App ab, auch als Weiterleitung.
- **KI-Endpunkt mit Transkription**, falls einem Ort zugewiesen
  ([whisper-endpunkt.md](whisper-endpunkt.md)).

## Variablen (alle optional)

| Variable | Standard | Wirkung |
|---|---|---|
| `WHISPER_CPP_BIN` | im Image `/opt/whisper/whisper-cli`, sonst `whisper-cli` | Pfad zu whisper.cpp |
| `FFMPEG_BIN` / `FFPROBE_BIN` | `ffmpeg` / `ffprobe` | Pfade zu ffmpeg und ffprobe |
| `TRANSCRIPTION_THREADS` | halbe Kernzahl | Threads für whisper.cpp und ffmpeg |
| `TRANSCRIPTION_CONCURRENCY` | `1` | gleichzeitige Transkriptionen (eigene Bahn im Worker) |
| `TRANSCRIPTION_MAX_HOURS` | `4` | längste Aufnahme |
| `TRANSCRIPTION_TIMEOUT_FACTOR` | `6` | Zeitlimit auf dem Server = Dauer × Faktor … |
| `TRANSCRIPTION_MIN_TIMEOUT_SECONDS` | `600` | … aber mindestens so lange |
| `TRANSCRIPTION_QUEUE_MAX` | `50` | offene Aufträge je Instanz |

## Fehlerbilder

| Meldung | Ursache | Abhilfe |
|---|---|---|
| „whisper.cpp ist auf diesem Server nicht verfügbar“ | Programm fehlt (z. B. lokale Entwicklung unter Windows) | `WHISPER_CPP_BIN` setzen oder einen Endpunkt nutzen |
| „Das Modell … ist noch nicht geladen“ | Modell nicht geladen oder gelöscht | **Modell laden** |
| „Prüfsumme stimmt nicht“ | Download unvollständig oder verändert | erneut laden; bleibt es, Netz/Proxy prüfen |
| „Zeitlimit überschritten“ | Aufnahme lang, CPU langsam | kleineres Modell, `TRANSCRIPTION_TIMEOUT_FACTOR` erhöhen |
| „Die Datei hat keine Tonspur“ | Video ohne Ton | — |
| „wartet auf den KI-Endpunkt“ | Rechner mit dem Endpunkt aus | läuft nach, sobald er antwortet; oder Weg „Endpunkt, sonst Server“ |
