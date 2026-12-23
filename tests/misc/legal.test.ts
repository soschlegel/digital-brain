import { describe, expect, it } from "vitest";

import { LEGAL_VERSION, privacySections, termsSections, type LegalContext } from "@/lib/legal/text";

const base: LegalContext = { operator: { name: "", email: "", address: "" }, providers: ["GitHub", "Google"], googleCalendar: false, linkFetch: false };
const flat = (s: ReturnType<typeof privacySections>) => s.flatMap((x) => [x.title, ...(x.paragraphs ?? []), ...(x.items ?? []), ...(x.after ?? [])]).join("\n");

describe("Öffentliche Seiten: Datenschutz und Nutzungsbedingungen", () => {
  it("nennt Betreiber und Kontakt, wenn gepflegt — sonst eine neutrale Formulierung", () => {
    const ohne = flat(privacySections(base));
    expect(ohne).toContain("die Person, die diese Instanz betreibt");
    expect(ohne).toContain("über die Person, die dich eingeladen hat");
    const mit = flat(privacySections({ ...base, operator: { name: "Anna Beispiel", email: "anna@example.org", address: "Musterweg 1\n12345 Musterstadt" } }));
    expect(mit).toContain("Anna Beispiel");
    expect(mit).toContain("per E-Mail an anna@example.org");
    expect(mit).toContain("Musterweg 1, 12345 Musterstadt");
  });

  it("beschreibt Google Kalender nur, wenn das direkte Eintragen eingeschaltet ist", () => {
    expect(privacySections(base).some((s) => s.title === "Google Kalender")).toBe(false);
    const mit = privacySections({ ...base, googleCalendar: true });
    const g = mit.find((s) => s.title === "Google Kalender");
    expect(g).toBeDefined();
    // Die Zusage zur eingeschränkten Nutzung verlangt Google für Kalender-Berechtigungen.
    expect(flat([g!])).toContain("Limited Use");
    expect(flat([g!])).toContain("nicht zum Trainieren von KI-Modellen");
  });

  it("Abruf gespeicherter Links: ohne Schalter „ruft keine Links ab“, mit Schalter Empfänger Zielseite samt IP und ohne Nutzerdaten", () => {
    const aus = privacySections(base).find((s) => s.title === "Empfänger");
    expect(flat([aus!])).toContain("ruft keine gespeicherten Links ab");
    expect(flat([aus!])).not.toContain("Zielseiten gespeicherter Links");

    const an = privacySections({ ...base, linkFetch: true }).find((s) => s.title === "Empfänger");
    const text = flat([an!]);
    expect(text).not.toContain("ruft keine gespeicherten Links ab");
    expect(text).toContain("Zielseiten gespeicherter Links");
    expect(text).toContain("IP-Adresse des Servers");
    expect(text).toContain("den Zeitpunkt");
    expect(text).toContain("kein Cookie, keine Anmeldung");
    expect(flat([aus!])).not.toContain("YouTube-Untertitel");
  });

  it("YouTube-Untertitel: nur mit Schalter, nennt Google, Server-Adresse und Video-Adresse, kein Video-Download", () => {
    const text = flat([privacySections({ ...base, linkFetch: true }).find((s) => s.title === "Empfänger")!]);
    expect(text).toContain("YouTube-Untertitel");
    expect(text).toContain("YouTube (Google)");
    expect(text).toContain("mit der Video-Adresse");
    expect(text).toContain("von der Adresse des Servers aus");
    expect(text).toContain("Das Video selbst wird nicht geladen");
  });

  it("KI-Auswertung: nur mit eingerichteten Endpunkten, lokal und fremd unterschieden, ohne Namen der Endpunkte", () => {
    const empf = (ctx: LegalContext) => flat([privacySections(ctx).find((s) => s.title === "Empfänger")!]);
    expect(empf(base)).not.toContain("KI-Auswertung");
    expect(empf({ ...base, llm: { local: false, external: false } })).not.toContain("KI-Auswertung");

    const lokal = empf({ ...base, llm: { local: true, external: false } });
    expect(lokal).toContain("KI-Auswertung im eigenen Netz");
    expect(lokal).toContain("verlassen dabei aber das Netz des Betreibers nicht");
    expect(lokal).not.toContain("fremden Dienst");

    const fremd = empf({ ...base, llm: { local: false, external: true } });
    expect(fremd).toContain("KI-Auswertung durch einen fremden Dienst");
    expect(fremd).toContain("ausdrücklich zugewiesen");
    expect(fremd).toContain("Bedingungen und Datenschutzbestimmungen des Anbieters");
    expect(fremd).not.toContain("im eigenen Netz");

    const beide = empf({ ...base, llm: { local: true, external: true } });
    expect(beide).toContain("fremden Dienst");
    expect(beide).toContain("im eigenen Netz");
  });

  it("nennt die eingerichteten Anmeldewege", () => {
    expect(flat(privacySections(base))).toContain("(GitHub, Google)");
    expect(flat(privacySections({ ...base, providers: [] }))).not.toContain("()");
  });

  it("Nutzungsbedingungen: privat, nur Eingeladene, ohne Gewähr, Lizenz", () => {
    const t = flat(termsSections(base));
    expect(t).toContain("eingeladen");
    expect(t).toContain("ohne Gewähr");
    expect(t).toContain("PolyForm Noncommercial 1.0.0");
  });
  it("Push-Dienst des Browsers als Empfänger: immer genannt, nur bei eingeschaltetem Push, ohne lesbaren Inhalt", () => {
    for (const ctx of [base, { ...base, linkFetch: true, googleCalendar: true }]) {
      const text = flat([privacySections(ctx).find((s) => s.title === "Empfänger")!]);
      expect(text).toContain("Push-Dienst deines Browsers (zum Beispiel Google, Mozilla, Apple, Microsoft)");
      expect(text).toContain("Nur wenn du unter „Einstellungen → Erinnerungen“ Push auf einem Gerät einschaltest");
      expect(text).toContain("verschlüsselt — den lesbaren Inhalt nicht");
      expect(text).toContain("Geräteadresse");
    }
  });
  it("Diktieren: Erkennungsdienst des Browsers als Empfänger immer genannt, keine Aufnahme in der App", () => {
    const text = flat([privacySections(base).find((s) => s.title === "Empfänger")!]);
    expect(text).toContain("Spracherkennung deines Browsers (bei Chrome: Google)");
    expect(text).toContain("speichert keine Aufnahme");
  });

  it("Posteingang: nur eingeschaltet genannt — Empfänger Mailanbieter, eigener Abschnitt zu Speicherung und Löschung", () => {
    expect(privacySections(base).some((s) => s.title === "Posteingang (E-Mail)")).toBe(false);
    expect(flat(privacySections(base))).not.toContain("E-Mail-Anbieter");
    const an = privacySections({ ...base, mailInbox: true });
    const empf = flat([an.find((s) => s.title === "Empfänger")!]);
    expect(empf).toContain("Dein E-Mail-Anbieter");
    expect(empf).toContain("IP-Adresse des Servers");
    expect(empf).toContain("verschickt, löscht, verschiebt und markiert dort nichts");
    expect(empf).not.toContain("Die App selbst lädt nichts aus dem Internet nach");
    const p = flat([an.find((s) => s.title === "Posteingang (E-Mail)")!]);
    expect(p).toContain("verschlüsselt in der Datenbank");
    expect(p).toContain("auch kein Admin");
    expect(p).toContain("nicht in der Datenbank");
    expect(p).toContain("„Entfernen“ löscht diese Angaben des Postfachs");
    expect(p).toContain("bis zu fünf eigene Postfächer");
    expect(p).toContain("Bezeichnung");
  });
  it("Transkription: nur, was eingerichtet ist, ohne Namen", () => {
    const empf = (ctx: LegalContext) => flat([privacySections(ctx).find((s) => s.title === "Empfänger")!]);
    expect(empf(base)).not.toContain("Transkription");
    const fremd = empf({ ...base, transcription: { local: false, external: true, server: false } });
    expect(fremd).toContain("Transkription durch einen fremden Dienst");
    expect(fremd).toContain("Tonspur");
    expect(fremd).not.toContain("Transkription auf diesem Server");
    const server = empf({ ...base, transcription: { local: false, external: false, server: true } });
    expect(server).toContain("Transkription auf diesem Server");
    expect(server).toContain("verlässt nichts den Server");
    expect(server).not.toContain("KI-Auswertung");
    expect(empf({ ...base, transcription: { local: true, external: false, server: false } })).toContain("Transkription im eigenen Netz");
  });

  it("Öffentliche Teilen-Links: nur eingeschaltet genannt — was gespeichert wird, was Abrufende hinterlassen, Ende", () => {
    expect(privacySections(base).some((s) => s.title === "Öffentliche Teilen-Links")).toBe(false);
    expect(flat(termsSections(base))).not.toContain("öffentlichen Link");
    const s = flat([privacySections({ ...base, publicShares: true }).find((x) => x.title === "Öffentliche Teilen-Links")!]);
    expect(s).toContain("ohne Konto lesen");
    expect(s).toContain("Zeitpunkt und Zähler, keine IP-Adresse beim Link");
    expect(s).toContain("Reverse-Proxys");
    expect(s).toContain("höchstens zwei Stunden");
    expect(s).toContain("Adresse speichert die App verschlüsselt");
    expect(s).toContain("nur sie sieht sie");
    expect(s).toContain("gespeicherte Adresse gelöscht");
    expect(s).toContain("30 Tage");
    expect(flat(termsSections({ ...base, publicShares: true }))).toContain("öffentlichen Link");
    expect(LEGAL_VERSION).toContain("Fassung 11");
  });
});
