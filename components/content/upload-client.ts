/** Hochladen aus dem Browser (PUT als Datenstrom mit Fortschritt) — gemeinsam für Dateiliste und Notiz-Editor. */

/** Fehler eines Uploads mit HTTP-Status (0 = Netzwerk). */
export class UploadError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Lädt eine Datei per PUT als Datenstrom hoch und meldet den Fortschritt; liefert die JSON-Antwort. */
export function putFile(url: string, file: File, onProgress: (loaded: number) => void): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          return resolve(JSON.parse(xhr.responseText));
        } catch {
          return resolve(null);
        }
      }
      let msg = `Fehler ${xhr.status}`;
      try {
        msg = (JSON.parse(xhr.responseText) as { error?: string }).error ?? msg;
      } catch {
        // keine JSON-Antwort
      }
      reject(new UploadError(msg, xhr.status));
    };
    xhr.onerror = () => reject(new UploadError("Netzwerkfehler", 0));
    xhr.send(file);
  });
}

export function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
