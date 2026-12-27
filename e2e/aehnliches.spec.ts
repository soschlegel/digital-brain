import { expect, test } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, freshUser, pickPlace, uid } from "./support/helpers";

/**
 * „Ähnliches“ (docs/komponenten/aehnliches.md) mit dem echten Modell:
 * fast doppelte Notiz zeigt die andere unter „Ähnliches“, eine fremde nicht;
 * Schnelleingabe meldet nach dem Sichern „Ähnlich: …“.
 */
test("Ähnliches: fast doppelte Notizen finden sich, Fremdes nicht; Hinweis nach dem Sichern", async ({ page: admin, browser }) => {
  test.setTimeout(240_000);
  // Eigene Person: „Ähnliches“ sucht in allem Lesbaren, der gemeinsame Admin bekäme auch Notizen anderer Specs.
  const { user: page } = await freshUser(admin, browser, "aehnlich");
  const project = `E2E Ähnliches ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();

  async function note(title: string, text: string): Promise<string> {
    await page.goto(`${projectUrl}/notizen/neu`);
    await page.getByLabel("Titel").fill(title);
    await fillNote(page, text);
    await page.getByRole("button", { name: "Anlegen" }).click();
    await expect(page.getByTestId("note-title")).toHaveText(title);
    return page.url();
  }

  const first = await note(
    "Heizung entlüften",
    "Im Herbst gluckern die Heizkörper. Entlüftungsschlüssel nehmen, Lappen unterhalten, Ventil langsam aufdrehen, bis Wasser kommt. Danach den Druck am Kessel prüfen, etwa 1,5 bar.",
  );
  await note(
    "Heizkörper entlüften – so geht's",
    "Wenn es in den Heizkörpern gluckert, ist Luft drin. Mit dem Vierkantschlüssel das Ventil öffnen, ein Tuch darunter halten und warten, bis Wasser austritt. Dann den Anlagendruck an der Therme auf 1,5 bar auffüllen.",
  );
  const cake = await note("Apfelkuchen", "Mehl, Butter, Zucker und ein Ei verkneten, Äpfel in Spalten darauf, mit Zimt bei 180 Grad backen.");

  // Nach der Indexierung (die Seite lädt sich selbst neu) erscheint der Abschnitt.
  await page.goto(first);
  // Nur Sichtbares: Während der Abschnitt nachgeladen wird, steht er kurz zweimal im
  // Dokument (versteckt eingestreamt, dann an seinem Platz).
  const similar = page.locator('[data-testid="similar"]:visible');
  await expect(similar).toBeVisible({ timeout: 90_000 });
  // Deshalb trägt er keine id (sie wäre so lange doppelt).
  await expect(page.locator('[data-testid="similar"][id], [data-testid="similar"] [id]')).toHaveCount(0);
  await expect(similar.getByTestId("similar-link")).toHaveText(["Heizkörper entlüften – so geht's"]);
  await similar.getByTestId("similar-link").first().click();
  await expect(page.getByTestId("note-title")).toHaveText("Heizkörper entlüften – so geht's");

  // Fremdes Thema: kein Abschnitt.
  await page.goto(cake);
  await expect(page.getByTestId("used-in")).toBeVisible();
  await expect(page.locator('[data-testid="similar"]:visible')).toHaveCount(0);

  // Schnelleingabe mit fast doppeltem Gedanken.
  await page.goto("/?schnellnotiz=1");
  await pickPlace(page, "Ablegen in", project);
  await page.locator("#quick-note-content").fill("Heizkörper gluckern: mit dem Entlüftungsschlüssel das Ventil öffnen, Tuch darunter, bis Wasser kommt, dann Druck an der Therme auf 1,5 bar prüfen");
  await page.getByTestId("quick-note-submit").click();
  await expect(page.getByTestId("quick-similar")).toContainText("Ähnlich:", { timeout: 60_000 });
  await expect(page.getByTestId("quick-similar-link")).toHaveText(/Heiz/);
  await page.context().close();
});
