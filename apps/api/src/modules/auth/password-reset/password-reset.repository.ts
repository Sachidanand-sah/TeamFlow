import { Injectable } from '@nestjs/common';
import { PasswordResetToken } from '../../../generated/prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

export interface CreatePasswordResetTokenData {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

@Injectable()
export class PasswordResetRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** When this user last asked for a link (for the per-account cooldown). */
  async findLatestCreatedAt(userId: string): Promise<Date | null> {
    const latest = await this.prisma.passwordResetToken.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return latest?.createdAt ?? null;
  }

  /**
   * Stores a new token and retires every older unused one, atomically.
   * WHY: only the newest emailed link should work. An old email lying in an inbox
   * (or a forwarded copy) must not stay a way into the account.
   */
  createReplacingActive(
    data: CreatePasswordResetTokenData,
  ): Promise<PasswordResetToken> {
    return this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: data.userId, usedAt: null },
        data: { usedAt: new Date() },
      });
      return tx.passwordResetToken.create({ data });
    });
  }

  findByHash(tokenHash: string): Promise<PasswordResetToken | null> {
    return this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  }

  /**
   * Consumes the token, stores the new password hash and signs the user out
   * everywhere, in one transaction. Returns false if the token was already used or
   * had expired by the time we got here.
   *
   * WHY `updateMany ... where usedAt IS NULL AND expiresAt > now`: a compare-and-set,
   * so two simultaneous requests with the same link cannot both succeed.
   * WHY revoke refresh tokens: a reset often means "someone else may be in my
   * account". Every existing session, including theirs, must end.
   */
  redeem(
    tokenId: string,
    userId: string,
    passwordHash: string,
    now: Date,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id: tokenId, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (count === 0) {
        return false;
      }
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await tx.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      });
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      return true;
    });
  }

  /** Housekeeping: expired tokens can never be redeemed, so they can go. */
  async deleteExpired(before: Date): Promise<number> {
    const { count } = await this.prisma.passwordResetToken.deleteMany({
      where: { expiresAt: { lt: before } },
    });
    return count;
  }
}
