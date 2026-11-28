/**
 * README im Repo: relative Bilder und Links werden im selben Ref aufgelöst.
 * Bilder inline nur als Rasterformat (kein SVG), kein Ausbruch aus dem Repo.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test } from "@playwright/test";

import { gitWorkspace } from "./support/git";
import { createProject, loginAsAdmin, uid } from "./support/helpers";

const ws = gitWorkspace("e2e-readme-");
test.afterAll(() => ws.cleanup());

// 1×1-PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("README: relative Bilder und Links im selben Ref, SVG und Ausbruch blockiert", async ({ page }) => {
  test.setTimeout(120_000);
  // Quelle: lokales Repo (Spiegel über die E2E-Freigabe)
  const src = path.join(ws.work, `quelle-${uid()}`);
  await ws.gitOk(["init", "-q", src]);
  ws.write(
    src,
    "README.md",
    [
      "# Bilderbuch",
      "",
      "![Logo](bilder/logo.png)",
      "",
      "![Vektor](bilder/logo.svg)",
      "",
      "![Ausbruch](../../geheim.png)",
      "",
      "[Anleitung](docs/anleitung.md) · [Ordner](docs/) · [Draußen](../../etc/passwd) · [Extern](https://example.org/)",
    ].join("\n"),
  );
  ws.write(src, "bilder/logo.png", PNG);
  ws.write(src, "bilder/logo.svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  ws.write(src, "docs/anleitung.md", "# Anleitung\n\n![Wieder das Logo](../bilder/logo.png)\n\n[Zurück](../README.md)\n");
  await ws.gitOk(["add", "-A"], src);
  await ws.gitOk(["commit", "-q", "-m", "Bilder"], src);

  await loginAsAdmin(page);
  await createProject(page, `E2E README ${uid()}`);
  const projectUrl = page.url();
  await page.goto(`${projectUrl}/repos`);
  await page.getByLabel("Spiegel eines externen Repos (nur lesen)").check();
  await page.getByLabel("Name", { exact: true }).fill("Bilderbuch");
  await page.getByLabel("Quell-URL (nur https://)").fill(pathToFileURL(src).toString());
  await page.getByRole("button", { name: "Repo anlegen" }).click();
  const readme = page.getByTestId("readme");
  await expect(readme).toContainText("Bilderbuch", { timeout: 60_000 });

  // Rasterbild: inline über den Rohinhalt, wird tatsächlich geladen
  const logo = readme.getByRole("img", { name: "Logo" });
  await expect(logo).toHaveAttribute("src", /\/api\/repos\/[^/]+\/raw\?ref=[0-9a-f]{40}&path=bilder%2Flogo\.png&anzeige=1$/);
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1);
  const res = await page.request.get((await logo.getAttribute("src"))!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
  expect(res.headers()["content-disposition"]).toMatch(/^inline;/);
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["content-security-policy"]).toContain("sandbox");

  // SVG und Ausbruch: kein <img>, nur Alternativtext; SVG auch mit anzeige=1 nur als Anhang
  await expect(readme.getByRole("img", { name: "Vektor" })).toHaveCount(0);
  await expect(readme.getByText("[Vektor]")).toBeVisible();
  await expect(readme.getByText("[Ausbruch]")).toBeVisible();
  const svg = await page.request.get(((await logo.getAttribute("src"))!).replace("logo.png", "logo.svg"));
  expect(svg.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect(svg.headers()["content-type"]).not.toContain("svg");

  // Links: Datei- bzw. Ordneransicht; Ausbruch bleibt Text; Extern bleibt extern
  await expect(readme.getByRole("link", { name: "Draußen" })).toHaveCount(0);
  await expect(readme.getByText("Draußen")).toBeVisible();
  await expect(readme.getByRole("link", { name: "Extern" })).toHaveAttribute("href", "https://example.org/");
  await expect(readme.getByRole("link", { name: "Ordner" })).toHaveAttribute("href", /\/repos\/bilderbuch\/baum\/docs$/);
  await readme.getByRole("link", { name: "Anleitung" }).click();
  await expect(page).toHaveURL(/\/repos\/bilderbuch\/datei\/docs\/anleitung\.md$/);
  const md = page.getByTestId("file-markdown");
  const again = md.getByRole("img", { name: "Wieder das Logo" });
  await expect(again).toHaveAttribute("src", /path=bilder%2Flogo\.png&anzeige=1$/);
  await expect.poll(() => again.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1);
  await md.getByRole("link", { name: "Zurück" }).click();
  await expect(page).toHaveURL(/\/repos\/bilderbuch\/datei\/README\.md$/);

  // Ordner-Link über die Dateiansicht landet in der Ordneransicht
  await page.goto(`${projectUrl}/repos/bilderbuch/datei/docs`);
  await expect(page).toHaveURL(/\/repos\/bilderbuch\/baum\/docs$/);
  await expect(page.getByTestId("tree")).toContainText("anleitung.md");
});
