/**
 * Texte der öffentlichen Seiten /datenschutz und /nutzungsbedingungen.
 *
 * Die Texte beschreiben, was DIESE Software tatsächlich tut — sie hängen
 * deshalb davon ab, welche Anmeldewege eingerichtet sind, ob das direkte
 * Eintragen in Google Kalender eingeschaltet ist und ob der Server die
 * Zielseiten gespeicherter Links abruft. Ändert sich das Verhalten
 * der App (neue Daten, neue Empfänger, neue Google-Bereiche), müssen diese
 * Texte im selben Commit mitgehen.
 *
 * Reine Funktionen ohne Datenbank, damit sie sich testen lassen. Keine
 * Rechtsberatung: Der Betreiber ist für die Richtigkeit auf seiner Instanz
 * verantwortlich (docs/betrieb/zugangsdaten.md).
 */
import type { Operator } from "@/lib/settings/operator";

export type LegalContext = {
  operator: Operator;
  /** Eingerichtete Anmeldewege, z. B. ["GitHub", "Google"]. */
  providers: string[];
  /** Direktes Eintragen in Google Kalender ist eingeschaltet. */
  googleCalendar: boolean;
  /** Abruf der Zielseiten gespeicherter Links ist eingeschaltet (lib/bookmarks/fetch-settings.ts). */
  linkFetch: boolean;
  /** Eingerichtete, eingeschaltete KI-Endpunkte nach Art (lib/llm/endpoints.ts, llmLegalState) — ohne Namen. */
  llm?: { local: boolean; external: boolean };
  /** Posteingang (E-Mail per IMAP) ist eingeschaltet (lib/mail/settings.ts). */
  mailInbox?: boolean;
  /** Öffentliche Teilen-Links sind eingeschaltet (lib/shares/settings.ts). */
  publicShares?: boolean;
  /**
   * Transkription (lib/transcription): eingeschaltete Endpunkte mit der
   * Fähigkeit nach Art (ohne Namen) und ob der Server selbst transkribiert.
   */
  transcription?: { local: boolean; external: boolean; server: boolean };
};

/** Empfänger bzw. Hinweise zur Transkription — nur, was eingerichtet ist. */
function transcriptionRecipients(t: LegalContext["transcription"]): string[] {
  const out: string[] = [];
  if (t?.external) {
    out.push(
      "Transkription durch einen fremden Dienst: Der Betreiber hat einen externen Dienst eingerichtet, der Sprache in Text umwandelt. Für Projekte und Topics, in denen diese Transkription ausdrücklich eingeschaltet ist, wird die Tonspur von Audio- und Videodateien dorthin übertragen, wenn jemand die Transkription anstößt oder der Ort neue Aufnahmen automatisch transkribiert. Es gelten zusätzlich die Bedingungen und Datenschutzbestimmungen des Anbieters. Das Transkript wird auf diesem Server gespeichert.",
    );
  }
  if (t?.local) {
    out.push(
      "Transkription im eigenen Netz: Für Projekte und Topics, in denen sie eingeschaltet ist, wird die Tonspur von Audio- und Videodateien an einen Rechner im Netz des Betreibers gesendet und dort in Text umgewandelt; sie verlässt dabei das Netz des Betreibers nicht.",
    );
  }
  if (t?.server) {
    out.push(
      "Transkription auf diesem Server: Audio- und Videodateien können auf dem Server selbst in Text umgewandelt werden; dabei verlässt nichts den Server. Das dafür nötige Sprachmodell hat der Betreiber einmalig vom Modell-Speicher des Projekts whisper.cpp bei Hugging Face geladen — dabei werden keine Inhalte übertragen.",
    );
  }
  return out;
}

