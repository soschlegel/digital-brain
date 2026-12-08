/**
 * Ziel der IMAP-Verbindung prüfen (SSRF-Schutz). Der Server ist eine
 * Nutzereingabe — ohne Prüfung ließe sich die Instanz als Sprungbrett ins
 * interne Netz (Datenbank, Router, Cloud-Metadaten) oder zum Durchprobieren
 * fremder Dienste benutzen. Deshalb:
 *
 *  - Host: nur ein Name oder eine IP, kein Schema, kein Pfad, keine
 *    Zugangsdaten, kein Port im Feld; IDN als Punycode.
 *  - Ports: nur 993 (TLS von Anfang an) und 143 (STARTTLS ist Pflicht — nie
 *    eine Anmeldung im Klartext). Andere Ports zeigen selten auf IMAP.
 *  - Auflösung über `resolvePublicHost` (dieselbe Prüfung wie der
 *    Link-Abruf): JEDE Adresse muss öffentlich sein; interne Namen sind
 *    gesperrt. Verbunden wird danach mit GENAU der geprüften Adresse
 *    (kein zweites DNS → kein DNS-Rebinding), das Zertifikat wird trotzdem
 *    gegen den Hostnamen geprüft (SNI = Hostname).
 *
 * Ausnahme NUR für Tests: `MAIL_IMAP_TEST_ORIGIN=127.0.0.1:<port>` gibt
 * genau diesen Schein-Server frei (TLS mit dem Zertifikat aus
 * `MAIL_IMAP_TEST_CA`, PEM) — wirksam nur mit einer Datenbank, deren Name auf
 * `_e2e`/`_test` endet (wie `BOOKMARK_FETCH_TEST_ORIGIN`).
 */
import { isIP } from "node:net";

import { isTestDatabase } from "@/lib/auth/dev-login";
import { PageFetchError, resolvePublicHost } from "@/lib/bookmarks/fetch-http";
import type { LookupFn } from "@/lib/git/mirror-url";

import { MailError } from "./errors";

export type TlsMode = "implicit" | "starttls";

/** Erlaubte Ports und ihre TLS-Art. */
export const IMAP_PORTS: Readonly<Record<number, TlsMode>> = { 993: "implicit", 143: "starttls" };
export const DEFAULT_IMAP_PORT = 993;
export const IMAP_HOST_MAX = 253;

export type MailTestOverride = { host: string; port: number; ca: string | null };

/** Test-Ausnahme aus der Umgebung — nur mit Test-Datenbank und nur 127.0.0.1 mit Port. */
export function mailTestOverride(env: Record<string, string | undefined> = process.env): MailTestOverride | null {
  const raw = env.MAIL_IMAP_TEST_ORIGIN?.trim();
  if (!raw || !isTestDatabase(env.DATABASE_URL)) return null;
  const m = /^127\.0\.0\.1:(\d{2,5})$/.exec(raw);
  if (!m) return null;
  const port = Number(m[1]);
  if (port < 1 || port > 65535) return null;
  const ca = env.MAIL_IMAP_TEST_CA?.includes("BEGIN CERTIFICATE") ? env.MAIL_IMAP_TEST_CA : null;
  return { host: "127.0.0.1", port, ca };
}

/**
 * Normalisiert die Eingabe „Server“: klein, ohne Leerraum und abschließenden
 * Punkt, IDN als Punycode. Wirft `MailError("blocked")` bei allem, was kein
 * reiner Hostname bzw. keine IP ist.
 */
export function normalizeImapHost(raw: string): string {
  const input = raw.trim();
  if (!input || input.length > IMAP_HOST_MAX) throw new MailError("blocked", "Bitte den Namen des IMAP-Servers angeben (z. B. imap.example.org).");
  // Nur Zeichen, die in Hostnamen bzw. IPv6-Literalen vorkommen; alles andere
  // (Schema, Pfad, @, Leerzeichen, Port-Angaben mit „:“ bei Namen) fällt durch.
  if (/[\s/@?#\\]/.test(input) || /^[a-z][a-z0-9+.-]*:\/\//i.test(input)) {
    throw new MailError("blocked", "Nur den Servernamen eintragen — ohne https://, Pfad oder Port (z. B. imap.example.org).");
  }
  const bare = input.replace(/^\[(.*)\]$/, "$1");
  if (isIP(bare)) return bare.toLowerCase();
  if (input.includes(":")) throw new MailError("blocked", "Den Port bitte im eigenen Feld angeben.");
  let host: string;
  try {
    host = new URL(`https://${input}/`).hostname;
  } catch {
    throw new MailError("blocked", "Der Servername ist ungültig.");
  }
  host = host.replace(/\.$/, "").toLowerCase();
  if (!host || host.length > IMAP_HOST_MAX || !/^[a-z0-9.-]+$/.test(host)) throw new MailError("blocked", "Der Servername ist ungültig.");
  return host;
}

/** TLS-Art des Ports (oder null = nicht erlaubt). Der Test-Server spricht TLS von Anfang an. */
export function tlsModeFor(host: string, port: number, override: MailTestOverride | null = mailTestOverride()): TlsMode | null {
  if (override && host === override.host && port === override.port) return "implicit";
  return IMAP_PORTS[port] ?? null;
}

export type ImapTarget = {
  /** Hostname wie eingegeben (normalisiert) — für SNI und die Prüfung des Zertifikats. */
  host: string;
  port: number;
  /** Geprüfte Adresse, mit der verbunden wird (kein zweites DNS). */
  address: string;
  /** SNI/Zertifikatsname; fehlt bei IP-Literalen (Zertifikat dann gegen die IP). */
  servername?: string;
  tlsMode: TlsMode;
  /** Nur Test-Ausnahme: vertrauenswürdiges Zertifikat des Schein-Servers. */
  ca?: string;
};

/**
 * Prüft Host und Port und löst den Host auf. Wirft `MailError`
 * (`blocked`: Adresse/Port nicht erlaubt, `dns`: nicht auflösbar).
 */
export async function resolveImapTarget(
  input: { host: string; port: number },
  opts: { lookup?: LookupFn; override?: MailTestOverride | null } = {},
): Promise<ImapTarget> {
  const host = normalizeImapHost(input.host);
  const override = opts.override === undefined ? mailTestOverride() : opts.override;
  const tlsMode = tlsModeFor(host, input.port, override);
  if (!tlsMode) throw new MailError("blocked", "Nur die IMAP-Ports 993 (TLS) und 143 (STARTTLS) sind erlaubt.");
  if (override && host === override.host && input.port === override.port) {
    return { host, port: input.port, address: host, tlsMode, ...(override.ca ? { ca: override.ca } : {}) };
  }
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await resolvePublicHost(host, opts.lookup);
  } catch (err) {
    if (err instanceof PageFetchError) {
      if (err.kind === "blocked") throw new MailError("blocked", "Dieser Server ist nicht erlaubt: Er liegt im internen Netz (oder der Name ist ein interner Name).");
      throw new MailError("dns", `Der Server ${host} lässt sich nicht finden. Stimmt der Name?`);
    }
    throw err;
  }
  // IPv4 zuerst: Viele Heimnetze haben kein funktionierendes IPv6 nach außen.
  const pick = addresses.find((a) => a.family === 4) ?? addresses[0];
  return { host, port: input.port, address: pick.address, ...(isIP(host) ? {} : { servername: host }), tlsMode };
}
