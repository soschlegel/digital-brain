/**
 * Prüfung der Quell-Adressen von Spiegeln (SSRF-Schutz).
 *
 * - Nur `https://`, ohne Zugangsdaten in der URL, ohne Fragment.
 * - Der Host wird aufgelöst; JEDE Adresse muss öffentlich sein (keine
 *   privaten, Loopback-, Link-Local-, CGNAT-, Multicast-, Dokumentations-
 *   oder reservierten Bereiche, auch nicht als IPv4-in-IPv6).
 * - Der Abruf nutzt genau die geprüften Adressen (`http.curloptResolve`),
 *   damit ein zweites DNS-Ergebnis (DNS-Rebinding) nicht greift, und folgt
 *   keinen Weiterleitungen (`http.followRedirects=false`).
 *
 * Ausnahme NUR für die E2E-Tests: `GIT_MIRROR_ALLOW_LOCAL=e2e-only` UND eine
 * Datenbank, deren Name auf `_e2e`/`_test` endet (wie beim Dev-Login). Dann
 * sind auch `file://`-Quellen und interne Adressen erlaubt. Im Produktivstack
 * ist die Variable nicht gesetzt und die Datenbank heißt anders — ohne
 * Wirkung.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { isTestDatabase } from "@/lib/auth/dev-login";
import { ValidationError } from "@/lib/errors";

export const MAX_MIRROR_URL_LENGTH = 2000;

export function mirrorAllowsLocal(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.GIT_MIRROR_ALLOW_LOCAL === "e2e-only" && isTestDatabase(env.DATABASE_URL);
}

/** Syntaktische Prüfung der Quelle (Spiegel) bzw. des Ziels (Push-Ziel); liefert die normalisierte URL. */
export function parseMirrorUrl(raw: string, opts: { allowLocal?: boolean; role?: UrlRole } = {}): URL {
  const t = urlTexts(opts.role);
  const text = raw.trim();
  if (!text || text.length > MAX_MIRROR_URL_LENGTH) throw new ValidationError(`${t.url} fehlt oder ist zu lang.`);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ValidationError(`${t.url} ist ungültig.`);
  }
  if (opts.allowLocal && url.protocol === "file:") return url;
  if (url.protocol !== "https:") throw new ValidationError(`Nur https://-Adressen sind als ${t.noun} erlaubt.`);
  if (url.username || url.password) throw new ValidationError("Zugangsdaten nicht in die URL schreiben — dafür gibt es das Token-Feld.");
  if (url.hash) throw new ValidationError(`${t.url} darf kein #Fragment enthalten.`);
  if (!url.hostname) throw new ValidationError(`${t.url} ohne Host.`);
  if (!opts.allowLocal) {
    const host = bareHost(url.hostname);
    if (isIP(host) && !isPublicAddress(host)) throw new ValidationError(`Interne Adressen sind als ${t.noun} nicht erlaubt.`);
    if (/^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa)$/i.test(host)) {
      throw new ValidationError(`Interne Adressen sind als ${t.noun} nicht erlaubt.`);
    }
  }
  return url;
}

/** Wofür die Adresse steht — nur für verständliche Meldungen (Spiegel: Quelle, Push-Ziel: Ziel). */
export type UrlRole = "source" | "target";

function urlTexts(role: UrlRole = "source"): { url: string; noun: string } {
  return role === "target" ? { url: "Ziel-URL", noun: "Ziel" } : { url: "Quell-URL", noun: "Quelle" };
}

