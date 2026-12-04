/**
 * Ziele der Kontexthilfe („?“ in der App) an einer Stelle, damit
 * tests/help.test.ts prüfen kann, dass es Thema und Anker in docs/anwender/
 * wirklich gibt. Wird eine Überschrift umbenannt, schlägt der Test fehl,
 * statt dass ein Link still ins Leere zeigt.
 */
export const HELP_LINKS = {
  uebersicht: "/hilfe/erste-schritte#die-uebersicht",
  mfa: "/hilfe/zwei-faktor-anmeldung",
  projekte: "/hilfe/projekte-und-topics",
  export: "/hilfe/projekte-und-topics#exportieren",
  githubSicherung: "/hilfe/sicherung-nach-github",
  privat: "/hilfe/projekte-und-topics#private-projekte",
  privateProjekteAdmin: "/hilfe/fuer-admins#private-projekte",
  mitglieder: "/hilfe/mitglieder-und-rechte",
  notizen: "/hilfe/notizen",
  notizEditor: "/hilfe/notizen#der-editor",
  notizVersionen: "/hilfe/notizen#versionen",
  verwendetIn: "/hilfe/notizen#verwendet-in",
  links: "/hilfe/notizen#links-sammeln",
  aufgaben: "/hilfe/aufgaben",
  erinnerungen: "/hilfe/erinnerungen",
  heute: "/hilfe/erinnerungen#heute-auf-der-uebersicht",
  termine: "/hilfe/termine-und-kalender",
  kalenderVerbinden: "/hilfe/termine-und-kalender#direkt-eintragen-mit-google",
  dateien: "/hilfe/dateien",
  suche: "/hilfe/suchen#filter",
  grafiken: "/hilfe/grafiken",
  repos: "/hilfe/repos-und-git",
  zipImport: "/hilfe/repos-und-git#ein-zip-importieren",
  abap: "/hilfe/repos-und-git#abap-objekte",
  transfer: "/hilfe/transfer",
  handy: "/hilfe/am-handy",
  appInstallieren: "/hilfe/am-handy#als-app-installieren",
  apiKeys: "/hilfe/ki-assistenten-verbinden#api-key-anlegen",
  apiKeyBearbeiten: "/hilfe/einstellungen-und-api-keys#key-bearbeiten",
  verwaltung: "/hilfe/fuer-admins",
  benutzerverwaltung: "/hilfe/fuer-admins#benutzerverwaltung",
  zuordnungen: "/hilfe/fuer-admins#rechte-in-projekten-und-topics",
  kiEndpunkte: "/hilfe/fuer-admins#ki-endpunkte",
  kiOrt: "/hilfe/ki-auswertung#ki-fuer-einen-ort-einschalten",
  kiAntwort: "/hilfe/ki-auswertung#antworten-in-der-suche",
  kiKurzfassung: "/hilfe/ki-auswertung#kurzfassung-und-stichworte",
} as const;

export type HelpLinkKey = keyof typeof HELP_LINKS;
