/**
 * Diktieren in der Schnelleingabe (docs/komponenten/schnelleingang.md#diktieren)
 * im Handy-Profil. Die Web Speech API gibt es in Playwright/Chromium nicht
 * verlässlich — eine Attrappe (page.addInitScript) ersetzt sie und wird aus
 * dem Test gesteuert: Ereignisfolgen wie auf Android (Zwischenstände,
 * doppelte Endergebnisse, Sitzungsende nach Sprechpause mit Neustart) und
 * Fehlerfälle. Die Zusammenführung selbst prüft tests/misc/dictation.test.ts.
 *
 * Eigene Nutzer ohne festen Eingang — Diktieren hängt nicht daran.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { createProject, devLogin, HOME_URL, inviteUser, loginAsAdmin, uid } from "./support/helpers";

const pixel = devices["Pixel 7"];
test.use({
  viewport: { width: 390, height: 844 },
  userAgent: pixel.userAgent,
  deviceScaleFactor: pixel.deviceScaleFactor,
  isMobile: true,
  hasTouch: true,
});

type FakeResult = { t: string; f: boolean; c?: number };

/** Attrappe von (webkit)SpeechRecognition; `window.__speech` steuert die jeweils letzte Sitzung. */
function installFakeSpeech() {
  type Rec = {
    onstart: (() => void) | null;
    onresult: ((e: unknown) => void) | null;
    onerror: ((e: unknown) => void) | null;
    onend: (() => void) | null;
    running: boolean;
    lang: string;
    continuous: boolean;
  };
  const state = { sessions: [] as Rec[], starts: 0 };
  const current = () => state.sessions[state.sessions.length - 1];
  const end = (r: Rec | undefined) => {
    if (!r || !r.running) return;
    r.running = false;
    r.onend?.();
  };
  class FakeRecognition {
    lang = "";
    continuous = false;
    interimResults = false;
    maxAlternatives = 1;
    onstart: (() => void) | null = null;
    onresult: ((e: unknown) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    onend: (() => void) | null = null;
    running = false;
    start() {
      state.starts++;
      this.running = true;
      state.sessions.push(this as unknown as Rec);
      setTimeout(() => this.onstart?.(), 0);
    }
    stop() {
      setTimeout(() => end(this as unknown as Rec), 0);
    }
    abort() {
      end(this as unknown as Rec);
    }
  }
  const w = window as unknown as Record<string, unknown>;
  w.SpeechRecognition = FakeRecognition;
  w.webkitSpeechRecognition = FakeRecognition;
  w.__speech = {
    get starts() {
      return state.starts;
    },
    get lang() {
      return current()?.lang;
    },
    result(resultIndex: number, list: FakeResult[]) {
      const results = list.map((r) => Object.assign([{ transcript: r.t, confidence: r.c ?? (r.f ? 0.9 : 0) }], { isFinal: r.f }));
      current()?.onresult?.({ resultIndex, results });
    },
    /** Sitzung endet von selbst (Android nach einer Sprechpause). */
    pause() {
      end(current());
    },
    error(code: string) {
      const r = current();
      r?.onerror?.({ error: code });
      end(r);
    },
  };
}

function removeSpeech() {
  const w = window as unknown as Record<string, unknown>;
  delete w.SpeechRecognition;
  delete w.webkitSpeechRecognition;
}

const speech = {
  result: (page: Page, resultIndex: number, list: FakeResult[]) => page.evaluate(([i, l]) => (window as unknown as { __speech: { result: (i: number, l: unknown) => void } }).__speech.result(i as number, l), [resultIndex, list] as const),
  pause: (page: Page) => page.evaluate(() => (window as unknown as { __speech: { pause: () => void } }).__speech.pause()),
  error: (page: Page, code: string) => page.evaluate((c) => (window as unknown as { __speech: { error: (c: string) => void } }).__speech.error(c), code),
  starts: (page: Page) => page.evaluate(() => (window as unknown as { __speech: { starts: number } }).__speech.starts),
  lang: (page: Page) => page.evaluate(() => (window as unknown as { __speech: { lang?: string } }).__speech.lang),
};

async function newUser(page: Page, prefix: string): Promise<void> {
  const email = `${prefix}-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await page.context().clearCookies();
  await devLogin(page, email);
  await expect(page).toHaveURL(HOME_URL);
}

test("Diktieren: Text läuft live ins Feld, Android-Neustart ohne Dubletten, gesichert erst mit dem Knopf @pflicht", async ({ page }) => {
  await page.addInitScript(installFakeSpeech);
  await newUser(page, "diktat");
  await createProject(page, `Diktat ${uid()}`);
  await page.goto("/?schnellnotiz=1");
  const form = page.getByTestId("quick-note");
  const text = form.locator("#quick-note-content");
  await text.fill("Merken:");

  // Knopf erst nach dem Mounten, mindestens 44 px hoch
  const start = form.getByTestId("dictation-start");
  await expect(start).toBeVisible();
  expect((await start.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Tipp auf „Diktieren“: Feld verliert den Fokus (keine Bildschirmtastatur)
  await start.tap();
  await expect(form.getByTestId("dictation-running")).toContainText("Diktat läuft");
  await expect(text).not.toBeFocused();
  expect(await speech.lang(page)).toBe("de-DE");

  // Zwischenstände ersetzen sich laufend und sind als vorläufig erkennbar
  await speech.result(page, 0, [{ t: "einkaufen", f: false }]);
  await expect(text).toHaveValue("Merken: einkaufen");
  await expect(form.getByTestId("dictation-state")).toContainText("erkennt");
  await speech.result(page, 0, [{ t: "einkaufen Milch", f: false }]);
  // Android: Endergebnis doppelt gemeldet
  await speech.result(page, 0, [{ t: "einkaufen Milch", f: true }]);
  await speech.result(page, 0, [{ t: "einkaufen Milch", f: true }]);
  await expect(text).toHaveValue("Merken: einkaufen Milch");
  await expect(form.getByTestId("dictation-state")).toContainText("hört zu");

  // Sprechpause: Sitzung endet von selbst → neue Sitzung, Text hängt an
  await speech.pause(page);
  await expect.poll(() => speech.starts(page)).toBe(2);
  await speech.result(page, 0, [{ t: "und Brot", f: true, c: 0 }]);
  await speech.result(page, 1, [{ t: "und Brot", f: true, c: 0 }, { t: "und Brot", f: true, c: 0.8 }]);
  await expect(text).toHaveValue("Merken: einkaufen Milch und Brot");

  // Stopp: Text bleibt, nichts gesichert
  await form.getByTestId("dictation-stop").tap();
  await expect(form.getByTestId("dictation-running")).toHaveCount(0);
  await expect(text).toHaveValue("Merken: einkaufen Milch und Brot");
  await expect(page.getByTestId("quick-note-done")).toHaveCount(0);

  // Korrigieren, dann erst sichern
  await text.fill("Merken: Einkaufen, Milch und Brot");
  await form.getByRole("button", { name: "Notiz anlegen" }).tap();
  await expect(page.getByTestId("quick-note-done")).toContainText("angelegt");
  await expect(text).toHaveValue("");
});

test("Diktieren: Fehlermeldungen, Verknüpfung hebt den Knopf hervor, auch bei Aufgaben", async ({ page }) => {
  await page.addInitScript(installFakeSpeech);
  await newUser(page, "diktat-fehler");
  await createProject(page, `Diktat ${uid()}`);

  // Verknüpfung „Diktieren“: kein automatischer Start, kein Fokus, aber Hinweis
  await page.goto("/?schnellnotiz=1&sprache=1");
  const form = page.getByTestId("quick-note");
  await expect(form.getByTestId("dictation-hint")).toBeVisible();
  await expect(form.locator("#quick-note-content")).not.toBeFocused();
  expect(await speech.starts(page)).toBe(0);

  // Keine Erlaubnis
  await form.getByTestId("dictation-start").tap();
  await speech.error(page, "not-allowed");
  await expect(form.getByTestId("dictation-error")).toContainText("Kein Zugriff aufs Mikrofon");

  // Kein Netz
  await form.getByTestId("dictation-start").tap();
  await speech.error(page, "network");
  await expect(form.getByTestId("dictation-error")).toContainText("nicht erreichbar");

  // Nichts verstanden: nach drei stillen Sitzungen ist Schluss
  await form.getByTestId("dictation-start").tap();
  for (let i = 0; i < 3; i++) {
    await expect.poll(() => speech.starts(page)).toBe(3 + i);
    await speech.error(page, "no-speech");
  }
  await expect(form.getByTestId("dictation-error")).toContainText("Nichts verstanden");

  // Aufgabe: Diktieren ebenso
  await form.getByTestId("quick-kind-aufgabe").check({ force: true });
  await form.getByTestId("dictation-start").tap();
  await speech.result(page, 0, [{ t: "Schornsteinfeger anrufen", f: true }]);
  await expect(form.locator("#quick-note-content")).toHaveValue("Schornsteinfeger anrufen");
});

test("Diktieren: ohne Spracherkennung im Browser kein Knopf", async ({ page }) => {
  await page.addInitScript(removeSpeech);
  await newUser(page, "diktat-ohne");
  // Ohne Projekt zeigt die Übersicht das Willkommen statt der Schnelleingabe.
  await createProject(page, `Diktat ${uid()}`);
  await page.goto("/?schnellnotiz=1");
  await expect(page.getByTestId("quick-note")).toBeVisible();
  await expect(page.getByTestId("dictation-start")).toHaveCount(0);
});
