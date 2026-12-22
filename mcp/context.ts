/**
 * Kontext der MCP-Werkzeuge: wer handelt (Akteur aus dem API-Key), ob
 * Schreibwerkzeuge angeboten werden, öffentliche Adresse für Links und die
 * sichtbaren Orte (Projekte/Topics) — einmal je Anfrage über lib/access.
 *
 * Bewusst ohne next/* — die Werkzeuge laufen auch direkt in Tests.
 */
import { randomBytes } from "node:crypto";

import { atLeast, listVisibleProjects, type Actor, type MemberRole, type ProjectView } from "@/lib/access";
import { NotFoundError } from "@/lib/errors";
import type { UrlFetchDeps } from "@/lib/content/url-upload";
import { envConnectorUrl } from "@/lib/settings/connector";
import type { SearchDeps } from "@/lib/rag/search";

export type ToolContext = {
  /** Akteur des API-Keys — jede Rechteentscheidung trifft lib/access mit ihm. */
  actor: Actor;
  /** Öffentlicher Anfang des Keys (`dbk_<12 Hex>`), nur für Logs und Meldungen. */
  label: string;
  /** Schreibwerkzeuge sind registriert (der Key hat irgendwo wirksam EDITOR). */
  allowWrite: boolean;
  /** Öffentliche Adresse der App ohne Schrägstrich am Ende (AUTH_URL), sonst null. */
  baseUrl: string | null;
  /**
   * Zufällige Kennung der Daten-Markierungen dieser Anfrage. Gespeicherte
   * Inhalte können sie nicht kennen und die Markierung deshalb nicht
   * vorzeitig „schließen“ (Prompt-Injection).
   */
  nonce: string;
  /** Sichtbare Projekte und Topics (einmal je Anfrage geladen). */
  places: () => Promise<Places>;
  /**
   * `upload_file`/`replace_file` bieten `url` an (Regel 5c: Schalter am Key
   * und Abruf fremder Adressen eingeschaltet — je Anfrage einmal ermittelt;
   * der Dienst prüft bei jedem Aufruf erneut).
   */
  urlUploads: boolean;
  /** Nur für Tests: Embedding der Suchanfrage ersetzen. */
  searchDeps?: SearchDeps;
  /** Nur für Tests: Abruf von Adressen (lokaler Server, DNS). */
  urlFetch?: UrlFetchDeps;
};

export type PlaceTopic = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  role: MemberRole;
  /** Archiviert (lib/access Regel 7a): Inhalte darin nur lesbar. */
  archived: boolean;
};

export type PlaceProject = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  /** Wirksames Recht für Inhalte direkt am Projekt (NONE = nur einzelne Topics sichtbar). */
  role: MemberRole;
  /** Archiviert (lib/access Regel 7): alles nur lesbar. */
  archived: boolean;
  topics: PlaceTopic[];
};

export class Places {
  readonly projects: PlaceProject[];
  private readonly byId = new Map<string, PlaceProject>();

  constructor(views: ProjectView[]) {
    this.projects = views.map((v) => ({
      id: v.project.id,
      slug: v.project.slug,
      name: v.project.name,
      description: v.project.description || null,
      role: v.role,
      archived: v.archived,
      topics: v.topics.map((t) => ({
        id: t.id,
        slug: t.slug,
        name: t.name,
        description: t.description || null,
        role: v.topicRoles.get(t.id) ?? "NONE",
        archived: v.archivedTopicIds.has(t.id),
      })),
    }));
    for (const p of this.projects) this.byId.set(p.id, p);
  }

  /** Projekt per Id oder Kurzname; unsichtbar/unbekannt → NotFoundError (ohne Unterschied). */
  project(ref: string): PlaceProject {
    const key = ref.trim();
    const p = this.byId.get(key) ?? this.projects.find((x) => x.slug === key);
    if (!p) throw new NotFoundError("Projekt nicht gefunden (oder mit diesem Key nicht sichtbar).");
    return p;
  }

  /** Topic eines Projekts per Id oder Kurzname. */
  topic(project: PlaceProject, ref: string): PlaceTopic {
    const key = ref.trim();
    const t = project.topics.find((x) => x.id === key || x.slug === key);
    if (!t) throw new NotFoundError("Topic nicht gefunden (oder mit diesem Key nicht sichtbar).");
    return t;
  }

  /** Projekt-Id → Projekt, falls sichtbar. */
  byProjectId(id: string): PlaceProject | undefined {
    return this.byId.get(id);
  }

  /** Lesbare Ortsangabe „Projekt › Topic“. */
  label(projectId: string, topicId: string | null): string {
    const p = this.byId.get(projectId);
    if (!p) return "?";
    const t = topicId ? p.topics.find((x) => x.id === topicId) : undefined;
    return t ? `${p.name} › ${t.name}` : p.name;
  }

  /** Kurznamen für Seitenadressen. */
  slugs(projectId: string, topicId: string | null): { projectSlug: string; topicSlug: string | null } | null {
    const p = this.byId.get(projectId);
    if (!p) return null;
    const t = topicId ? p.topics.find((x) => x.id === topicId) : undefined;
    return { projectSlug: p.slug, topicSlug: t?.slug ?? null };
  }

  /** Hat der Key irgendwo wirksam mindestens EDITOR? */
  anyWritable(): boolean {
    return this.projects.some((p) => atLeast(p.role, "EDITOR") || p.topics.some((t) => atLeast(t.role, "EDITOR")));
  }
}

export async function loadPlaces(actor: Actor): Promise<Places> {
  return new Places(await listVisibleProjects(actor));
}

/** Kontext für einen Akteur; `places` wird höchstens einmal geladen. */
export function createToolContext(input: {
  actor: Actor;
  label: string;
  allowWrite: boolean;
  baseUrl?: string | null;
  places?: Places;
  urlUploads?: boolean;
  searchDeps?: SearchDeps;
  urlFetch?: UrlFetchDeps;
}): ToolContext {
  let cached: Promise<Places> | null = input.places ? Promise.resolve(input.places) : null;
  return {
    actor: input.actor,
    label: input.label,
    allowWrite: input.allowWrite,
    baseUrl: input.baseUrl ?? publicBaseUrl(),
    nonce: randomBytes(4).toString("hex"),
    places: () => (cached ??= loadPlaces(input.actor)),
    urlUploads: input.urlUploads ?? false,
    searchDeps: input.searchDeps,
    urlFetch: input.urlFetch,
  };
}

/** Öffentliche Adresse der App (AUTH_URL, im Stack aus PUBLIC_URL) — ohne Schrägstrich am Ende. */
export function publicBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.AUTH_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/**
 * Adresse des Connector-Gateways für claude.ai aus MCP_CONNECTOR_URL (nur
 * gültige https-Adressen, sonst null). Die wirksame Adresse samt Einstellung
 * der Verwaltung liefert `effectiveConnectorUrl` (lib/settings/connector.ts).
 */
export function connectorUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  return envConnectorUrl(env);
}
