import { expect, test } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, expand, formAlert, freshUser, loginAsAdmin, topicAccess, uid, untilLive } from "./support/helpers";

test("API-Key mit Scope anlegen, einmal anzeigen, widerrufen, löschen", async ({ page }) => {
  acceptDialogs(page);
  const project = `E2E Keys ${uid()}`;
  const keyName = `Key ${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, project);
  await createTopic(page, "Nur dieses");

  await page.goto("/einstellungen/api-keys");
  // Ohne Scope geht es nicht
  await page.getByLabel("Name").fill(keyName);
  await page.getByRole("button", { name: "Key anlegen" }).click();
  await expect(formAlert(page)).toContainText("Mindestens ein Projekt oder Topic");

  await page.getByLabel("Name").fill(keyName);
  await page.getByLabel("Gültig").selectOption("30");
  await (await topicAccess(page, project, "Nur dieses")).selectOption("WRITE");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const secret = page.getByTestId("new-api-key");
  await expect(secret).toHaveText(/^dbk_[0-9a-f]{12}_[A-Za-z0-9_-]{43}$/);
  const plain = (await secret.textContent()) ?? "";

  const row = page.getByTestId(`api-key-${keyName}`);
  await expect(row).toContainText(`Schreiben: ${project} / Nur dieses`);
  await expect(row).toContainText("Zuletzt genutzt —");

  // Klartext erscheint nach dem Neuladen nicht mehr
  await page.reload();
  await expect(page.getByTestId("new-api-key")).toHaveCount(0);
  expect(await page.content()).not.toContain(plain);

  await row.getByRole("button", { name: "Widerrufen" }).click();
  // Widerrufen: wandert in den eingeklappten Teil
  await expect(page.getByTestId("inactive-api-key-list").getByTestId(`api-key-${keyName}`)).toContainText("widerrufen");
  await expand(page, "inactive-api-keys");
  await expect(row.getByRole("button", { name: "Widerrufen" })).toHaveCount(0);
  await expect(row.getByRole("link", { name: `Key „${keyName}“ bearbeiten` })).toHaveCount(0);

  // Endgültig löschen
  await row.getByRole("button", { name: "Löschen", exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Deine Keys" })).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("API-Key bearbeiten: Zugriffe, Transfer-Recht und Name ändern — der Key bleibt gleich", async ({ page }) => {
  const id = uid();
  const project = `E2E Key bearbeiten ${id}`;
  const topicA = `Alpha ${id}`;
  const topicB = `Beta ${id}`;
  const keyName = `Bearbeitbar ${id}`;
  const renamed = `Umbenannt ${id}`;
  await loginAsAdmin(page);
  await createProject(page, project);
  await createTopic(page, topicA);
  await createTopic(page, topicB);

  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name", { exact: true }).fill(keyName);
  await (await topicAccess(page, project, topicA)).selectOption("READ");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const plain = (await page.getByTestId("new-api-key").textContent()) ?? "";
  expect(plain).toMatch(/^dbk_/);
  const prefix = plain.slice(0, 16);

  // Bearbeiten: aktuelle Zugriffe vorausgewählt, Hinweis „Key bleibt gleich“
  await page.getByTestId(`api-key-${keyName}`).getByRole("link", { name: `Key „${keyName}“ bearbeiten` }).click();
  await expect(page).toHaveURL(/\/einstellungen\/api-keys\/[^/?]+$/);
  await expect(page.getByRole("heading", { name: "Key bearbeiten" })).toBeVisible();
  await expect(page.getByText("Der Key selbst bleibt gleich")).toBeVisible();
  await expect(page.getByText(prefix)).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(keyName);
  await expect(page.getByLabel(`Zugriff auf Topic ${topicA}`)).toHaveValue("READ");
  await expect(page.getByLabel(`Zugriff auf Topic ${topicB}`)).toHaveValue("");
  await expect(page.getByLabel("Transfer (persönliche Ablage)")).toHaveValue("NONE");

  // Ohne Zugriff und ohne Transfer geht es nicht; die Auswahl bleibt stehen
  await page.getByLabel(`Zugriff auf Topic ${topicA}`).selectOption("");
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(formAlert(page)).toContainText("Mindestens ein Projekt oder Topic");
  await expect(page.getByLabel(`Zugriff auf Topic ${topicA}`)).toHaveValue("");

  // Lesen → Schreiben, Topic hinzufügen, Transfer-Recht, Name
  await page.getByLabel(`Zugriff auf Topic ${topicA}`).selectOption("WRITE");
  await page.getByLabel(`Zugriff auf Topic ${topicB}`).selectOption("READ");
  await page.getByLabel("Transfer (persönliche Ablage)").selectOption("SEND");
  await page.getByLabel("Name", { exact: true }).fill(renamed);
  await page.getByRole("button", { name: "Änderungen speichern" }).click();

  await expect(page).toHaveURL(/\/einstellungen\/api-keys\?gespeichert=/);
  await expect(page.getByTestId("api-key-saved")).toContainText(`Key „${renamed}“ gespeichert`);
  await expect(page.getByTestId(`api-key-${keyName}`)).toHaveCount(0);
  const row = page.getByTestId(`api-key-${renamed}`);
  await expect(row).toContainText(prefix);
  await expect(row).toContainText(`Schreiben: ${project} / ${topicA}`);
  await expect(row).toContainText(`Lesen: ${project} / ${topicB}`);
  await expect(row.getByTestId("api-key-transfer")).toHaveText("Transfer ablegen");
  await expect(row).toContainText("Zuletzt genutzt");
  // Der Klartext erscheint nicht erneut
  await expect(page.getByTestId("new-api-key")).toHaveCount(0);
  expect(await page.content()).not.toContain(plain);

  // Topic wieder entfernen
  await row.getByRole("link", { name: `Key „${renamed}“ bearbeiten` }).click();
  await expect(page.getByLabel(`Zugriff auf Topic ${topicA}`)).toHaveValue("WRITE");
  await expect(page.getByLabel("Transfer (persönliche Ablage)")).toHaveValue("SEND");
  await page.getByLabel(`Zugriff auf Topic ${topicA}`).selectOption("");
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByTestId("api-key-saved")).toBeVisible();
  const after = page.getByTestId(`api-key-${renamed}`);
  await expect(after).toContainText(`Lesen: ${project} / ${topicB}`);
  await expect(after).not.toContainText(topicA);
  expect(await page.content()).not.toContain(plain);

  // Derselbe Key funktioniert weiter — jetzt nur lesend, mit „ablegen“
  const res = await page.request.post("/api/mcp", {
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${plain}` },
    data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  expect(res.status()).toBe(200);
  const tools = ((await res.json()) as { result?: { tools?: Array<{ name: string }> } }).result?.tools?.map((t) => t.name) ?? [];
  expect(tools).toContain("search");
  expect(tools).toContain("send_to_devices");
  expect(tools).not.toContain("create_note");
});

