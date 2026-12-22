import { describe, expect, it } from "vitest";

import { chooseBookmarkTitle, cleanTitleText, cutAtWord, descriptionRepeatsTitle, isGenericTitle, readableUrlTitle, textLead } from "@/lib/bookmarks/title";
import { normalizeBookmarkUrl } from "@/lib/bookmarks/url";

// Adressen wie nach dem Speichern (normalisiert, Umlaute prozentkodiert).
const u = (s: string) => normalizeBookmarkUrl(s);

const REDDIT = u("https://www.reddit.com/r/Kochen/comments/1abc2de/sauerteig_anfängerfragen/?share_id=Xy12AbC&utm_content=2&utm_medium=android_app&utm_source=share");
const REDDIT_SHORT = u("https://www.reddit.com/r/Kochen/s/AbCdEf1234");
const TIKTOK = u("https://www.tiktok.com/@kuechenzauber/video/7312345678901234567?is_from_webapp=1&sender_device=pc");
const TIKTOK_SHORT = u("https://vm.tiktok.com/ZGeAbC123/");
const YOUTUBE = u("https://youtu.be/dQw4w9WgXcQ?si=abcDEF123");
const NEWS = u("https://www.spiegel.de/wissenschaft/medizin/sauerteig-warum-brot-laenger-frisch-bleibt-a-1f2e3d4c-5b6a-7980-1234-56789abcdef0");

describe("Titelwahl: lesbarer Titel aus der Adresse", () => {
  it("Reddit-Beitrag: Unterforum und Slug, ohne Kennung und Tracking", () => {
    expect(readableUrlTitle(REDDIT)).toBe("reddit.com · r/Kochen · Sauerteig anfängerfragen");
  });
  it("Reddit-Kurzlink ohne Slug: nur das Unterforum", () => {
    expect(readableUrlTitle(REDDIT_SHORT)).toBe("reddit.com · r/Kochen");
  });
  it("TikTok-Video: Konto ohne Video-Kennung", () => {
    expect(readableUrlTitle(TIKTOK)).toBe("tiktok.com · @kuechenzauber");
    expect(readableUrlTitle(TIKTOK_SHORT)).toBe("tiktok.com");
  });
  it("Zeitungsartikel: Rubrik und Slug, Kennung am Ende weg", () => {
    expect(readableUrlTitle(NEWS)).toBe("spiegel.de · Wissenschaft · Sauerteig warum brot laenger frisch bleibt");
  });
  it("nackte Domain und Dateiendungen", () => {
    expect(readableUrlTitle(u("https://www.example.org/"))).toBe("example.org");
    expect(readableUrlTitle(u("https://example.org/ratgeber/garten-tipps.html"))).toBe("example.org · Ratgeber · Garten tipps");
  });
  it("Umlaute und Prozentkodierung werden lesbar, kaputte Kodierung bricht nicht", () => {
    expect(readableUrlTitle(u("https://example.org/r%C3%BCckenschmerzen-%C3%BCbungen"))).toBe("example.org · Rückenschmerzen übungen");
    expect(readableUrlTitle("https://example.org/a%E0%A4%A/kaputt")).toContain("example.org");
  });
  it("bleibt in der Länge begrenzt", () => {
    const t = readableUrlTitle(u(`https://example.org/${"sehr-langer-pfad-".repeat(30)}ende`));
    expect(t.length).toBeLessThanOrEqual(200);
    expect(t.endsWith("…")).toBe(true);
  });
});