/** Empfänger „KI-Auswertung“ — nur, wenn Endpunkte eingerichtet sind; Namen der Endpunkte werden nicht genannt. */
function llmRecipients(llm: LegalContext["llm"]): string[] {
  const out: string[] = [];
  const what =
    "für Antworten in der Suche die Frage und die passenden Ausschnitte der Treffer, für automatische Kurzfassungen sowie Termin- und Aufgabenvorschläge der Text der Notizen, Dateien und Links, zum Lesen gescannter Dokumente und Fotos (nur wo eingeschaltet) die Seitenbilder";
  if (llm?.external) {
    out.push(
      `KI-Auswertung durch einen fremden Dienst: Der Betreiber hat einen externen KI-Dienst (Sprachmodell eines Anbieters) eingerichtet. Inhalte der Projekte und Topics, denen dieser Dienst ausdrücklich zugewiesen ist, werden an ihn übertragen — ${what}. Für andere Orte geschieht das nicht. Es gelten zusätzlich die Bedingungen und Datenschutzbestimmungen des Anbieters. Die erzeugten Kurzfassungen, Vorschläge und gelesenen Texte werden auf diesem Server gespeichert und als automatisch erzeugt gekennzeichnet; Termine und Aufgaben werden nur nach Bestätigung übernommen.`,
    );
  }
  if (llm?.local) {
    out.push(
      `KI-Auswertung im eigenen Netz: Der Betreiber hat ein Sprachmodell auf einem Rechner in seinem eigenen Netz eingerichtet. Inhalte der Projekte und Topics, denen es zugewiesen ist, werden dorthin gesendet — ${what} —, verlassen dabei aber das Netz des Betreibers nicht.`,
    );
  }
  return out;
}

export type LegalSection = { title: string; paragraphs?: string[]; items?: string[]; after?: string[] };

/** Stand der Texte — bei inhaltlichen Änderungen anpassen. */
export const LEGAL_VERSION = "27.12.2026, Fassung 12";

function who(op: Operator): string {
  return op.name || "die Person, die diese Instanz betreibt";
}

function contact(op: Operator): string {
  return op.email ? `per E-Mail an ${op.email}` : "über die Person, die dich eingeladen hat";
}

