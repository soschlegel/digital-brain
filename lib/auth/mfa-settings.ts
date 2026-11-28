/** Instanzweiter Schalter "MFA für alle Pflicht" (Tabelle InstanceSetting). */
import { prisma, type Db } from "@/lib/prisma";

export const MFA_REQUIRED_KEY = "mfa.required";

export async function isMfaRequired(db: Db = prisma): Promise<boolean> {
  const row = await db.instanceSetting.findUnique({ where: { key: MFA_REQUIRED_KEY } });
  return row?.value === true;
}