describe("Titelwahl: nichtssagende Titel", () => {
  it("erkennt Markennamen, Werbesprüche und Platzhalter", () => {
    expect(isGenericTitle("Reddit - Dive into anything", REDDIT)).toBe(true);
    expect(isGenericTitle("TikTok - Make Your Day", TIKTOK)).toBe(true);
    expect(isGenericTitle("Reddit", REDDIT)).toBe(true);
    expect(isGenericTitle("YouTube", YOUTUBE)).toBe(true);
    expect(isGenericTitle("Just a moment...", NEWS)).toBe(true);
    expect(isGenericTitle("", REDDIT)).toBe(true);
    expect(isGenericTitle(REDDIT, REDDIT)).toBe(true);
    expect(isGenericTitle("reddit.com", REDDIT)).toBe(true);
    // Seitenname laut og:site_name, auch wenn er nicht dem Host entspricht
    expect(isGenericTitle("Küchenpost", u("https://kp.example.net/rezepte/brot"), "Küchenpost")).toBe(true);
    // Unbekannte Marke + kurzer Spruch
    expect(isGenericTitle("Flickwerk - Ideen für jeden Tag", u("https://www.flickwerk.example/p/12345"))).toBe(true);
  });
  it("lässt echte Titel stehen", () => {
    expect(isGenericTitle("Sauerteig Anfängerfragen : r/Kochen", REDDIT)).toBe(false);
    expect(isGenericTitle("Warum Sauerteigbrot länger frisch bleibt - DER SPIEGEL", NEWS)).toBe(false);
    // Marke vorn, aber der Rest steht im Pfad (z. B. GitHub-Repos)
    expect(isGenericTitle("GitHub - beispiel/brotbuch: Rezepte", u("https://github.com/beispiel/brotbuch"))).toBe(false);
    // Startseiten dürfen ihren Namen tragen
    expect(isGenericTitle("Example Domain", u("https://example.org/"))).toBe(false);
    expect(isGenericTitle("TikTok - Make Your Day", u("https://www.tiktok.com/"))).toBe(true); // bekannter Platzhalter bleibt einer
    expect(isGenericTitle("Flickwerk", u("https://www.flickwerk.example/"))).toBe(false);
  });
});

describe("Titelwahl: Reihenfolge der Kandidaten", () => {
  it("Reddit vom Handy ohne Abruf: App schickt nur ihren Namen → Adresse mit Thema", () => {
    expect(chooseBookmarkTitle({ url: REDDIT, sharedTitle: "Reddit", sharedText: "" })).toEqual({
      title: "reddit.com · r/Kochen · Sauerteig anfängerfragen",
      source: "url",
    });
  });
  it("Reddit mit Abruf: echter og:title gewinnt", () => {
    expect(chooseBookmarkTitle({ url: REDDIT, pageTitle: "Sauerteig Anfängerfragen", siteName: "Reddit", sharedTitle: "Reddit" }).title).toBe("Sauerteig Anfängerfragen");
  });
  it("Reddit mit Abruf, aber nur generischer Seitentitel: Beitragstitel aus dem Teilen, Seitenname davor", () => {
    expect(
      chooseBookmarkTitle({ url: REDDIT, pageTitle: "Reddit - Dive into anything", sharedTitle: "Mein Sauerteig wird nicht sauer – was tun?" }),
    ).toEqual({ title: "Reddit: Mein Sauerteig wird nicht sauer – was tun?", source: "shared" });
  });
  it("TikTok: generischer Titel → Anfang des mitgeteilten Texts mit Marke", () => {
    const r = chooseBookmarkTitle({
      url: TIKTOK_SHORT,
      pageTitle: "TikTok - Make Your Day",
      sharedText: "Brot backen ohne Kneten 🍞 #backen #sauerteig",
    });
    expect(r).toEqual({ title: "TikTok: Brot backen ohne Kneten 🍞 #backen #sauerteig", source: "text" });
  });
  it("TikTok ohne Abruf und ohne Text: Adresse", () => {
    expect(chooseBookmarkTitle({ url: TIKTOK, sharedTitle: "", sharedText: "" }).title).toBe("tiktok.com · @kuechenzauber");
  });
  it("YouTube mit Titel aus der App", () => {
    expect(chooseBookmarkTitle({ url: YOUTUBE, sharedTitle: "Sauerteig ansetzen in 5 Minuten" }).title).toBe("Sauerteig ansetzen in 5 Minuten");
    expect(chooseBookmarkTitle({ url: YOUTUBE, sharedTitle: "YouTube" }).title).toBe("youtu.be");
  });
  it("Zeitungsartikel: Seitentitel bleibt vollständig", () => {
    expect(chooseBookmarkTitle({ url: NEWS, pageTitle: "Warum Sauerteigbrot länger frisch bleibt", siteName: "DER SPIEGEL" }).title).toBe(
      "Warum Sauerteigbrot länger frisch bleibt",
    );
  });
  it("Text ohne Inhalt (nur Adresse, Satzzeichen, Hashtag-Zeichen) zählt nicht", () => {
    expect(chooseBookmarkTitle({ url: REDDIT, sharedText: `${REDDIT}\n—` }).source).toBe("url");
    expect(chooseBookmarkTitle({ url: REDDIT, sharedText: "# >" }).source).toBe("url");
  });
  it("Marke nicht doppelt, wenn sie schon im Text steht", () => {
    expect(chooseBookmarkTitle({ url: TIKTOK, pageTitle: "TikTok - Make Your Day", sharedText: "Schau dir dieses TikTok an: Brot" }).title).toBe(
      "Schau dir dieses TikTok an: Brot",
    );
  });
});