export function privacySections(ctx: LegalContext): LegalSection[] {
  const { operator: op, providers, googleCalendar, linkFetch } = ctx;
  const sections: LegalSection[] = [
    {
      title: "Worum es geht",
      paragraphs: [
        `Digital Brain ist eine private, selbst betriebene Wissensablage (Notizen, Dateien, Links, Grafiken, Aufgaben, Quelltext). Sie ist kein öffentliches Angebot: Anmelden kann sich nur, wer vom Betreiber eingeladen wurde. Diese Erklärung beschreibt, welche Daten diese Instanz verarbeitet.`,
      ],
    },
    {
      title: "Verantwortlich",
      paragraphs: [
        `Verantwortlich für diese Instanz ist ${who(op)}.${op.address ? ` Anschrift: ${op.address.replace(/\s*\n\s*/g, ", ")}.` : ""} Fragen zum Datenschutz und alle unten genannten Anliegen erreichst du ${contact(op)}.`,
      ],
    },
    {
      title: "Welche Daten verarbeitet werden",
      items: [
        `Konto: E-Mail-Adresse, Name und Profilbild, wie sie der Anmeldedienst${providers.length ? ` (${providers.join(", ")})` : ""} bei der Anmeldung übermittelt, dazu die Kennung des Kontos bei diesem Dienst. Passwörter erhält die App nicht.`,
        "Sitzungen: ein Sitzungs-Cookie, Zeitpunkt der Anmeldung und, falls eingerichtet, das Geheimnis der Zwei-Faktor-Anmeldung (verschlüsselt).",
        "Inhalte: alles, was du selbst ablegst oder teilst — Notizen samt Versionen, Dateien, Links, Grafiken, Aufgaben, Repositories, Einträge der Transfer-Ablage, Transkripte von Audio- und Videodateien. Aus den Inhalten erzeugt die App einen Suchindex; das geschieht vollständig auf diesem Server.",
        "API-Keys: Name, Rechte und Zeitpunkt der letzten Nutzung; der Key selbst wird nur als Prüfwert gespeichert.",
        "Protokolle: Verwaltungs- und Sicherheitsereignisse (zum Beispiel Einladungen, Rechteänderungen, fehlgeschlagene Anmeldungen) mit Zeitpunkt und Konto; technische Server-Protokolle mit IP-Adresse zur Abwehr von Missbrauch.",
      ],
    },
    {
      title: "Wozu und auf welcher Grundlage",
      paragraphs: [
        "Die Daten dienen ausschließlich dazu, die Wissensablage für die eingeladenen Personen bereitzustellen, Zugriffe zu schützen und Fehler zu finden. Grundlage ist die Nutzung auf deinen Wunsch (Art. 6 Abs. 1 lit. b DSGVO) und das berechtigte Interesse an einem sicheren Betrieb (Art. 6 Abs. 1 lit. f DSGVO). Es gibt keine Werbung, keine Auswertung des Nutzungsverhaltens und keine Weitergabe an Dritte zu deren Zwecken.",
      ],
    },
    {
      title: "Cookies und lokale Speicherung",
      paragraphs: [
        "Die App setzt nur technisch notwendige Cookies: für die Sitzung, für den Schutz von Formularen und um sich deine letzte Auswahl (zum Beispiel das Ablageziel) zu merken. Als installierte App speichert der Browser Programmdateien für den Start ohne Netz; Inhalte werden dabei nicht zwischengespeichert. Es gibt keine Analyse- oder Werbe-Cookies und keine eingebundenen Dienste Dritter.",
      ],
    },
    {
      title: "Empfänger",
      items: [
        `Anmeldedienste${providers.length ? ` (${providers.join(", ")})` : ""}: Bei der Anmeldung wirst du dorthin geleitet; der Dienst erfährt, dass du dich bei dieser Instanz anmeldest. Es gelten zusätzlich dessen Datenschutzbestimmungen.`,
        "KI-Assistenten, die du selbst mit einem API-Key verbindest: Sie erhalten die Inhalte, die der Key freigibt, sobald du sie danach fragst. Das geschieht nur auf deine Veranlassung.",
        "Spiegel von Repositories: Richtest du einen Spiegel ein, ruft der Server das angegebene fremde Repository ab.",
        // Fester Bestandteil: Jede Person kann Push selbst einschalten — kein Schalter des Betreibers.
        "Push-Dienst deines Browsers (zum Beispiel Google, Mozilla, Apple, Microsoft): Nur wenn du unter „Einstellungen → Erinnerungen“ Push auf einem Gerät einschaltest, schickt der Server Erinnerungen an Aufgaben über den Push-Dienst, den dein Browser vorgibt. Der Dienst erhält die Geräteadresse, die dein Browser dafür angelegt hat, und die Mitteilung verschlüsselt — den lesbaren Inhalt nicht. Er sieht die IP-Adresse des Servers und den Zeitpunkt. Gespeichert werden in der App die Geräteadresse samt Schlüssel, eine grobe Gerätebezeichnung (zum Beispiel „Android · Chrome“), deine Einstellungen und welche Erinnerungen schon gesendet wurden. Mit „Ausschalten“ oder „Entfernen“ wird die Geräteadresse gelöscht.",
        // Fester Bestandteil: Diktieren braucht keinen Schalter des Betreibers, nur einen Browser mit Spracherkennung.
        "Spracherkennung deines Browsers (bei Chrome: Google): Nur wenn du in der Schnelleingabe auf „Diktieren“ tippst, schickt dein Browser deine Sprache an seinen eigenen Erkennungsdienst und bekommt Text zurück — nicht über diesen Server. Es gelten dessen Datenschutzbestimmungen. Die App erhält nur den erkannten Text im Eingabefeld, speichert keine Aufnahme und sichert erst, wenn du auf den Knopf zum Sichern tippst.",
        ...llmRecipients(ctx.llm),
        ...transcriptionRecipients(ctx.transcription),
        ...(ctx.mailInbox
          ? [
              "Dein E-Mail-Anbieter bzw. deine E-Mail-Anbieter (nur, wenn du unter „Einstellungen → Posteingang“ Postfächer verbindest): Der Server meldet sich mit den von dir eingegebenen Zugangsdaten verschlüsselt (TLS) beim angegebenen Mailserver an und liest die Mails der von dir gewählten Ordner. Der Anbieter sieht dabei die IP-Adresse des Servers und den Zeitpunkt. Die App verschickt, löscht, verschiebt und markiert dort nichts.",
            ]
          : []),
        ...(linkFetch
          ? [
              "Zielseiten gespeicherter Links: Der Betreiber hat den Abruf eingeschaltet. Speicherst du einen Link (oder änderst seine Adresse oder wählst „Neu abrufen“), ruft der Server diese eine Seite ab, um ihren Text durchsuchbar zu machen. Der Betreiber der Zielseite sieht dabei die IP-Adresse des Servers, den Zeitpunkt und die abgerufene Adresse. Von dir wird nichts mitgeschickt — kein Cookie, keine Anmeldung, kein Name, kein Hinweis auf dein Konto. Weitere Seiten oder eingebettete Inhalte lädt der Server nicht. Genauso lädt der Server eine einzelne Datei von einer Adresse, wenn ein KI-Assistent mit einem eigens dafür freigeschalteten API-Key darum bittet („Darf Dateien von Adressen laden“).",
              "YouTube-Untertitel: Wählst du bei einem gespeicherten YouTube-Video „Transkript von YouTube holen“, fragt der Server mit der Video-Adresse bei YouTube (Google) die vorhandenen Untertitel ab — von der Adresse des Servers aus, ohne Cookie, ohne Anmeldung und ohne Hinweis auf dein Konto. Das Video selbst wird nicht geladen. Google sieht dabei die IP-Adresse des Servers, den Zeitpunkt und welches Video gemeint ist.",
              "Ansonsten bleiben alle Daten auf dem Server des Betreibers. Darüber hinaus lädt die App nichts aus dem Internet nach.",
            ]
          : ctx.mailInbox
            ? ["Ansonsten bleiben alle Daten auf dem Server des Betreibers. Darüber hinaus lädt die App nichts aus dem Internet nach und ruft keine gespeicherten Links ab."]
            : ["Ansonsten bleiben alle Daten auf dem Server des Betreibers. Die App selbst lädt nichts aus dem Internet nach und ruft keine gespeicherten Links ab."]),
      ],
    },
  ];

  if (googleCalendar) {
    sections.push({
      title: "Google Kalender",
      paragraphs: [
        "Verbindest du unter „Einstellungen → Kalender“ dein Google-Konto, fragt die App bei Google zwei Berechtigungen an: die Liste deiner Kalender lesen und Termine anlegen und ändern.",
      ],
      items: [
        "Die Kalenderliste wird nur abgerufen, damit du einen Zielkalender wählen kannst. Gespeichert werden Kennung und Name des gewählten Kalenders und die E-Mail-Adresse des verbundenen Kontos.",
        "Ein Termin wird nur angelegt, wenn du ihn in der App ausdrücklich bestätigst. Übertragen werden Titel, Zeit, Beschreibung und ein Link zur Notiz. Bestehende Termine liest die App nicht.",
        "Die Zugangs-Tokens liegen verschlüsselt in der Datenbank dieser Instanz. Mit „Trennen“ werden sie bei Google widerrufen und hier gelöscht.",
      ],
      after: [
        "Die über Google-Schnittstellen erhaltenen Daten werden ausschließlich für diese Funktionen verwendet. Sie werden nicht an Dritte weitergegeben, nicht für Werbung genutzt und nicht zum Trainieren von KI-Modellen verwendet. Die Nutzung entspricht der Google API Services User Data Policy einschließlich der Anforderungen zur eingeschränkten Nutzung (Limited Use).",
      ],
    });
  }

  if (ctx.publicShares) {
    sections.push({
      title: "Öffentliche Teilen-Links",
      paragraphs: [
        "Der Betreiber hat öffentliche Teilen-Links eingeschaltet. Wer eine Notiz, einen gespeicherten Link, eine Datei oder eine Grafik bearbeiten darf, kann dafür eine Adresse mit einer langen Zufallskennung erzeugen (optional mit Passwort und Ablauf). Wer diese Adresse kennt, kann den aktuellen Inhalt ohne Konto lesen — samt eingebundener Bilder und Anhänge vom selben Ort. Wer in einem Topic bearbeiten darf, kann es als Ganzes teilen: Dann sind alle Notizen, Links, Dateien und Grafiken darin lesbar, auch später hinzugefügte und die anderer Personen, nicht aber archivierte Einträge und Repos. Teile nur, was du zeigen darfst; in geteilten Inhalten stehen auch Namen oder Angaben, die darin vorkommen.",
      ],
      items: [
        "Gespeichert werden je Link: welcher Inhalt, wer ihn angelegt hat, wann, bis wann er gilt, ob ein Passwort gesetzt ist (nur als Prüfwert), wann er widerrufen wurde, Zeitpunkt des letzten Abrufs und die Zahl der Abrufe. Die Adresse speichert die App verschlüsselt, damit die Person, die den Link angelegt hat, sie unter „Freigaben“ wiederfindet — nur sie sieht sie. Mit dem Widerrufen, Ablauf oder sonstigen Ende des Links wird die gespeicherte Adresse gelöscht.",
        "Wer einen geteilten Link aufruft, braucht kein Konto. Die App speichert von Abrufenden nur Zeitpunkt und Zähler, keine IP-Adresse beim Link. Die IP-Adresse wird kurzzeitig im Arbeitsspeicher genutzt, um massenhafte Abrufe und Passwortversuche zu begrenzen, und kann wie bei jedem Aufruf in den technischen Protokollen des Servers bzw. des vorgeschalteten Reverse-Proxys stehen. Nach richtigem Passwort setzt die Seite ein technisch notwendiges Cookie, das nur für diesen Link und höchstens zwei Stunden gilt.",
        "Die Seite lädt keine Inhalte Dritter: Bilder von fremden Adressen werden nicht angezeigt, und Links nach außen öffnen ohne Herkunftsangabe (Referrer). Suchmaschinen werden gebeten, die Seiten nicht aufzunehmen.",
        "Ein Link endet mit seinem Ablauf, mit dem Widerruf, wenn der Inhalt gelöscht oder verschoben wird oder der Betreiber die Funktion ausschaltet. Beendete Links werden 30 Tage nach ihrem Ende gelöscht.",
      ],
    });
  }

  if (ctx.mailInbox) {
    sections.push({
      title: "Posteingang (E-Mail)",
      paragraphs: [
        "Der Betreiber hat den Posteingang eingeschaltet. Jede Person kann bis zu fünf eigene Postfächer per IMAP verbinden; niemand sonst — auch kein Admin — kann sie in der App sehen.",
      ],
      items: [
        "Gespeichert werden je Postfach eine Bezeichnung, Server, Port, Benutzername, die gewählten Ordner, das Passwort bzw. App-Passwort und das Ergebnis der letzten Prüfung (Zeitpunkt, gegebenenfalls ein Fehlerhinweis). Das Passwort liegt verschlüsselt in der Datenbank und wird nie angezeigt. „Entfernen“ löscht diese Angaben des Postfachs.",
        "Mails werden beim Aufruf von den Mailservern gelesen und nur angezeigt. Absender, Betreff und Datum der Liste hält der Server dafür höchstens wenige Minuten im Arbeitsspeicher, nicht in der Datenbank.",
        "Erst wenn du eine Mail ausdrücklich übernimmst, entsteht daraus eine Notiz (mit Absender, Empfängern, Datum und Text) und je gewähltem Anhang eine Datei — mit denselben Rechten und derselben Speicherdauer wie jede andere Notiz am gewählten Ort. Damit eine Mail nicht versehentlich doppelt übernommen wird, merkt sich die App einen Prüfwert ihrer Kennung (Message-ID) und die entstandene Notiz.",
        "Inhalte der Mails werden nicht an Dritte weitergegeben. Was für Notizen gilt (Suchindex, Termin-Erkennung, gegebenenfalls KI-Auswertung am Ort), gilt auch für übernommene Mails.",
      ],
    });
  }

  sections.push(
    {
      title: "Speicherdauer und Löschung",
      paragraphs: [
        `Inhalte bleiben gespeichert, bis du oder eine berechtigte Person sie löscht. Einträge der Transfer-Ablage und Geteiltes, das nicht übernommen wurde, verfallen von selbst. Sitzungen laufen ab oder enden mit der Abmeldung. Sicherungen des Betreibers können gelöschte Inhalte noch für eine begrenzte Zeit enthalten. Dein Konto und die dazugehörigen Daten löscht der Betreiber auf Wunsch — Anfrage ${contact(op)}.`,
      ],
    },
    {
      title: "Deine Rechte",
      paragraphs: [
        `Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch. Wende dich dafür ${contact(op)}. Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren.`,
      ],
    },
    {
      title: "Sicherheit",
      paragraphs: [
        "Die Verbindung ist verschlüsselt (HTTPS). Zugriffe werden je Projekt und Topic über Rechte geprüft; Geheimnisse wie Tokens liegen verschlüsselt in der Datenbank. Eine Zwei-Faktor-Anmeldung kann eingerichtet oder vom Betreiber vorgeschrieben werden.",
      ],
    },
  );
  return sections;
}