function bareHost(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

// ---------------------------------------------------------------------------
// Adressbereiche
// ---------------------------------------------------------------------------

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

const V4_BLOCKED: Array<[string, number]> = [
  ["0.0.0.0", 8], // „dieses Netz“
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // Link-Local (u. a. Cloud-Metadaten)
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // Multicast
  ["240.0.0.0", 4], // reserviert, Broadcast
];

function v4Public(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return false;
  for (const [base, bits] of V4_BLOCKED) {
    const b = ipv4ToInt(base)!;
    const size = 2 ** (32 - bits);
    if (n >= b && n < b + size) return false;
  }
  return true;
}

/** IPv6 → 8 Gruppen (Zahlen); null bei Unsinn. Eingebettetes IPv4 am Ende wird umgerechnet. */
function expandV6(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (v4) {
    const n = ipv4ToInt(v4[1]);
    if (n === null) return null;
    s = `${s.slice(0, -v4[1].length)}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some((x) => Number.isNaN(x)) ? null : nums;
}

function v6Public(ip: string): boolean {
  const g = expandV6(ip);
  if (!g) return false;
  const embedded4 = () => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  if (g.every((x) => x === 0)) return false; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return false; // ::1
  // IPv4-mapped (::ffff:a.b.c.d) und IPv4-kompatibel (::a.b.c.d)
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return v4Public(embedded4());
  // NAT64 (64:ff9b::/96) → eingebettete IPv4 prüfen
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4Public(embedded4());
  if ((g[0] & 0xfe00) === 0xfc00) return false; // fc00::/7 Unique Local
  if ((g[0] & 0xffc0) === 0xfe80) return false; // fe80::/10 Link-Local
  if ((g[0] & 0xffc0) === 0xfec0) return false; // fec0::/10 Site-Local (veraltet)
  if ((g[0] & 0xff00) === 0xff00) return false; // Multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // Dokumentation
  if (g[0] === 0x2002) return v4Public(`${g[1] >> 8}.${g[1] & 255}.${g[2] >> 8}.${g[2] & 255}`); // 6to4
  if (g[0] === 0x0100 && g.slice(1, 4).every((x) => x === 0)) return false; // Discard-Only
  return true;
}

/** Ist die Adresse öffentlich erreichbar (nicht intern/reserviert)? */
export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return v4Public(ip);
  if (v === 6) return v6Public(ip);
  return false;
}

export type LookupFn = (host: string) => Promise<Array<{ address: string; family: number }>>;

const defaultLookup: LookupFn = (host) => lookup(host, { all: true, verbatim: true });

/**
 * Löst den Host auf und prüft alle Adressen. Liefert sie für
 * `http.curloptResolve` (damit git genau diese Adressen nutzt).
 */
export async function resolvePublicAddresses(hostname: string, lookupFn: LookupFn = defaultLookup, role: UrlRole = "source"): Promise<string[]> {
  const host = bareHost(hostname);
  let addrs: Array<{ address: string }>;
  if (isIP(host)) addrs = [{ address: host }];
  else {
    try {
      addrs = await lookupFn(host);
    } catch {
      throw new ValidationError(`Host ${host} lässt sich nicht auflösen.`);
    }
  }
  if (addrs.length === 0) throw new ValidationError(`Host ${host} lässt sich nicht auflösen.`);
  for (const a of addrs) {
    if (!isPublicAddress(a.address)) throw new ValidationError(`${role === "target" ? "Das Ziel" : "Die Quelle"} zeigt auf eine interne Adresse — nicht erlaubt.`);
  }
  return [...new Set(addrs.map((a) => a.address))];
}

/** Eintrag für `http.curloptResolve`: `host:port:addr[,addr]` (IPv6 in Klammern). */
export function curlResolveEntry(url: URL, addresses: readonly string[]): string {
  const port = url.port || "443";
  return `${bareHost(url.hostname)}:${port}:${addresses.map((a) => (isIP(a) === 6 ? `[${a}]` : a)).join(",")}`;
}

/**
 * Entfernt Geheimnisse aus Meldungen (Token im Klartext und als
 * Basic-Base64, Authorization-Header, Zugangsdaten in URLs).
 */
export function redactSecrets(text: string, secrets: ReadonlyArray<string | null | undefined>): string {
  let out = text;
  for (const s of secrets) {
    if (!s || s.length < 4) continue;
    out = out.split(s).join("***");
  }
  out = out.replace(/(authorization:\s*)(basic|bearer)\s+\S+/gi, "$1$2 ***");
  out = out.replace(/(https?:\/\/)[^/@\s]+@/gi, "$1***@");
  return out;
}
