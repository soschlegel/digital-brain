import { PrismaAdapter } from "@auth/prisma-adapter";
import type { UserRole, UserStatus } from "@/lib/generated/prisma/client";
import NextAuth, { type DefaultSession } from "next-auth";
import type { Provider } from "next-auth/providers";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";

import { prisma } from "@/lib/prisma";

import { decideSignIn, normalizeEmail } from "./invite";
import { sessionGate } from "./mfa-policy";
import { isMfaRequired } from "./mfa-settings";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: UserRole;
      status: UserStatus;
    } & DefaultSession["user"];
  }
}

/** Anmeldeanbieter, die tatsächlich eingerichtet sind (für die Anmeldeseite). */
export function configuredProviders(): Array<{ id: "github" | "google"; name: string }> {
  const out: Array<{ id: "github" | "google"; name: string }> = [];
  if (process.env.AUTH_GITHUB_ID) out.push({ id: "github", name: "GitHub" });
  if (process.env.AUTH_GOOGLE_ID) out.push({ id: "google", name: "Google" });
  return out;
}

const providers: Provider[] = [];
if (process.env.AUTH_GITHUB_ID) {
  providers.push(
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID,
      clientSecret: process.env.AUTH_GITHUB_SECRET,
      // Der Nutzer existiert schon (Einladung) — ohne diese Option lehnte
      // Auth.js das Verknüpfen des ersten Kontos mit ihm ab. Unbedenklich,
      // weil nur bestätigte Adressen durchkommen (signIn-Callback).
      allowDangerousEmailAccountLinking: true,
    }),
  );
}
if (process.env.AUTH_GOOGLE_ID) {
  providers.push(
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      allowDangerousEmailAccountLinking: true,
    }),
  );
}

/**
 * Datenbank-Sitzungen (Tabelle Session): Sperren und Abmelden wirken sofort,
 * und der WebSocket-Server kann das Sitzungs-Cookie direkt in der Datenbank
 * prüfen. Der Dev-Login legt Sitzungen selbst an (app/api/dev-login).
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "database", maxAge: 30 * 24 * 60 * 60, updateAge: 24 * 60 * 60 },
  providers,
  trustHost: true,
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    /**
     * Nur Eingeladene: ein gültiges GitHub-/Google-Konto allein genügt nicht.
     * false hier verhindert, dass der Adapter einen Nutzer anlegt.
     */
    async signIn({ user, account, profile }) {
      const email = normalizeEmail(user.email);
      // Google meldet ausdrücklich, ob die Adresse bestätigt ist. GitHub
      // gibt nur bestätigte Adressen heraus (öffentliche bzw. primäre).
      const emailVerified =
        account?.provider === "google" ? (profile as { email_verified?: boolean } | undefined)?.email_verified === true : true;
      const known = email ? await prisma.user.findUnique({ where: { email }, select: { id: true, status: true, name: true, image: true } }) : null;
      const decision = decideSignIn({ email, emailVerified, known });
      if (!decision.ok) return false;

      await prisma.user.update({
        where: { id: known!.id },
        data: {
          status: "ACTIVE",
          lastLoginAt: new Date(),
          emailVerified: new Date(),
          name: known!.name ?? user.name ?? null,
          image: known!.image ?? user.image ?? null,
        },
      });
      return true;
    },

    /**
     * Antwort von /api/auth/session und auth(). Auth.js reicht hier die
     * ganze Datenbankzeile von Sitzung und Nutzer herein (Sitzungs-Token,
     * verschlüsseltes TOTP-Secret …) — deshalb ein neues Objekt mit nur den
     * nötigen Feldern. Halbe Sitzungen (MFA offen) bekommen keinen Nutzer.
     * Verbindlich prüft trotzdem lib/auth/session.ts, nicht auth().
     */
    async session({ session, user }) {
      const u = user as typeof user & { role: UserRole; status: UserStatus; totpEnabledAt: Date | null };
      const mfaVerifiedAt = (session as unknown as { mfaVerifiedAt?: Date | null }).mfaVerifiedAt ?? null;
      const gate = sessionGate({
        mfaVerifiedAt,
        totpEnabledAt: u.totpEnabledAt ?? null,
        mfaRequired: u.totpEnabledAt ? false : await isMfaRequired(),
      });
      if (gate !== "ok" || u.status === "BLOCKED") return { expires: session.expires } as unknown as typeof session;
      return {
        expires: session.expires,
        user: { id: u.id, email: u.email, name: u.name ?? null, image: u.image ?? null, role: u.role, status: u.status },
      } as typeof session;
    },
  },
});
