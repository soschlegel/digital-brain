/**
 * Einträge der Einstellungsleiste (docs/komponenten/oberflaeche.md#einstellungen):
 * gruppiert nach Persönlich, Verbindungen und — nur für Admins — Instanz.
 * Rein und ohne Abhängigkeiten: Layout, Schnellwechsler und Tests nutzen
 * dieselbe Liste. Die Adressen bleiben, wo sie waren (`/einstellungen/…`,
 * `/verwaltung/…`); die Leiste verlinkt sie nur einheitlich.
 */

export type SettingsGroup = "persoenlich" | "verbindungen" | "instanz";

export const SETTINGS_GROUP_LABEL: Record<SettingsGroup, string> = {
  persoenlich: "Persönlich",
  verbindungen: "Verbindungen",
  instanz: "Instanz (Admin)",
};

export type SettingsEntry = {
  href: string;
  label: string;
  group: SettingsGroup;
  /** Weitere Suchwörter für „Einstellung suchen“ (klein, ohne Umlaute nötig — wird normalisiert). */
  keywords: string[];
  /** Eingerückt unter dem Eintrag davor (Navigation unter Darstellung). */
  indent?: boolean;
  /** Nur genau diese Adresse ist „aktuell“ (Administration, nicht ihre Unterseiten). */
  exact?: boolean;
  /** Sprung auf einen Abschnitt einer Seite — nie „aktuell“. */
  anchor?: boolean;
};

export type SettingsContext = { calendar: boolean; mail: boolean; admin: boolean };

export function settingsEntries(ctx: SettingsContext): SettingsEntry[] {
  const out: SettingsEntry[] = [
    { group: "persoenlich", href: "/einstellungen/profil", label: "Profil", keywords: ["Konto", "Name", "E-Mail", "Rolle", "Anmeldung"] },
    { group: "persoenlich", href: "/einstellungen/darstellung", label: "Darstellung", keywords: ["Hell", "Dunkel", "Farbschema", "Design", "Nachtmodus", "Dark Mode", "Theme", "Startansicht", "Startseite", "ruhig", "Übersicht", "Ähnliches"] },
    {
      group: "persoenlich",
      href: "/einstellungen/navigation",
      label: "Navigation",
      indent: true,
      keywords: ["Seitenleiste", "Menü", "Leiste", "ausblenden", "einblenden", "Angeheftet", "anheften", "Reihenfolge", "Projekte"],
    },
    {
      group: "persoenlich",
      href: "/einstellungen/eingang",
      label: "Schnelleingang",
      keywords: ["Eingang", "Braindump", "Schnellnotiz", "Neu", "Teilen", "Inbox"],
    },
    { group: "persoenlich", href: "/einstellungen/erinnerungen", label: "Erinnerungen", keywords: ["Benachrichtigung", "Mitteilung", "Push", "Ruhezeit", "Zusammenfassung", "App-Symbol", "Zähler"] },
    {
      group: "persoenlich",
      href: "/einstellungen/sicherheit",
      label: "Sicherheit (Zwei-Faktor)",
      keywords: ["Passwort", "Zwei-Faktor", "MFA", "2FA", "TOTP", "Authenticator", "Wiederherstellungscodes", "Anmeldung"],
    },
    { group: "verbindungen", href: "/einstellungen/api-keys", label: "API-Keys", keywords: ["Schlüssel", "Token", "MCP", "KI", "Claude", "Assistent", "Connector", "Git", "Zugang"] },
  ];
  if (ctx.mail) out.push({ group: "verbindungen", href: "/einstellungen/posteingang", label: "Posteingang (E-Mail)", keywords: ["Mail", "IMAP", "Postfach", "Ordner", "Gmail"] });
  if (ctx.calendar) out.push({ group: "verbindungen", href: "/einstellungen/kalender", label: "Kalender", keywords: ["Google", "Termine", "Zielkalender"] });
  out.push({ group: "verbindungen", href: "/einstellungen/app", label: "App installieren", keywords: ["PWA", "Handy", "Startbildschirm", "installieren", "Desktop"] });
  if (ctx.admin) {
    out.push(
      {
        group: "instanz",
        href: "/verwaltung",
        label: "Administration",
        exact: true,
        keywords: ["Instanz", "MFA-Pflicht", "Connector", "Kalender", "Links abrufen", "Posteingang", "Verwaltung", "öffentlich teilen", "Teilen-Links", "Texterkennung", "OCR", "Transkription", "Whisper", "Zielseiten", "Version", "Commit", "Update"],
      },
      { group: "instanz", href: "/verwaltung/benutzer", label: "Benutzerverwaltung", keywords: ["Nutzer", "Benutzer", "einladen", "sperren", "Rolle", "Rechte", "Admin"] },
      { group: "instanz", href: "/verwaltung/ki", label: "KI-Endpunkte", keywords: ["LLM", "Modell", "Ollama", "OpenAI", "Anthropic", "Endpunkt"] },
      { group: "instanz", href: "/verwaltung/private-projekte", label: "Private Projekte", keywords: ["privat", "löschen", "Eigentümer"] },
      {
        group: "instanz",
        href: "/verwaltung#betreiber",
        label: "Betreiber und Rechtliches",
        anchor: true,
        keywords: ["Datenschutz", "Nutzungsbedingungen", "Impressum", "Betreiber", "Anschrift", "Kontakt"],
      },
    );
  }
  return out;
}

/** Für die Suche: klein, Umlaute und ß ausgeschrieben, ohne Bindestriche/Leerzeichen-Unterschiede. */
export function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[\s\-–—_()]+/g, " ")
    .trim();
}

/** Treffer für „Einstellung suchen“: jedes Wort der Eingabe kommt in Bezeichnung oder Stichworten vor. */
export function filterSettings<T extends Pick<SettingsEntry, "label" | "keywords">>(entries: T[], query: string): T[] {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return entries;
  return entries.filter((e) => {
    const hay = normalizeSearch([e.label, ...e.keywords].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

/** Aktueller Eintrag zur Adresse: der genaueste passende (Unterseiten zählen mit, außer `exact`). */
export function currentSettingsHref(pathname: string, entries: Pick<SettingsEntry, "href" | "exact" | "anchor">[]): string | null {
  let best: string | null = null;
  for (const e of entries) {
    if (e.anchor) continue;
    const hit = e.exact ? pathname === e.href : pathname === e.href || pathname.startsWith(`${e.href}/`);
    if (hit && (!best || e.href.length > best.length)) best = e.href;
  }
  // Startseite der Einstellungen zeigt das Profil.
  if (!best && pathname === "/einstellungen") return "/einstellungen/profil";
  return best;
}
