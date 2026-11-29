/**
 * Kleiner Leser für Server-Sent Events (text/event-stream), wie ihn beide
 * Schnittstellen beim Streaming liefern. Rein, damit testbar: Stücke hinein,
 * vollständige Ereignisse heraus — auch wenn ein Ereignis über mehrere
 * Netzpakete verteilt ankommt.
 */
export type SseEvent = { event: string | null; data: string };

export class SseParser {
  private buffer = "";
  private event: string | null = null;
  private data: string[] = [];

  /** Nimmt ein Textstück an und liefert alle darin abgeschlossenen Ereignisse. */
  push(chunk: string): SseEvent[] {
    this.buffer += chunk;
    const out: SseEvent[] = [];
    let nl: number;
    while ((nl = this.buffer.search(/\r\n|\n|\r/)) >= 0) {
      const line = this.buffer.slice(0, nl);
      const sepLen = this.buffer.startsWith("\r\n", nl) ? 2 : 1;
      this.buffer = this.buffer.slice(nl + sepLen);
      this.line(line, out);
    }
    return out;
  }

  /** Rest am Ende des Datenstroms (ohne abschließende Leerzeile). */
  end(): SseEvent[] {
    const out: SseEvent[] = [];
    if (this.buffer) this.line(this.buffer, out);
    this.buffer = "";
    this.line("", out);
    return out;
  }

  private line(line: string, out: SseEvent[]): void {
    if (line === "") {
      if (this.data.length) out.push({ event: this.event, data: this.data.join("\n") });
      this.event = null;
      this.data = [];
      return;
    }
    if (line.startsWith(":")) return; // Kommentar / Lebenszeichen
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") this.event = value;
    else if (field === "data") this.data.push(value);
  }
}
