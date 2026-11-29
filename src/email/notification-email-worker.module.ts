import { Module } from '@nestjs/common';
import { NotificationEmailWorkerService } from './notification-email-worker.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';

@Module({
  imports: [PrismaModule],
  providers: [NotificationEmailWorkerService],
  exports: [NotificationEmailWorkerService],
})
export class NotificationEmailWorkerModule {}
