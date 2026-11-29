"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { registerPushAction, unregisterPushAction } from "@/app/(app)/einstellungen/erinnerungen/actions";

type State =
  | "checking"
  /** Browser kann kein Web-Push. */
  | "unsupported"
  /** iPhone/iPad im Browser: Push nur als App vom Home-Bildschirm. */
  | "ios-install"
  /** Kein aktiver Service Worker (z. B. Entwicklungsserver). */
  | "no-worker"
  | "denied"
  | "off"
  | "on";

function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  if (!reg) return null;
  // Gerade installiert: auf den aktiven Worker warten (höchstens kurz).
  if (!reg.active) {
    await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 5000))]);
  }
  return reg.active ? reg : null;
}

/**
 * „Push auf diesem Gerät“: ein- und ausschalten. Die Berechtigung des
 * Browsers wird NUR nach dem Klick auf „Einschalten“ angefragt, nie beim
 * Laden. Ein Gerät gilt als eingeschaltet, wenn der Browser ein Abo hat UND
 * der Server es kennt (`knownEndpoints`, nur die eigenen).
 */
export function PushDevice({ publicKey, knownEndpoints }: { publicKey: string; knownEndpoints: string[] }) {
  const router = useRouter();
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const known = knownEndpoints.join("\n");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let next: State;
      if (!pushSupported()) next = isIos() && !isStandalone() ? "ios-install" : "unsupported";
      else if (isIos() && !isStandalone()) next = "ios-install";
      else if (Notification.permission === "denied") next = "denied";
      else {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        next = sub && known.split("\n").includes(sub.endpoint) ? "on" : reg ? "off" : "no-worker";
      }
      if (!cancelled) setState(next);
    })().catch(() => !cancelled && setState("unsupported"));
    return () => {
      cancelled = true;
    };
  }, [known]);

  async function enable() {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        setMessage({ ok: false, text: "Ohne Erlaubnis für Mitteilungen geht es nicht." });
        return;
      }
      const reg = await registration();
      if (!reg) {
        setState("no-worker");
        return;
      }
      let sub = await reg.pushManager.getSubscription();
      // Abo zu einem anderen Schlüssel (z. B. nach neuem Schlüsselpaar der Instanz): ersetzen.
      if (sub) {
        const current = sub.options.applicationServerKey;
        const same = current && btoa(String.fromCharCode(...new Uint8Array(current))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey;
        if (!same) {
          await sub.unsubscribe();
          sub = null;
        }
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      const json = sub.toJSON();
      const res = await registerPushAction({ endpoint: sub.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } });
      if (!res.ok) {
        await sub.unsubscribe().catch(() => undefined);
        setMessage({ ok: false, text: res.error ?? "Fehler." });
        return;
      }
      setState("on");
      setMessage({ ok: true, text: res.message ?? "Eingeschaltet." });
      router.refresh();
    } catch (err) {
      setMessage({ ok: false, text: `Push ließ sich nicht einschalten${err instanceof Error && err.message ? ` (${err.message})` : ""}.` });
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await unregisterPushAction(sub.endpoint);
        await sub.unsubscribe().catch(() => undefined);
      }
      setState("off");
      setMessage({ ok: true, text: "Push ist auf diesem Gerät ausgeschaltet." });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="push-device" data-state={state}>
      {state === "checking" && <p className="text-sm muted">Prüfe, ob dieser Browser Mitteilungen kann …</p>}
      {state === "unsupported" && (
        <p className="text-sm" data-testid="push-unsupported">
          Dieser Browser kann keine Push-Mitteilungen empfangen. Am Android-Handy klappt es mit Chrome (am besten als installierte App), am PC mit
          Chrome, Edge oder Firefox. Die Zusammenfassung „Heute“ auf der Übersicht siehst du trotzdem.
        </p>
      )}
      {state === "ios-install" && (
        <p className="text-sm" data-testid="push-ios">
          Auf iPhone und iPad gibt es Mitteilungen nur für Apps auf dem Home-Bildschirm: In Safari <strong>Teilen → Zum Home-Bildschirm</strong>, die App
          von dort öffnen und hier Push einschalten (ab iOS 16.4).
        </p>
      )}
      {state === "no-worker" && (
        <p className="text-sm" data-testid="push-no-worker">
          Die App ist in diesem Browser noch nicht vollständig geladen (kein Service Worker). Lade die Seite neu und versuche es noch einmal.
        </p>
      )}
      {state === "denied" && (
        <p className="text-sm" data-testid="push-denied">
          Mitteilungen sind für diese Seite im Browser blockiert. Erlaube sie in den Website-Einstellungen des Browsers (am Handy: lange auf das
          App-Symbol tippen → App-Info → Benachrichtigungen) und lade die Seite neu.
        </p>
      )}
      {state === "off" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">Auf diesem Gerät aus.</p>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void enable()} data-testid="push-enable">
            {busy ? "…" : "Push auf diesem Gerät einschalten"}
          </button>
        </div>
      )}
      {state === "on" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm" data-testid="push-on">
            Auf diesem Gerät eingeschaltet.
          </p>
          <button type="button" className="btn" disabled={busy} onClick={() => void disable()} data-testid="push-disable">
            {busy ? "…" : "Ausschalten"}
          </button>
        </div>
      )}
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "" : "text-danger"}`} data-testid="push-message">
          {message.text}
        </p>
      )}
    </div>
  );
}