describe("Titelwahl: Text und Sicherheit", () => {
  it("sehr langer Text wird an einer Wortgrenze gekürzt", () => {
    const long = "Dieses Rezept für ein knuspriges Roggenmischbrot mit Sauerteig gelingt auch Anfängern ohne viel Erfahrung und ohne teure Geräte";
    const lead = textLead(long)!;
    expect(lead.length).toBeLessThanOrEqual(90);
    expect(lead.endsWith("…")).toBe(true);
    expect(long.startsWith(lead.slice(0, -1))).toBe(true);
    expect(lead.slice(0, -1).endsWith(" ")).toBe(false);
  });
  it("nimmt die erste Zeile mit Inhalt und lässt Adressen weg", () => {
    expect(textLead("https://example.org/x\n\nGuter Artikel über Kompost\nzweite Zeile")).toBe("Guter Artikel über Kompost");
  });
  it("entfernt Steuer- und Richtungszeichen, fasst Leerraum zusammen", () => {
    expect(cleanTitleText("Böse\u0000\u202eTitel\u200b  mit\tTab\n")).toBe("Böse Titel mit Tab");
    const r = chooseBookmarkTitle({ url: REDDIT, sharedTitle: "Titel\u0007 mit\u202e Steuerzeichen" });
    expect(r.title).toBe("Titel mit Steuerzeichen");
  });
  it("begrenzt fremde Titel auf 200 Zeichen", () => {
    const r = chooseBookmarkTitle({ url: NEWS, pageTitle: "Wort ".repeat(100) });
    expect(r.title.length).toBeLessThanOrEqual(200);
    expect(cutAtWord("abc", 10)).toBe("abc");
    expect(cutAtWord("x".repeat(50), 10)).toBe(`${"x".repeat(9)}…`);
  });
});

describe("Titelwahl: Beschreibung, die nur den Titel wiederholt (Anzeige)", () => {
  it("Titel aus dem Text, Seite nicht abrufbar: gleicher Satz gilt als Wiederholung", () => {
    const text = "Brot backen ohne Kneten";
    const { title, source } = chooseBookmarkTitle({ url: TIKTOK_SHORT, sharedText: text });
    expect(source).toBe("text");
    expect(descriptionRepeatsTitle(text, title)).toBe(true);
  });
  it("Adresse im Text, Satzzeichen, Groß-/Kleinschreibung und Vorsatz „TikTok: …“ zählen nicht", () => {
    expect(descriptionRepeatsTitle("Brot backen ohne Kneten! https://vm.tiktok.com/ZGeAbC123/", "TikTok: Brot backen ohne Kneten")).toBe(true);
    expect(descriptionRepeatsTitle("  brot BACKEN ohne kneten ", "Brot backen ohne Kneten")).toBe(true);
  });
  it("längerer Text als der gekürzte Titel bleibt sichtbar (kein Informationsverlust)", () => {
    const text = `Sauerteig ${"ansetzen und füttern ".repeat(8)}Ende`;
    const { title } = chooseBookmarkTitle({ url: TIKTOK_SHORT, sharedText: text });
    expect(title.endsWith("…")).toBe(true);
    expect(descriptionRepeatsTitle(text, title)).toBe(false);
    expect(descriptionRepeatsTitle("Erste Zeile\nZweite Zeile mit mehr", "Erste Zeile")).toBe(false);
  });
  it("leere Beschreibung oder nur die Adresse: keine Wiederholung", () => {
    expect(descriptionRepeatsTitle("", "Titel")).toBe(false);
    expect(descriptionRepeatsTitle(null, "Titel")).toBe(false);
    expect(descriptionRepeatsTitle("https://example.org/a", "example.org · A")).toBe(false);
  });
});
