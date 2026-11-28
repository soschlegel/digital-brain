import { expect, test } from "@playwright/test";

/**
 * Weiterleitungen des Servers müssen RELATIV sein. Eine absolute Adresse
 * bildete der Server aus seiner Lauschadresse — hinter einem Reverse-Proxy
 * landete der Browser nach der Anmeldung auf http://0.0.0.0:3000/….
 * Lokal fällt das nicht auf (Lauschadresse = aufgerufene Adresse), deshalb
 * hier die Kopfzeile selbst prüfen.
 */
function expectRelative(location: string | undefined) {
  expect(location, "Location fehlt").toBeTruthy();
  expect(location!.startsWith("/"), `Location ist nicht relativ: ${location}`).toBe(true);
  expect(location!.startsWith("//")).toBe(false);
}

// Der Proxy (proxy.ts) darf nur absolut weiterleiten — dann aber auf die
// öffentliche Adresse, nie auf die Lauschadresse (0.0.0.0).
test("ohne Sitzung: Weiterleitung zur Anmeldung zeigt auf die öffentliche Adresse", async ({ request, baseURL }) => {
  const res = await request.get("/projekte", { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  const location = res.headers()["location"];
  expect(location).not.toContain("0.0.0.0");
  expect(location.startsWith("/") || location.startsWith(`${new URL(baseURL!).origin}/`), `Location: ${location}`).toBe(true);
  expect(location).toContain("/login");
});

test("Weiche nach der Anmeldung leitet relativ weiter", async ({ request }) => {
  const res = await request.get("/login/weiter?ziel=%2Fsuche", { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expectRelative(res.headers()["location"]);
});

test("Dev-Login leitet relativ weiter", async ({ request }) => {
  const res = await request.post("/api/dev-login", { form: { email: "niemand@example.test" }, maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expectRelative(res.headers()["location"]);
});
