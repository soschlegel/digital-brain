import { createServer, request, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

import { describe, expect, it } from "vitest";

import { guardClientAbort, isClientAbort } from "@/lib/http-abort";

/**
 * Nachbau des Befunds aus dem E2E-Lauf: Der Rumpf wird gelesen, danach sind
 * die 'error'-Listener des Requests weg (wie nach Next.js' pipeline in einer
 * Server Action), die Antwort steht noch aus — und der Client trennt die
 * Verbindung. Ohne Schutz wäre das eine uncaughtException (Vitest meldete
 * sie als unbehandelten Fehler und ließe den Lauf scheitern).
 */
describe("Abbruch durch den Client", () => {
  it("wird abgefangen, auch wenn die Listener des Requests entfernt wurden", async () => {
    const logged: unknown[] = [];
    let serverReq: IncomingMessage | null = null;
    const bodyRead = Promise.withResolvers<void>();
    const aborted = Promise.withResolvers<unknown>();
    const server = createServer((req, res) => {
      guardClientAbort(req, res, (_m, err) => logged.push(err));
      serverReq = req;
      req.resume();
      req.on("end", () => {
        req.removeAllListeners("error");
        // Beobachter NACH dem Entfernen — bekommt den Fehler mit, ohne ihn zu „behandeln“
        // (der Schutz muss selbst wieder einen Listener setzen).
        res.once("close", () => setImmediate(() => aborted.resolve(req.listenerCount("error"))));
        bodyRead.resolve();
        // Antwort bleibt absichtlich offen (Next rendert noch).
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    const client = request({ host: "127.0.0.1", port, method: "POST", path: "/aktion", headers: { "content-length": "5" } });
    client.on("error", () => undefined);
    client.end("hallo");
    await bodyRead.promise;
    client.destroy();
    expect(await aborted.promise).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 50));
    expect(serverReq!.destroyed).toBe(true);
    expect(logged).toEqual([]);
    server.close();
  });

  it("erkennt Abbrüche, andere Fehler werden protokolliert", () => {
    expect(isClientAbort(Object.assign(new Error("aborted"), { code: "ECONNRESET" }))).toBe(true);
    expect(isClientAbort(new Error("aborted"))).toBe(true);
    expect(isClientAbort(new Error("kaputt"))).toBe(false);
    expect(isClientAbort(null)).toBe(false);
  });
});
