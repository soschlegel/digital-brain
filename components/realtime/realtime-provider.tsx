"use client";

/**
 * Echtzeitkanal im Browser: EINE WebSocket-Verbindung je Tab (`/api/ws`),
 * automatisches Wiederverbinden mit Backoff, eigenes Lebenszeichen
 * (ping/pong), damit auch eine still gestorbene Verbindung (Standby, WLAN-
 * Wechsel) auffällt.
 *
 *   useRealtime("drop.created", (data, event) => …)   Ereignis abonnieren
 *   useRealtimeStatus()                               "connecting" | "open" | "closed" | "unavailable"
 *   useRealtimeConnect(({ initial }) => …)            nach jedem (Wieder-)Verbinden
 *                                                     und bei „resync“ → Stand neu laden
 *
 * Ohne Provider sind die Hooks wirkungslos (Status "unavailable") — wer
 * damit rechnen muss, behält einen Rückfall (z. B. Abfrage im Takt).
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { RealtimeEvents, RealtimeEventType } from "@/lib/realtime/events";
import type { RealtimeEventMessage, ServerMessage } from "@/lib/realtime/protocol";

export type RealtimeStatus = "connecting" | "open" | "closed" | "unavailable";
type EventListener = (event: RealtimeEventMessage) => void;
type ConnectListener = (info: { initial: boolean }) => void;

type RealtimeApi = {
  subscribe(type: string, fn: EventListener): () => void;
  onConnect(fn: ConnectListener): () => void;
};

const RealtimeContext = createContext<RealtimeApi | null>(null);
const RealtimeStatusContext = createContext<RealtimeStatus>("unavailable");

const PING_EVERY_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;
const MAX_BACKOFF_MS = 30_000;

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const listeners = useRef(new Map<string, Set<EventListener>>());
  const connectListeners = useRef(new Set<ConnectListener>());

  useEffect(() => {
    let ws: WebSocket | null = null;
    let stopped = false;
    let attempt = 0;
    let everOpened = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let pongTimer: ReturnType<typeof setTimeout> | undefined;

    const fireConnect = (initial: boolean) => {
      for (const fn of [...connectListeners.current]) {
        try {
          fn({ initial });
        } catch (err) {
          console.error("[realtime]", err);
        }
      }
    };
    const dispatch = (event: RealtimeEventMessage) => {
      for (const key of [event.type, "*"]) {
        for (const fn of [...(listeners.current.get(key) ?? [])]) {
          try {
            fn(event);
          } catch (err) {
            console.error("[realtime]", err);
          }
        }
      }
    };
    const stopPing = () => {
      clearInterval(pingTimer);
      clearTimeout(pongTimer);
      pingTimer = pongTimer = undefined;
    };
    const schedule = () => {
      if (stopped) return;
      clearTimeout(retryTimer);
      attempt += 1;
      const base = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(attempt - 1, 5));
      retryTimer = setTimeout(connect, base * (0.75 + Math.random() * 0.5));
    };
    /** Verbindung aufgeben (ohne auf den Schließ-Handshake zu warten) und neu planen. */
    const abandon = (sock: WebSocket) => {
      if (ws !== sock) return;
      ws = null;
      stopPing();
      sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
      try {
        sock.close();
      } catch {
        // egal
      }
      setStatus("closed");
      schedule();
    };
    const startPing = (sock: WebSocket) => {
      stopPing();
      pingTimer = setInterval(() => {
        if (sock.readyState !== WebSocket.OPEN) return;
        sock.send(JSON.stringify({ type: "ping" }));
        clearTimeout(pongTimer);
        pongTimer = setTimeout(() => abandon(sock), PONG_TIMEOUT_MS);
      }, PING_EVERY_MS);
    };
    function connect() {
      if (stopped || ws) return;
      clearTimeout(retryTimer);
      setStatus("connecting");
      let sock: WebSocket;
      try {
        sock = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/ws`);
      } catch {
        setStatus("closed");
        schedule();
        return;
      }
      ws = sock;
      sock.onmessage = (e) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(e.data)) as ServerMessage;
        } catch {
          return;
        }
        if (msg.type === "hello") {
          attempt = 0;
          setStatus("open");
          startPing(sock);
          const initial = !everOpened;
          everOpened = true;
          fireConnect(initial);
        } else if (msg.type === "event") {
          dispatch(msg.event);
        } else if (msg.type === "pong") {
          clearTimeout(pongTimer);
        } else if (msg.type === "resync") {
          fireConnect(false);
        }
      };
      sock.onclose = () => abandon(sock);
      sock.onerror = () => undefined; // close folgt
    }
    const wake = () => {
      if (stopped || ws) return;
      attempt = 0;
      connect();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") wake();
    };

    connect();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      stopPing();
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", onVisible);
      const sock = ws;
      ws = null;
      if (sock) {
        sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
        sock.close(1000);
      }
    };
  }, []);

  // Stabil über Statuswechsel hinweg, damit Abonnements nicht neu entstehen.
  const api = useMemo<RealtimeApi>(
    () => ({
      subscribe(type, fn) {
        const set = listeners.current.get(type) ?? new Set<EventListener>();
        set.add(fn);
        listeners.current.set(type, set);
        return () => set.delete(fn);
      },
      onConnect(fn) {
        connectListeners.current.add(fn);
        return () => connectListeners.current.delete(fn);
      },
    }),
    [],
  );

  return (
    <RealtimeContext.Provider value={api}>
      <RealtimeStatusContext.Provider value={status}>{children}</RealtimeStatusContext.Provider>
    </RealtimeContext.Provider>
  );
}

/** Ereignis abonnieren; der Handler darf sich bei jedem Rendern ändern. */
export function useRealtime<T extends RealtimeEventType>(
  type: T | "*",
  handler: (data: RealtimeEvents[T], event: RealtimeEventMessage<T>) => void,
): void {
  const ctx = useContext(RealtimeContext);
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  const subscribe = ctx?.subscribe;
  useEffect(() => {
    if (!subscribe) return;
    return subscribe(type, (event) => ref.current(event.data as RealtimeEvents[T], event as RealtimeEventMessage<T>));
  }, [subscribe, type]);
}

export function useRealtimeStatus(): RealtimeStatus {
  return useContext(RealtimeStatusContext);
}

/** Nach jedem (Wieder-)Verbinden und bei „resync“ — verpasste Ereignisse durch Neuladen ausgleichen. */
export function useRealtimeConnect(handler: (info: { initial: boolean }) => void): void {
  const ctx = useContext(RealtimeContext);
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  const onConnect = ctx?.onConnect;
  useEffect(() => {
    if (!onConnect) return;
    return onConnect((info) => ref.current(info));
  }, [onConnect]);
}
