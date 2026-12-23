/**
 * Alle Werkzeuggruppen in der Reihenfolge, in der sie Clients angezeigt
 * werden. Neue Gruppe (z. B. Transfer): Datei `mcp/tools/<gruppe>.ts` mit
 * einem `ToolGroup` anlegen und hier EINE Zeile ergänzen.
 */
import { abapTools } from "./abap";
import { archiveTools } from "./archive";
import { calendarTools } from "./calendar";
import { diagramTools } from "./diagrams";
import { fileTools } from "./files";
import { githubBackupTools } from "./github-backup";
import { inboxTools } from "./inbox";
import { keyInfoTools } from "./key-info";
import { linkTools } from "./links";
import { moveTools } from "./move";
import { noteTools } from "./notes";
import { projectTools } from "./projects";
import { repoTools } from "./repos";
import { resurfaceTools } from "./resurface";
import { searchTools } from "./search";
import { similarTools } from "./similar";
import { tagTools } from "./tags";
import { taskTools } from "./tasks";
import { transferTools } from "./transfer";
import type { ToolGroup } from "./types";

export const TOOL_GROUPS: readonly ToolGroup[] = [
  projectTools,
  keyInfoTools,
  searchTools,
  similarTools,
  tagTools,
  noteTools,
  taskTools,
  calendarTools,
  linkTools,
  resurfaceTools,
  inboxTools,
  fileTools,
  diagramTools,
  repoTools,
  abapTools,
  moveTools,
  archiveTools,
  githubBackupTools,
  transferTools,
];

export type { ToolGroup } from "./types";
