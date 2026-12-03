/**
 * Schlanker XML-Leser für die Metadaten von abapGit (`*.xml` im Repo).
 *
 * Warum kein Paket: Die Dateien sind einfach (Elemente, Text, ein paar
 * Attribute), wir brauchen nur lesend ein paar Werte. Ein eigener Leser
 * kennt bewusst KEINE Dokumenttypen und KEINE eigenen Entitäten — ein
 * `<!DOCTYPE`/`<!ENTITY` wird abgelehnt (kein XXE, keine Entitäten-Bombe);
 * aufgelöst werden nur die fünf vordefinierten Entitäten und
 * Zeichenreferenzen. Größe und Verschachtelung sind begrenzt.
 */

export type XmlElement = {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Zusammengefügter Text direkt in diesem Element (ohne Kinder). */
  text: string;
};

export const XML_MAX_BYTES = 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_ELEMENTS = 50_000;

export class XmlError extends Error {}

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,4});/g, (whole, ref: string) => {
    if (ref.startsWith("#x") || ref.startsWith("#")) {
      const code = ref.startsWith("#x") ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
    }
    return NAMED[ref] ?? whole;
  });
}

const NAME = /^[A-Za-z_:][A-Za-z0-9_:.\-]*/;

/** Liest ein XML-Dokument in einen einfachen Baum; wirft `XmlError` bei Fehlern oder Grenzen. */
export function parseXml(input: string, opts: { maxBytes?: number } = {}): XmlElement {
  if (input.length > (opts.maxBytes ?? XML_MAX_BYTES)) throw new XmlError("XML ist zu groß.");
  const src = input.replace(/^﻿/, "");
  const root: XmlElement = { name: "#document", attrs: {}, children: [], text: "" };
  const stack: XmlElement[] = [root];
  let count = 0;
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    const top = stack[stack.length - 1];
    if (lt < 0) {
      top.text += decodeEntities(src.slice(i));
      break;
    }
    if (lt > i) top.text += decodeEntities(src.slice(i, lt));
    if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2);
      if (end < 0) throw new XmlError("Unvollständige Verarbeitungsanweisung.");
      i = end + 2;
    } else if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      if (end < 0) throw new XmlError("Unvollständiger Kommentar.");
      i = end + 3;
    } else if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9);
      if (end < 0) throw new XmlError("Unvollständiger CDATA-Abschnitt.");
      top.text += src.slice(lt + 9, end);
      i = end + 3;
    } else if (src.startsWith("<!", lt)) {
      // DOCTYPE, ENTITY & Co.: nie auswerten.
      throw new XmlError("Dokumenttypen und Entitäten werden nicht unterstützt.");
    } else if (src.startsWith("</", lt)) {
      const end = src.indexOf(">", lt + 2);
      if (end < 0) throw new XmlError("Unvollständiges End-Tag.");
      const name = src.slice(lt + 2, end).trim();
      if (stack.length < 2 || top.name !== name) throw new XmlError(`Unerwartetes End-Tag </${name}>.`);
      stack.pop();
      i = end + 1;
    } else {
      const m = NAME.exec(src.slice(lt + 1, lt + 201));
      if (!m) throw new XmlError("Ungültiger Elementname.");
      const el: XmlElement = { name: m[0], attrs: {}, children: [], text: "" };
      let j = lt + 1 + m[0].length;
      let selfClosing = false;
      for (;;) {
        while (j < src.length && /\s/.test(src[j])) j++;
        if (j >= src.length) throw new XmlError("Unvollständiges Tag.");
        if (src[j] === ">") {
          j++;
          break;
        }
        if (src.startsWith("/>", j)) {
          selfClosing = true;
          j += 2;
          break;
        }
        const an = NAME.exec(src.slice(j, j + 200));
        if (!an) throw new XmlError("Ungültiges Attribut.");
        j += an[0].length;
        while (/\s/.test(src[j] ?? "")) j++;
        if (src[j] !== "=") throw new XmlError("Attribut ohne Wert.");
        j++;
        while (/\s/.test(src[j] ?? "")) j++;
        const q = src[j];
        if (q !== '"' && q !== "'") throw new XmlError("Attributwert ohne Anführungszeichen.");
        const close = src.indexOf(q, j + 1);
        if (close < 0) throw new XmlError("Unvollständiger Attributwert.");
        el.attrs[an[0]] = decodeEntities(src.slice(j + 1, close));
        j = close + 1;
      }
      if (++count > MAX_ELEMENTS) throw new XmlError("XML hat zu viele Elemente.");
      top.children.push(el);
      if (!selfClosing) {
        if (stack.length > MAX_DEPTH) throw new XmlError("XML ist zu tief verschachtelt.");
        stack.push(el);
      }
      i = j;
    }
  }
  if (stack.length !== 1) throw new XmlError("XML ist unvollständig.");
  return root;
}

/** Erstes Kind mit diesem Namen (ohne Namensraum-Präfix verglichen, wenn der Name keinen hat). */
export function child(el: XmlElement | null | undefined, name: string): XmlElement | null {
  if (!el) return null;
  return el.children.find((c) => c.name === name || (!name.includes(":") && c.name.endsWith(`:${name}`))) ?? null;
}

export function children(el: XmlElement | null | undefined, name: string): XmlElement[] {
  if (!el) return [];
  return el.children.filter((c) => c.name === name);
}

/** Text eines Kind-Elements (getrimmt) oder "". */
export function childText(el: XmlElement | null | undefined, name: string): string {
  return child(el, name)?.text.trim() ?? "";
}

/** Tiefensuche nach dem ersten Element mit einem der Namen. */
export function findFirst(el: XmlElement | null | undefined, names: readonly string[]): XmlElement | null {
  if (!el) return null;
  for (const c of el.children) {
    if (names.includes(c.name)) return c;
    const deeper = findFirst(c, names);
    if (deeper) return deeper;
  }
  return null;
}
