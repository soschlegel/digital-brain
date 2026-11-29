/**
 * „Hat sich der Text wesentlich geändert?“ — fürs Entprellen der
 * Zusammenfassungen. Wer eine Notiz oft speichert (automatisches Speichern),
 * soll nicht für jeden Tippfehler eine neue Auswertung auslösen.
 *
 * Verfahren: SHA-256 des normalisierten Textes (exakt gleich?) und ein
 * 64-Bit-SimHash über Wort-Dreiergruppen (ähnlich?). Wesentlich geändert ist
 * ein Text, wenn er nicht gleich ist UND (der SimHash um mehr als
 * `SIMHASH_THRESHOLD` Bits abweicht ODER die Länge um mehr als 15 % bzw.
 * 400 Zeichen). Rein, getestet in tests/llm/fingerprint.test.ts.
 */
import { createHash } from "node:crypto";

export const SIMHASH_THRESHOLD = 6;

export function normalizeForHash(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

export function textHash(text: string): string {
  return createHash("sha256").update(normalizeForHash(text)).digest("hex");
}

/**
 * Höchstens so viele Zeichen gehen in den SimHash — er dient nur dem
 * Entprellen, und sehr lange Texte (große PDFs) sollen den Worker nicht
 * blockieren (Issue #60). Die Länge und der exakte Hash nutzen den ganzen Text.
 */
export const SIMHASH_MAX_CHARS = 60_000;

/** 64-Bit-SimHash als 16 Hex-Zeichen (zwei 32-Bit-Hälften, ohne BigInt). */
export function simHash(text: string): string {
  const words = normalizeForHash(text).slice(0, SIMHASH_MAX_CHARS).match(/[\p{L}\p{N}]+/gu) ?? [];
  const weights = new Array<number>(64).fill(0);
  const grams = words.length < 3 ? [words.join(" ")] : words.slice(0, -2).map((_, i) => `${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  for (const g of grams) {
    const d = createHash("sha1").update(g).digest();
    const hi = d.readUInt32BE(0);
    const lo = d.readUInt32BE(4);
    for (let b = 0; b < 32; b++) {
      weights[b] += (lo >>> b) & 1 ? 1 : -1;
      weights[b + 32] += (hi >>> b) & 1 ? 1 : -1;
    }
  }
  let hi = 0;
  let lo = 0;
  for (let b = 0; b < 32; b++) {
    if (weights[b] > 0) lo |= 1 << b;
    if (weights[b + 32] > 0) hi |= 1 << b;
  }
  return (hi >>> 0).toString(16).padStart(8, "0") + (lo >>> 0).toString(16).padStart(8, "0");
}

export function hammingDistance(a: string, b: string): number {
  let n = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    let x = parseInt(a[i] ?? "0", 16) ^ parseInt(b[i] ?? "0", 16);
    while (x) {
      n += x & 1;
      x >>= 1;
    }
  }
  return n;
}

export type TextPrint = { hash: string; fingerprint: string; chars: number };

export function printOf(text: string): TextPrint {
  return { hash: textHash(text), fingerprint: simHash(text), chars: normalizeForHash(text).length };
}

/** Wesentlich anders als der Stand, aus dem die vorhandene Kurzfassung entstand? */
export function changedSignificantly(before: TextPrint | null, now: TextPrint): boolean {
  if (!before) return true;
  if (before.hash === now.hash) return false;
  const lengthDelta = Math.abs(now.chars - before.chars);
  if (lengthDelta > 400 || lengthDelta > before.chars * 0.15) return true;
  return hammingDistance(before.fingerprint, now.fingerprint) > SIMHASH_THRESHOLD;
}
