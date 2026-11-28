/**
 * Transfer: einen Text an die eigenen Geräte des Nutzers schicken.
 *
 * Bewusst nur dieses eine Werkzeug. Die Transfer-Ablage ist persönlich und
 * hängt an keinem Projekt — ein Key, der nur auf einzelne Projekte/Topics
 * beschränkt ist, soll sie deshalb nicht LESEN können (das ginge über
 * seinen Scope hinaus). Ablegen ist unkritischer, wird aber trotzdem nur
 * Keys mit Schreibrecht angeboten.
 */
import { z } from "zod";

import { createTextDrop } from "@/lib/drops/service";

import { absoluteUrl, CREATES, tool, when } from "./common";
import type { ToolGroup } from "./types";

/** Wie lib/drops (höchstens 200 000 Zeichen je Text-Eintrag). */
const MAX_TEXT = 200_000;

export const transferTools: ToolGroup = {
  name: "transfer",
  register(server, ctx) {
    if (!ctx.allowWrite) return;

    server.registerTool(
      "send_to_devices",
      {
        title: "Text an eigene Geräte schicken",
        description:
          "Put a text snippet (a link, a command, a short note) into the user's personal transfer inbox. It appears " +
          "immediately in the Transfer page on all of the user's signed-in devices and expires after a while. " +
          "Use only when the user asks to send something to their devices; for lasting content create a note instead.",
        inputSchema: {
          text: z.string().min(1).max(MAX_TEXT).describe("Plain text. Not rendered as HTML."),
        },
        annotations: { title: "Text an eigene Geräte schicken", ...CREATES },
      },
      tool(
        ctx,
        async (a: { text: string }) => {
          const drop = await createTextDrop(ctx.actor, { text: a.text, deviceLabel: "KI-Assistent" });
          const url = absoluteUrl(ctx, "/transfer");
          return {
            text: `Sent to the user's devices (id ${drop.id}, expires ${when(drop.expiresAt)}).\nlink: ${url}`,
            data: { id: drop.id, expiresAt: drop.expiresAt, url },
          };
        },
        { write: true },
      ),
    );
  },
};
