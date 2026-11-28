import type { NextRequest } from "next/server";

import { handlers } from "@/lib/auth/auth";
import { clientIpFromRequest } from "@/lib/client-ip";
import { rateLimitResponse } from "@/lib/rate-limit";

/**
 * Auth.js. Anmelde-Start (`/signin/…`) und OAuth-Rückruf (`/callback/…`)
 * sind je Client-Adresse begrenzt (lib/rate-limit.ts, Regel `auth`) —
 * Sitzungsabfragen, CSRF-Token und Abmelden nicht.
 */
function limited(req: NextRequest): Response | null {
  if (!/^\/api\/auth\/(?:signin|callback)(?:\/|$)/.test(req.nextUrl.pathname)) return null;
  return rateLimitResponse("auth", clientIpFromRequest(req));
}

export async function GET(req: NextRequest) {
  return limited(req) ?? handlers.GET(req);
}

export async function POST(req: NextRequest) {
  return limited(req) ?? handlers.POST(req);
}
