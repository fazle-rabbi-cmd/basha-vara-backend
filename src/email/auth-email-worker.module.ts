import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthEmailWorkerService } from './auth-email-worker.service.js';

@Module({
  imports: [PrismaModule],
  providers: [AuthEmailWorkerService],
  exports: [AuthEmailWorkerService],
})
export class AuthEmailWorkerModule {}
