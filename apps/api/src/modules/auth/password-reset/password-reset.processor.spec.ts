import { Job } from 'bullmq';
import { AUTH_EMAIL_JOBS } from '../../../queue/queue.constants';
import { PasswordResetProcessor } from './password-reset.processor';
import { PasswordResetService } from './password-reset.service';

describe('PasswordResetProcessor', () => {
  let resets: { sendResetEmail: jest.Mock };
  let processor: PasswordResetProcessor;

  beforeEach(() => {
    resets = { sendResetEmail: jest.fn() };
    processor = new PasswordResetProcessor(
      resets as unknown as PasswordResetService,
    );
  });

  function job(name: string, attemptsMade = 0): Job {
    return { name, attemptsMade, data: { email: 'ann@example.com' } } as Job;
  }

  it('sends the email on the first attempt', async () => {
    await processor.process(job(AUTH_EMAIL_JOBS.passwordReset));

    expect(resets.sendResetEmail).toHaveBeenCalledWith(
      'ann@example.com',
      false,
    );
  });

  it('marks later attempts as retries', async () => {
    await processor.process(job(AUTH_EMAIL_JOBS.passwordReset, 2));

    expect(resets.sendResetEmail).toHaveBeenCalledWith('ann@example.com', true);
  });

  it('ignores unknown jobs', async () => {
    await processor.process(job('something-else'));

    expect(resets.sendResetEmail).not.toHaveBeenCalled();
  });
});
