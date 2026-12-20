import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  AUTH_EMAIL_JOBS,
  AUTH_EMAIL_QUEUE,
  PasswordResetRequestedJob,
} from '../../../queue/queue.constants';
import { PasswordResetService } from './password-reset.service';

/** Worker: sends password-reset emails. Throwing makes BullMQ retry with backoff. */
@Processor(AUTH_EMAIL_QUEUE)
export class PasswordResetProcessor extends WorkerHost {
  private readonly logger = new Logger(PasswordResetProcessor.name);

  constructor(private readonly resets: PasswordResetService) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (job.name !== AUTH_EMAIL_JOBS.passwordReset) {
      this.logger.warn(`Unknown auth email job "${job.name}" ignored`);
      return;
    }
    const { email } = job.data as PasswordResetRequestedJob;
    await this.resets.sendResetEmail(email, job.attemptsMade > 0);
  }
}
