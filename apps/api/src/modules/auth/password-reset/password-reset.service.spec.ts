import {
  BadRequestException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PASSWORD_RESET_TTL_MINUTES } from '@teamflow/shared';
import { Queue } from 'bullmq';
import { EnvironmentVariables } from '../../../config/env.validation';
import { PasswordResetToken, User } from '../../../generated/prisma/client';
import { EmailMessage, MailerService } from '../../../mail/mailer.service';
import { AUTH_EMAIL_JOBS } from '../../../queue/queue.constants';
import { QUEUE_CALL_TIMEOUT_MS } from '../../../queue/with-timeout';
import { UsersService } from '../../users/users.service';
import { PasswordHasher } from '../password-hasher';
import { PasswordResetRepository } from './password-reset.repository';
import {
  PasswordResetService,
  RESET_EMAIL_COOLDOWN_MS,
} from './password-reset.service';

const now = new Date('2026-12-20T10:00:00.000Z');

const user: User = {
  id: 'user-1',
  email: 'ann@example.com',
  name: 'Ann',
  passwordHash: 'old-hash',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

function tokenRow(
  overrides: Partial<PasswordResetToken> = {},
): PasswordResetToken {
  return {
    id: 'reset-1',
    userId: 'user-1',
    tokenHash: 'hash',
    expiresAt: new Date(now.getTime() + 10 * 60_000),
    usedAt: null,
    createdAt: new Date(now.getTime() - 60_000),
    ...overrides,
  };
}

describe('PasswordResetService', () => {
  let users: { findByEmail: jest.Mock };
  let hasher: { hash: jest.Mock };
  let resets: {
    findLatestCreatedAt: jest.Mock;
    createReplacingActive: jest.Mock;
    findByHash: jest.Mock;
    redeem: jest.Mock;
  };
  let mailer: { send: jest.Mock };
  let queue: { add: jest.Mock };
  let service: PasswordResetService;

  beforeEach(() => {
    users = { findByEmail: jest.fn() };
    hasher = { hash: jest.fn().mockResolvedValue('new-hash') };
    resets = {
      findLatestCreatedAt: jest.fn().mockResolvedValue(null),
      createReplacingActive: jest.fn(),
      findByHash: jest.fn(),
      redeem: jest.fn().mockResolvedValue(true),
    };
    mailer = { send: jest.fn() };
    queue = { add: jest.fn().mockResolvedValue(undefined) };
    const config = {
      get: jest.fn().mockReturnValue('https://app.example.com/'),
    } as unknown as ConfigService<EnvironmentVariables, true>;

    service = new PasswordResetService(
      users as unknown as UsersService,
      hasher as unknown as PasswordHasher,
      resets as unknown as PasswordResetRepository,
      mailer as unknown as MailerService,
      queue as unknown as Queue,
      config,
    );
  });

  describe('requestReset', () => {
    it('only queues a job, without looking the account up', async () => {
      await service.requestReset('ann@example.com');

      expect(queue.add).toHaveBeenCalledWith(
        AUTH_EMAIL_JOBS.passwordReset,
        { email: 'ann@example.com' },
        expect.objectContaining({ removeOnComplete: true }),
      );
      expect(users.findByEmail).not.toHaveBeenCalled();
    });

    describe('when Redis is down', () => {
      beforeEach(() => {
        jest.useFakeTimers();
        jest.spyOn(Logger.prototype, 'error').mockImplementation();
      });
      afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
      });

      it('answers 503 instead of hanging when the queue never settles', async () => {
        queue.add.mockReturnValue(new Promise(() => undefined));

        const result = service.requestReset('ann@example.com');
        jest.advanceTimersByTime(QUEUE_CALL_TIMEOUT_MS);

        await expect(result).rejects.toBeInstanceOf(
          ServiceUnavailableException,
        );
      });

      it('answers 503 when the queue rejects', async () => {
        queue.add.mockRejectedValue(new Error('Connection is closed.'));

        await expect(
          service.requestReset('ann@example.com'),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
      });
    });
  });

  describe('sendResetEmail', () => {
    function sentEmail(): EmailMessage {
      const [message] = mailer.send.mock.calls[0] as [EmailMessage];
      return message;
    }

    it('does nothing for an unknown address', async () => {
      users.findByEmail.mockResolvedValue(null);

      await service.sendResetEmail('nobody@example.com', false, now);

      expect(resets.createReplacingActive).not.toHaveBeenCalled();
      expect(mailer.send).not.toHaveBeenCalled();
    });

    it('stores only the hash and emails a link carrying the raw token', async () => {
      users.findByEmail.mockResolvedValue(user);

      await service.sendResetEmail('ann@example.com', false, now);

      const email = sentEmail();
      const match = /reset-password#token=([A-Za-z0-9_-]{43})/.exec(email.text);
      if (!match) throw new Error('no reset link in email');
      const rawToken = match[1];

      expect(email.to).toBe('ann@example.com');
      expect(email.text).toContain(
        'https://app.example.com/reset-password#token=',
      );
      expect(resets.createReplacingActive).toHaveBeenCalledWith({
        userId: 'user-1',
        tokenHash: PasswordResetService.hash(rawToken),
        expiresAt: new Date(
          now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000,
        ),
      });
      expect(PasswordResetService.hash(rawToken)).not.toBe(rawToken);
    });

    it('skips the email while the per-account cooldown is running', async () => {
      users.findByEmail.mockResolvedValue(user);
      resets.findLatestCreatedAt.mockResolvedValue(
        new Date(now.getTime() - RESET_EMAIL_COOLDOWN_MS + 1000),
      );

      await service.sendResetEmail('ann@example.com', false, now);

      expect(mailer.send).not.toHaveBeenCalled();
    });

    it('sends again once the cooldown has passed', async () => {
      users.findByEmail.mockResolvedValue(user);
      resets.findLatestCreatedAt.mockResolvedValue(
        new Date(now.getTime() - RESET_EMAIL_COOLDOWN_MS),
      );

      await service.sendResetEmail('ann@example.com', false, now);

      expect(mailer.send).toHaveBeenCalledTimes(1);
    });

    it('ignores the cooldown on a retry after a failed send', async () => {
      users.findByEmail.mockResolvedValue(user);
      resets.findLatestCreatedAt.mockResolvedValue(now);

      await service.sendResetEmail('ann@example.com', true, now);

      expect(resets.findLatestCreatedAt).not.toHaveBeenCalled();
      expect(mailer.send).toHaveBeenCalledTimes(1);
    });

    it('lets an SMTP failure propagate so the queue retries', async () => {
      users.findByEmail.mockResolvedValue(user);
      mailer.send.mockRejectedValue(new Error('SMTP down'));

      await expect(
        service.sendResetEmail('ann@example.com', false, now),
      ).rejects.toThrow('SMTP down');
    });
  });

  describe('resetPassword', () => {
    const request = { token: 'raw-token', password: 'a-brand-new-password' };

    it('hashes the new password and redeems the token', async () => {
      resets.findByHash.mockResolvedValue(tokenRow());

      await service.resetPassword(request, now);

      expect(resets.findByHash).toHaveBeenCalledWith(
        PasswordResetService.hash('raw-token'),
      );
      expect(hasher.hash).toHaveBeenCalledWith('a-brand-new-password');
      expect(resets.redeem).toHaveBeenCalledWith(
        'reset-1',
        'user-1',
        'new-hash',
        now,
      );
    });

    it.each([
      ['unknown', null],
      ['already used', tokenRow({ usedAt: new Date(now.getTime() - 1000) })],
      ['expired', tokenRow({ expiresAt: now })],
    ])('rejects an %s token without hashing anything', async (_, row) => {
      resets.findByHash.mockResolvedValue(row);

      await expect(service.resetPassword(request, now)).rejects.toThrow(
        BadRequestException,
      );
      expect(hasher.hash).not.toHaveBeenCalled();
      expect(resets.redeem).not.toHaveBeenCalled();
    });

    it('rejects when a parallel request redeemed the token first', async () => {
      resets.findByHash.mockResolvedValue(tokenRow());
      resets.redeem.mockResolvedValue(false);

      await expect(service.resetPassword(request, now)).rejects.toThrow(
        'This reset link is invalid or has expired',
      );
    });
  });
});
