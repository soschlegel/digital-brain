"use client";

import type { UserStatus } from "@prisma/client";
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

const STATUSES = Object.keys(USER_STATUS_LABEL) as UserStatus[];

/**
 * Nutzerliste mit Suche (Name/E-Mail) und Filter nach Status — clientseitig,
 * die Liste kommt vollständig vom Server (Admins only, überschaubar groß).
 */
export function UserList({ rows }: { rows: UserRow[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<UserStatus | "">("");
  const visible = rows.filter((r) => matchesUserFilter(r, query, status));
  const filtered = visible.length !== rows.length;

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
        {filtered ? `${visible.length} von ${rows.length} Nutzern` : `${rows.length} Nutzer`}
      </p>
      {visible.length === 0 ? (
        <p className="muted" data-testid="user-filter-empty">
          Keine Nutzer passen zum Filter.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line" data-testid="user-list">
          {visible.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-2" data-testid={`user-${r.email}`}>
              {r.node}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