test("API-Key: Schalter „Darf Topics anlegen“ beim Anlegen und Bearbeiten, Werkzeug create_topic", async ({ page }) => {
  const id = uid();
  const project = `E2E Topic-Key ${id}`;
  const keyName = `Topics ${id}`;
  await loginAsAdmin(page);
  await createProject(page, project);

  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name", { exact: true }).fill(keyName);
  await page.getByLabel(`Zugriff auf Projekt ${project}`).selectOption("WRITE");
  await expect(page.getByLabel("Darf Topics anlegen")).not.toBeChecked();
  await page.getByLabel("Darf Topics anlegen").check();
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const plain = (await page.getByTestId("new-api-key").textContent()) ?? "";
  const row = page.getByTestId(`api-key-${keyName}`);
  await expect(row.getByTestId("api-key-topic-create")).toHaveText("Topics anlegen");

  const tools = async () => {
    const res = await page.request.post("/api/mcp", {
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${plain}` },
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    return ((await res.json()) as { result?: { tools?: Array<{ name: string }> } }).result?.tools?.map((t) => t.name) ?? [];
  };
  expect(await tools()).toContain("create_topic");

  // Bearbeiten: Schalter vorausgewählt, ausschalten → Werkzeug weg
  await row.getByRole("link", { name: `Key „${keyName}“ bearbeiten` }).click();
  await expect(page.getByLabel("Darf Topics anlegen")).toBeChecked();
  await page.getByLabel("Darf Topics anlegen").uncheck();
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByTestId("api-key-saved")).toBeVisible();
  await expect(page.getByTestId(`api-key-${keyName}`).getByTestId("api-key-topic-create")).toHaveCount(0);
  expect(await tools()).not.toContain("create_topic");
});

test("Rechteauswahl: Filter findet Projekte und Topics; weggefilterte Rechte bleiben beim Speichern", async ({ page }) => {
  const id = uid();
  const projectA = `E2E Filter Ahorn ${id}`;
  const projectB = `E2E Filter Birke ${id}`;
  const topicB = `Blatt ${id}`;
  const keyName = `Gefiltert ${id}`;
  await loginAsAdmin(page);
  await createProject(page, projectA);
  await createProject(page, projectB);
  await createTopic(page, topicB);

  await untilLive(page, () => page.goto("/einstellungen/api-keys"));
  const filter = page.getByTestId("scope-filter");
  const summary = page.getByTestId("scope-summary");
  const selectA = page.getByLabel(`Zugriff auf Projekt ${projectA}`);
  const selectTopic = page.getByLabel(`Zugriff auf Topic ${topicB}`);
  await expect(summary).toHaveText("Noch nichts ausgewählt.");
  await expect(selectTopic).toBeHidden();

  // Projekt nach Namen, Groß/Klein egal
  await filter.fill(`AHORN ${id}`);
  await expect(selectA).toBeVisible();
  await expect(page.getByLabel(`Zugriff auf Projekt ${projectB}`)).toBeHidden();
  await selectA.selectOption("WRITE");

  // Topic nach Namen: Projekt klappt auf, das andere verschwindet, sein Recht bleibt in der Zusammenfassung
  await filter.fill(topicB);
  await expect(selectTopic).toBeVisible();
  await expect(selectA).toBeHidden();
  await selectTopic.selectOption("READ");
  await expect(summary).toHaveText(`2 ausgewählt: ${projectA} (Schreiben), ${projectB} / ${topicB} (Lesen)`);

  // Enter im Suchfeld sendet nicht ab
  await page.getByLabel("Name", { exact: true }).fill(keyName);
  await filter.press("Enter");
  await expect(page.getByTestId("new-api-key")).toHaveCount(0);

  await page.getByRole("button", { name: "Key anlegen" }).click();
  await expect(page.getByTestId("new-api-key")).toHaveText(/^dbk_/);
  // Nach dem Anlegen ist die ganze Auswahl zurückgesetzt
  await expect(summary).toHaveText("Noch nichts ausgewählt.");
  await expect(filter).toHaveValue("");
  await expect(selectA).toHaveValue("");
  await expect(selectTopic).toBeHidden();

  const row = page.getByTestId(`api-key-${keyName}`);
  await expect(row.getByTestId("api-key-write")).toHaveText(`Schreiben: ${projectA}`);
  await expect(row.getByTestId("api-key-read")).toHaveText(`Lesen: ${projectB} / ${topicB}`);

  // Bearbeiten: alles weggefiltert, nur der Name geändert — beide Rechte bleiben
  await row.getByRole("link", { name: `Key „${keyName}“ bearbeiten` }).click();
  await expect(page.getByRole("heading", { name: "Key bearbeiten" })).toBeVisible();
  await expect(selectTopic).toBeVisible();
  await filter.fill(`gibt es nicht ${id}`);
  await expect(page.getByText("Kein Projekt oder Topic passt zur Suche.")).toBeVisible();
  await expect(selectA).toBeHidden();
  await expect(selectTopic).toBeHidden();
  await expect(summary).toContainText("2 ausgewählt");
  await page.getByLabel("Name", { exact: true }).fill(`${keyName} neu`);
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByTestId("api-key-saved")).toBeVisible();
  const after = page.getByTestId(`api-key-${keyName} neu`);
  await expect(after.getByTestId("api-key-write")).toHaveText(`Schreiben: ${projectA}`);
  await expect(after.getByTestId("api-key-read")).toHaveText(`Lesen: ${projectB} / ${topicB}`);
});

test("Alle inaktiven Keys löschen: Rückfrage nennt die Zahl, aktive bleiben", async ({ page, browser }) => {
  // Eigene Person: Der geteilte Admin hat in parallelen Specs weitere Keys.
  const { user } = await freshUser(page, browser, "keys");
  const names = ["Eins", "Zwei", "Bleibt"];
  await untilLive(user, () => user.goto("/einstellungen/api-keys"));
  for (const name of names) {
    await user.getByLabel("Name", { exact: true }).fill(name);
    await user.getByLabel("Transfer (persönliche Ablage)").selectOption("SEND");
    await user.getByRole("button", { name: "Key anlegen" }).click();
    await expect(user.getByTestId(`api-key-${name}`)).toBeVisible();
    // Erst weiter, wenn das Formular geleert ist
    await expect(user.getByLabel("Name", { exact: true })).toHaveValue("");
  }
  for (const name of ["Eins", "Zwei"]) {
    user.once("dialog", (d) => void d.accept());
    await user.getByTestId(`api-key-${name}`).getByRole("button", { name: "Widerrufen" }).click();
    await expect(user.getByTestId("inactive-api-key-list").getByTestId(`api-key-${name}`)).toContainText("widerrufen");
  }

  await expand(user, "inactive-api-keys");
  let question = "";
  user.once("dialog", (d) => {
    question = d.message();
    void d.accept();
  });
  await user.getByRole("button", { name: "Alle inaktiven löschen" }).click();
  await expect(user.getByTestId("inactive-api-keys")).toHaveCount(0);
  expect(question).toContain("Alle 2 inaktiven Keys endgültig löschen?");
  await expect(user.getByTestId("api-key-list").getByTestId("api-key-Bleibt")).toBeVisible();
  await user.reload();
  await expect(user.getByTestId("api-key-Bleibt")).toBeVisible();
  await expect(user.getByTestId("api-key-Eins")).toHaveCount(0);
  await user.context().close();
});

test("@pflicht Adresse des KI-Connectors in der Verwaltung, Anzeige auf der API-Key-Seite", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/verwaltung");
  const box = page.getByTestId("connector-settings");
  const input = box.getByLabel("Adresse");
  try {
    // Nur https — javascript: und http werden abgelehnt (Prüfung im Server)
    for (const bad of ["javascript:alert(1)", "http://gw.example.org/brain"]) {
      await input.fill(bad);
      await box.getByRole("button", { name: "Speichern" }).click();
      await expect(box.locator("[role=alert]")).toContainText("https://");
      // Erst weiter, wenn die Action wirklich fertig ist (die Meldung steht ab
      // dem zweiten Durchgang schon da). Die abgelehnte Eingabe bleibt stehen
      // (ActionForm setzt nur nach Erfolg zurück).
      await expect(box.getByRole("button", { name: "Speichern" })).toBeEnabled();
      await expect(input).toHaveValue(bad);
    }
    await input.fill("https://gw.example.org/brain");
    await box.getByRole("button", { name: "Speichern" }).click();
    await expect(box.getByText("Adresse gespeichert.")).toBeVisible();

    await page.goto("/einstellungen/api-keys");
    await page.getByText("claude.ai, Claude Desktop und Handy (Connector)").click();
    await expect(page.getByTestId("mcp-connector-url")).toContainText("https://gw.example.org/brain");
  } finally {
    await page.goto("/verwaltung");
    await page.getByTestId("connector-settings").getByLabel("Adresse").fill("");
    await page.getByTestId("connector-settings").getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByTestId("connector-settings").getByText("Adresse entfernt")).toBeVisible();
  }
  await page.goto("/einstellungen/api-keys");
  await page.getByText("claude.ai, Claude Desktop und Handy (Connector)").click();
  await expect(page.getByTestId("mcp-connector-missing")).toBeVisible();
});
