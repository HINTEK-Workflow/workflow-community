import type { Prisma } from "@prisma/client";

/**
 * Ett konto som aldrig bekräftat sin e-post (granskningen 2026-12-23): anyone may register with an address they do not own. When the
 * address's real owner proves it – accepts an invitation sent to it, signs in with Google on it or resets the password by e-mail – the
 * account becomes theirs, and every way in that was added before goes: the password, two-factor, passkeys, linked sign-ins, sessions,
 * open links and push. `passwordHash` null = no password until the owner chooses one. Call only while emailVerifiedAt is null.
 */
export async function claimUnverifiedAccount(tx: Prisma.TransactionClient, userId: string, input: { passwordHash: string | null; now: Date }) {
  const { passwordHash, now } = input;
  await tx.userPasskey.deleteMany({ where: { userId } });
  await tx.userBackupCode.deleteMany({ where: { userId } });
  await tx.authAccount.deleteMany({ where: { userId } });
  await tx.pushSubscription.deleteMany({ where: { userId } });
  await tx.oAuthAuthorizationCode.deleteMany({ where: { userId } });
  await tx.oAuthGrant.deleteMany({ where: { userId } });
  await tx.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
  await tx.verificationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
  await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
  await tx.user.update({
    where: { id: userId },
    data: { passwordHash, passwordChangedAt: now, sessionsRevokedAt: now, totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null },
  });
}