export function termsSections(ctx: LegalContext): LegalSection[] {
  const { operator: op } = ctx;
  return [
    {
      title: "Geltung",
      paragraphs: [
        `Diese Instanz von Digital Brain wird von ${who(op)} privat und unentgeltlich betrieben. Nutzen darf sie nur, wer eingeladen wurde. Mit der Anmeldung akzeptierst du diese Bedingungen.`,
      ],
    },
    {
      title: "Zugang",
      items: [
        "Der Zugang ist persönlich. Gib dein Konto und deine API-Keys nicht weiter und widerrufe einen Key, wenn er in falsche Hände geraten sein könnte.",
        "Der Betreiber kann Einladungen zurücknehmen, Konten sperren und Rechte ändern.",
        "Ein Anspruch auf Zugang oder auf bestimmte Funktionen besteht nicht.",
      ],
    },
    {
      title: "Deine Inhalte",
      items: [
        "Was du ablegst, bleibt deins. Du räumst dem Betreiber nur ein, es zu speichern, zu sichern und den Personen anzuzeigen, die im jeweiligen Projekt oder Topic berechtigt sind.",
        "Lege nur Inhalte ab, die du ablegen darfst — keine rechtswidrigen Inhalte, keine Inhalte, die Rechte anderer verletzen, keine Schadsoftware.",
        "In gemeinsamen Projekten und Topics sehen und ändern auch die anderen Berechtigten die Inhalte.",
        ...(ctx.publicShares
          ? ["Teilst du einen Inhalt über einen öffentlichen Link, kann ihn jeder lesen, der die Adresse hat. Du verantwortest, was du so zeigst, und widerrufst Links, die nicht mehr gebraucht werden."]
          : []),
      ],
    },
    {
      title: "Sorgsamer Umgang",
      items: [
        "Kein Umgehen der Rechteprüfung, kein Ausprobieren fremder Zugänge, keine übermäßige automatisierte Last.",
        "Verbundene KI-Assistenten handeln mit deinen Rechten. Was sie über deinen Key lesen oder ändern, verantwortest du.",
      ],
    },
    {
      title: "Verfügbarkeit und Haftung",
      paragraphs: [
        "Die Instanz wird ohne Gewähr betrieben: Sie kann jederzeit ausfallen, geändert oder eingestellt werden. Der Betreiber sichert die Daten nach bestem Bemühen, übernimmt aber keine Gewähr für Verfügbarkeit oder Bestand. Bewahre Wichtiges zusätzlich an anderer Stelle auf. Die Haftung ist auf Vorsatz und grobe Fahrlässigkeit beschränkt, soweit das Gesetz nichts anderes vorschreibt.",
      ],
    },
    {
      title: "Software",
      paragraphs: [
        "Digital Brain ist quelloffen und steht unter der Lizenz PolyForm Noncommercial 1.0.0; eine kommerzielle Nutzung der Software ist nicht gestattet.",
      ],
    },
    {
      title: "Änderungen und Kontakt",
      paragraphs: [`Diese Bedingungen können angepasst werden; es gilt die jeweils hier veröffentlichte Fassung. Fragen beantwortet der Betreiber ${contact(op)}.`],
    },
  ];
}
