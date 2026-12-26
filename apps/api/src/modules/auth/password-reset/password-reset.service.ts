import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PASSWORD_RESET_TTL_MINUTES,
  ResetPasswordRequest,
} from '@teamflow/shared';
import { Queue } from 'bullmq';
import { createHash, randomBytes } from 'node:crypto';
import { EnvironmentVariables } from '../../../config/env.validation';
import { passwordResetEmail } from '../../../mail/email-templates';
import { MailerService } from '../../../mail/mailer.service';
import {
  AUTH_EMAIL_JOBS,
  AUTH_EMAIL_QUEUE,
  PasswordResetRequestedJob,
} from '../../../queue/queue.constants';
import {
  QUEUE_CALL_TIMEOUT_MS,
  withTimeout,
} from '../../../queue/with-timeout';
import { UsersService } from '../../users/users.service';
import { PasswordHasher } from '../password-hasher';
import { PasswordResetRepository } from './password-reset.repository';

const MINUTE_MS = 60 * 1000;
/** At most one email per account per minute, so nobody can flood an inbox. */
export const RESET_EMAIL_COOLDOWN_MS = MINUTE_MS;

/**
 * "Forgot password", see docs/adr/0010.
 *
 * 1. requestReset (HTTP): queues a job and returns. The response never says whether
 *    the address has an account.
 * 2. sendResetEmail (queue worker): creates a single-use token and emails the link.
 * 3. resetPassword (HTTP): checks the token, stores the new hash, ends all sessions.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly appUrl: string;

  constructor(
    private readonly users: UsersService,
    private readonly hasher: PasswordHasher,
    private readonly resets: PasswordResetRepository,
    private readonly mailer: MailerService,
    @InjectQueue(AUTH_EMAIL_QUEUE) private readonly queue: Queue,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true }).replace(/\/$/, '');
  }

  static hash(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  /**
   * WHY no user lookup here: "does this account exist?" is answered in the worker,
   * so this request does the same work, in the same time, for every address.
   * Otherwise the response time alone would reveal who has an account.
   *
   * WHY the timeout and 503: while Redis is down `queue.add()` never settles, so the
   * request would hang. Unlike notifications, failing must be visible: the user is
   * waiting for this email. The answer is the same for every address.
   */
  async requestReset(email: string): Promise<void> {
    const job: PasswordResetRequestedJob = { email };
    try {
      await withTimeout(
        this.queue.add(AUTH_EMAIL_JOBS.passwordReset, job, {
          // The job holds an email address: don't keep it in Redis longer than needed.
          removeOnComplete: true,
          removeOnFail: 100,
        }),
        QUEUE_CALL_TIMEOUT_MS,
        'queue.add',
      );
    } catch (error) {
      this.logger.error(
        `Could not queue a password reset: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new ServiceUnavailableException(
        'Password reset is temporarily unavailable. Please try again later.',
      );
    }
  }

  /**
   * Runs in the queue worker. `isRetry` skips the cooldown; otherwise a retry after
   * an SMTP failure would be blocked by the token its own first attempt created.
   */
  async sendResetEmail(
    email: string,
    isRetry = false,
    now = new Date(),
  ): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (!user) return; // nothing to send, and the requester is never told

    if (!isRetry) {
      const latest = await this.resets.findLatestCreatedAt(user.id);
      if (
        latest &&
        now.getTime() - latest.getTime() < RESET_EMAIL_COOLDOWN_MS
      ) {
        return;
      }
    }

    // 256 random bits: unguessable, so a fast SHA-256 is enough to store it safely
    // (same reasoning as refresh tokens, docs/adr/0002).
    const token = randomBytes(32).toString('base64url');
    await this.resets.createReplacingActive({
      userId: user.id,
      tokenHash: PasswordResetService.hash(token),
      expiresAt: new Date(
        now.getTime() + PASSWORD_RESET_TTL_MINUTES * MINUTE_MS,
      ),
    });

    await this.mailer.send(
      passwordResetEmail({
        recipientEmail: user.email,
        recipientName: user.name,
        // WHY a #fragment and not ?token=: browsers never send the fragment to a
        // server, so the token stays out of access logs and Referer headers.
        resetUrl: `${this.appUrl}/reset-password#token=${token}`,
        ttlMinutes: PASSWORD_RESET_TTL_MINUTES,
      }),
    );
  }

  async resetPassword(
    request: ResetPasswordRequest,
    now = new Date(),
  ): Promise<void> {
    const row = await this.resets.findByHash(
      PasswordResetService.hash(request.token),
    );
    if (!row || row.usedAt || row.expiresAt.getTime() <= now.getTime()) {
      throw this.invalidLink();
    }

    const passwordHash = await this.hasher.hash(request.password);
    const redeemed = await this.resets.redeem(
      row.id,
      row.userId,
      passwordHash,
      now,
    );
    if (!redeemed) {
      // Used by a parallel request, or expired while we were hashing.
      throw this.invalidLink();
    }
  }

  /** One message for unknown, used and expired tokens: nothing to learn by probing. */
  private invalidLink(): BadRequestException {
    return new BadRequestException(
      'This reset link is invalid or has expired. Request a new one.',
    );
  }
}
