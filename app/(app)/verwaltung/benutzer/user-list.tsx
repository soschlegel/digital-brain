"use client";

import type { UserStatus } from "@/lib/generated/prisma/browser";
import { useState } from "react";

import { USER_STATUS_LABEL } from "@/components/labels";
import { matchesUserFilter } from "@/lib/users/filter";

export type UserRow = {
  id: string;
  email: string;
  /** E-Mail und Name, klein geschrieben — wonach das Suchfeld filtert. */
  search: string;
  status: UserStatus;
  /** Die fertig (auf dem Server) gerenderte Zeile. */
  node: React.ReactNode;
};

/** Gesperrte stehen in einer eigenen Sektion, der Statusfilter kennt sie deshalb nicht. */
const STATUSES = (Object.keys(USER_STATUS_LABEL) as UserStatus[]).filter((s) => s !== "BLOCKED");

function Rows({ rows, testId }: { rows: UserRow[]; testId: string }) {
  return (
    <ul className="flex flex-col divide-y divide-line" data-testid={testId}>
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-3 py-2" data-testid={`user-${r.email}`}>
          {r.node}
        </li>
      ))}
    </ul>
  );
}

/**
 * Nutzerliste mit Suche (Name/E-Mail) und Filter nach Status — clientseitig,
 * die Liste kommt vollständig vom Server (Admins only, überschaubar groß).
 * Gesperrte Nutzer stehen darunter in einer eingeklappten Sektion
 * (`<details>`, geht auch ohne JavaScript); die Suche gilt auch dort.
 */
export function UserList({ rows }: { rows: UserRow[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<UserStatus | "">("");
  const main = rows.filter((r) => r.status !== "BLOCKED");
  const blocked = rows.filter((r) => r.status === "BLOCKED");
  const visible = main.filter((r) => matchesUserFilter(r, query, status));
  const visibleBlocked = blocked.filter((r) => matchesUserFilter(r, query, ""));
  const filtered = visible.length !== main.length;

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <label className="label" htmlFor="user-filter-query">
            Nutzer suchen
          </label>
          <input
            id="user-filter-query"
            type="search"
            className="input"
            placeholder="Name oder E-Mail-Adresse"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </div>
        <div>
          <label className="label" htmlFor="user-filter-status">
            Status
          </label>
          <select id="user-filter-status" className="input" value={status} onChange={(e) => setStatus(e.target.value as UserStatus | "")}>
            <option value="">Alle</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {USER_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted" role="status" data-testid="user-filter-count">
        {filtered ? `${visible.length} von ${main.length} Nutzern` : `${main.length} Nutzer`}
      </p>
      {visible.length === 0 ? (
        <p className="muted" data-testid="user-filter-empty">
          Keine Nutzer passen zum Filter.
        </p>
      ) : (
        <Rows rows={visible} testId="user-list" />
      )}
      {blocked.length > 0 && (
        <details className="rounded-md border border-line px-3 py-2" data-testid="blocked-users">
          <summary className="cursor-pointer text-sm font-medium">
            Gesperrte Nutzer ({visibleBlocked.length === blocked.length ? blocked.length : `${visibleBlocked.length} von ${blocked.length}`})
          </summary>
          <p className="mt-1 text-xs text-muted">Gesperrte können sich nicht anmelden; ihre API-Keys greifen nicht. Entsperren stellt den Zugang wieder her.</p>
          {visibleBlocked.length > 0 && <Rows rows={visibleBlocked} testId="blocked-user-list" />}
        </details>
      )}
    </>
  );
}
