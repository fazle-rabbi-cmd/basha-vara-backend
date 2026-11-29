import { Injectable, Logger } from '@nestjs/common';
import { PgBossService } from '../pg-boss/pg-boss.service.js';
import {
  AUTH_EMAIL_QUEUE,
  type AuthEmailJob,
  type AuthEmailPurpose,
} from './auth-email.types.js';

@Injectable()
export class AuthEmailQueueService {
  private readonly logger = new Logger(AuthEmailQueueService.name);

  constructor(private readonly pgBoss: PgBossService) {}

  async queueEmail(userId: string, purpose: AuthEmailPurpose) {
    const emailWorkerEnabled = process.env.EMAIL_WORKER_ENABLED === 'true';
    if (!emailWorkerEnabled) {
      this.logger.log(`Email worker disabled - skipping email queue for user ${userId}`);
      return;
    }

    const job: AuthEmailJob = { userId, purpose };
    await this.pgBoss.send(AUTH_EMAIL_QUEUE, job, {
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
      retryDelayMax: 3600,
      singletonKey: `${purpose}-${userId}`,
      singletonSeconds: 60,
      deleteAfterSeconds: 86400,
    });
  }

  async queuePasswordLink(userId: string, purpose: AuthEmailPurpose) {
    return this.queueEmail(userId, purpose);
  }
}
