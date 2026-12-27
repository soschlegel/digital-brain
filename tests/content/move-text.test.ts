import { describe, expect, it } from "vitest";

import { hasMoveTarget, leftAttachmentsQuery, moveConfirmText, moveGroups, parseLeftAttachments, type MoveChoiceProject } from "@/lib/content/move-text";

const projects: MoveChoiceProject[] = [
  { id: "b", name: "Beta", slug: "beta", places: [{ topicId: null, topicName: null }, { topicId: "tb", topicName: "Ziel" }] },
  { id: "a", name: "Alpha", slug: "alpha", places: [{ topicId: null, topicName: null }, { topicId: "ta", topicName: "Ablage" }] },
];

describe("Zurückgebliebene Anhänge in der Adresse", () => {
  it("hin und zurück; ohne Anhänge kein Zusatz; Unbrauchbares fällt weg", () => {
    expect(leftAttachmentsQuery([])).toBe("");
    expect(parseLeftAttachments(new URLSearchParams(leftAttachmentsQuery(["a1", "b2"])).get("geblieben")!)).toEqual(["a1", "b2"]);
    expect(parseLeftAttachments(undefined)).toEqual([]);
    expect(parseLeftAttachments(["a1", "a1,<b>,,../x"])).toEqual(["a1"]);
    expect(parseLeftAttachments(Array.from({ length: 150 }, (_, i) => `x${i}`).join(","))).toHaveLength(100);
  });
});

describe("Auswahl beim Verschieben", () => {
  it("aktuelles Projekt zuerst, aktueller Ort ausgenommen, Beschriftungen eindeutig", () => {
    const groups = moveGroups(projects, { projectId: "a", topicId: null });
    expect(groups.map((g) => g.label)).toEqual(["Alpha (dieses Projekt)", "Beta"]);
    expect(groups[0].options.map((o) => o.label)).toEqual(["Topic: Ablage"]);
    expect(groups[1].options.map((o) => [o.label, o.value])).toEqual([
      ["Beta (ohne Topic)", "b|"],
      ["Beta › Ziel", "b|tb"],
    ]);
  });

  it("mit includeCurrent bleibt der aktuelle Ort wählbar und markiert", () => {
    const groups = moveGroups(projects, { projectId: "a", topicId: "ta" }, { includeCurrent: true });
    expect(groups[0].options.find((o) => o.current)?.label).toBe("Topic: Ablage — aktueller Ort");
  });

  it("ohne anderes Ziel kein Verschieben", () => {
    expect(hasMoveTarget([{ id: "a", name: "A", slug: "a", places: [{ topicId: null, topicName: null }] }], { projectId: "a", topicId: null })).toBe(false);
    expect(hasMoveTarget(projects, { projectId: "a", topicId: null })).toBe(true);
  });
});

describe("Rückfrage beim Projektwechsel", () => {
  const base = { kind: "note" as const, title: "Plan", from: { projectId: "a", projectName: "Alpha" } };

  it("innerhalb des Projekts keine Rückfrage", () => {
    expect(moveConfirmText({ ...base, to: { projectId: "a", projectName: "Alpha", placeLabel: "Alpha › X" } })).toBeNull();
  });

  it("nennt, wer danach sieht, zurückbleibende Verweise und neue Clone-Adresse", () => {
    const text = moveConfirmText({ ...base, to: { projectId: "b", projectName: "Beta", placeLabel: "Beta › Ziel" }, referencesIntoOld: 2 })!;
    expect(text).toContain("Notiz „Plan“ nach „Beta › Ziel“ verschieben?");
    expect(text).toContain("die Mitglieder von „Beta“, nicht mehr die von „Alpha“");
    expect(text).toContain("verweist auf 2 Inhalte in „Alpha“");
    expect(text).not.toContain("Anhang");
    const withAttachment = moveConfirmText({ ...base, to: { projectId: "b", projectName: "Beta", placeLabel: "Beta" }, attachments: 1 })!;
    expect(withAttachment).toContain("Der eingebettete Anhang dieser Notiz wandert mit");
    expect(withAttachment).not.toContain("verweist auf");
    const repo = moveConfirmText({ kind: "repo", title: "R", from: base.from, to: { projectId: "b", projectName: "Beta", placeLabel: "Beta" }, newCloneUrl: "https://x/git/beta/r.git" })!;
    expect(repo).toContain("https://x/git/beta/r.git");
    expect(repo).not.toContain("verweist");
  });
});
