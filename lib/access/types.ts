import type { MemberRole, ScopeAccess, TransferAccess, UserRole } from "@/lib/generated/prisma/client";

export type { MemberRole, ScopeAccess, TransferAccess, UserRole };

/** Ein Scope eines API-Keys: genau ein Projekt ODER ein Topic. */
export type KeyScope =
  | { projectId: string; topicId?: undefined; access: ScopeAccess }
  | { projectId?: undefined; topicId: string; access: ScopeAccess };

/**
 * Wer handelt? Entweder eine Web-Sitzung oder ein API-Key (MCP, Git-HTTP).
 * Jede Rechteentscheidung bekommt einen Akteur — nie eine nackte userId.
 */
export type Actor =
  | { kind: "session"; userId: string; userRole: UserRole }
  | {
      kind: "apiKey";
      userId: string;
      userRole: UserRole;
      apiKeyId: string;
      scopes: readonly KeyScope[];
      /** Recht an der eigenen Transfer-Ablage (fehlt = NONE). */
      transfer?: TransferAccess;
      /** Darf Topics anlegen (Schalter am Key, fehlt = aus; Regel 5a in rules.ts). */
      topicCreate?: boolean;
      /** Darf per MCP in Repos committen (Schalter am Key, fehlt = aus; Regel 5b in rules.ts). */
      repoWrite?: boolean;
      /** Darf per MCP Dateien von öffentlichen Adressen laden lassen (Schalter am Key, fehlt = aus; Regel 5c in rules.ts). */
      fileFromUrl?: boolean;
    };

/**
 * Alles, was für Rechteentscheidungen innerhalb EINES Projekts nötig ist —
 * aus der Datenbank geladen von lib/access/db.ts, ausgewertet von den reinen
 * Funktionen in lib/access/rules.ts.
 */
export type ProjectAccessContext = {
  projectId: string;
  ownerId: string;
  /**
   * Privates Projekt: Die Instanz-Rolle ADMIN zählt hier nicht (Regel 1) —
   * ein Admin hat nur, was ihm Eigentum oder Mitgliedschaft geben.
   */
  isPrivate: boolean;
  /**
   * Archiviertes Projekt (Regel 7): für Inhalte höchstens VIEWER — für alle
   * Akteure, unabhängig von Rolle; Verwaltung nur Ansehen, Wiederherstellen,
   * Löschen.
   */
  archived: boolean;
  /** Projekt-Rolle des Nutzers (ProjectMember), null = kein Mitglied. */
  projectRole: MemberRole | null;
  /** Topic-Rollen des Nutzers (TopicMember) in diesem Projekt. */
  topicRoles: ReadonlyMap<string, MemberRole>;
  /** Alle Topic-Ids des Projekts. */
  topicIds: readonly string[];
};
