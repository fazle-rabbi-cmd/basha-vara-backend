import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';
import { PgBoss } from 'pg-boss';
import {
  AUTH_ACTION_TOKEN_PURPOSE,
  AUTH_EMAIL_PURPOSE,
  AUTH_EMAIL_QUEUE,
  type AuthEmailJob,
} from './auth-email.types.js';

@Injectable()
export class AuthEmailWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthEmailWorkerService.name);
  private transporter?: Transporter;
  private brevoApiKey?: string;
  private boss?: PgBoss;

  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit() {
    const emailWorkerEnabled = process.env.EMAIL_WORKER_ENABLED === 'true';
    if (!emailWorkerEnabled) {
      this.logger.log('Email worker is disabled (EMAIL_WORKER_ENABLED=false)');
      return;
    }

    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL environment variable is required for PgBoss');
    }
    this.boss = new PgBoss(dbUrl);
    await this.boss.start();
    await this.boss.createQueue(AUTH_EMAIL_QUEUE);

    await new Promise(resolve => setTimeout(resolve, 1000)); // Wait for initialization
    const emailFrom = process.env.EMAIL_FROM;
    this.brevoApiKey = process.env.BREVO_API_KEY?.trim() || undefined;
    const host = process.env.SMTP_HOST;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (!emailFrom || (!this.brevoApiKey && (!host || !user || !pass))) {
      throw new Error(
        'Configure EMAIL_FROM and either BREVO_API_KEY or SMTP_HOST, SMTP_USER, and SMTP_PASS before starting the email worker.',
      );
    }

    if (!this.brevoApiKey) {
      this.transporter = nodemailer.createTransport({
        host,
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: { user, pass },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
        tls: { minVersion: 'TLSv1.2' },
      });
    }

    await this.boss!.work(AUTH_EMAIL_QUEUE, async (jobs: { data: AuthEmailJob }[]) => {
      for (const job of jobs) {
        this.logger.log(`Auth email job picked up: ${JSON.stringify(job.data)}`);
        try {
          await this.processEmail(job.data);
          this.logger.log(`Auth email processed for user ${job.data.userId}`);
        } catch (error) {
          this.logger.error(`Failed to process auth email for user ${job.data.userId}:`, error);
          throw error;
        }
      }
    }).then(() => {
      this.logger.log(`Auth email worker registered on queue: ${AUTH_EMAIL_QUEUE}`);
    }).catch((error) => {
      this.logger.error(`Failed to register auth email worker: ${error.message}`);
    });

    this.logger.log(`Auth email worker started with ${this.brevoApiKey ? 'Brevo' : 'SMTP'} delivery`);
  }

  async onModuleDestroy() {
    this.transporter?.close();
    if (this.boss) {
      await this.boss.stop();
    }
  }

  private isWorkerEnabled(): boolean {
    return process.env.EMAIL_WORKER_ENABLED === 'true';
  }

  private async processEmail(job: AuthEmailJob) {
    const user = await this.prisma.user.findUnique({
      where: { id: job.userId },
      select: { id: true, email: true, fullName: true, passwordHash: true, status: true },
    });
    if (!user || user.status !== UserStatus.ACTIVE) return;

    const isGoogleAccountCreated = job.purpose === AUTH_EMAIL_PURPOSE.GOOGLE_ACCOUNT_CREATED;
    const isAccountCreated = job.purpose === AUTH_EMAIL_PURPOSE.ACCOUNT_CREATED;
    let link: URL | undefined;
    let isSetup = false;

    if (!isAccountCreated) {
      if (job.purpose === AUTH_ACTION_TOKEN_PURPOSE.PASSWORD_SETUP && user.passwordHash) return;

      const purpose = job.purpose === AUTH_ACTION_TOKEN_PURPOSE.PASSWORD_SETUP
        ? AUTH_ACTION_TOKEN_PURPOSE.PASSWORD_SETUP
        : AUTH_ACTION_TOKEN_PURPOSE.PASSWORD_RESET;
      const token = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const now = new Date();

      await this.prisma.$transaction(async (tx) => {
        await tx.authActionToken.deleteMany({
          where: {
            userId: user.id,
            OR: [{ usedAt: { not: null } }, { expiresAt: { lte: now } }],
          },
        });
        await tx.authActionToken.updateMany({
          where: { userId: user.id, purpose, usedAt: null },
          data: { usedAt: now },
        });
        await tx.authActionToken.create({
          data: {
            userId: user.id,
            tokenHash,
            purpose,
            expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
          },
        });
      });

      link = new URL('/set-password', process.env.FRONTEND_URL || 'http://localhost:3000');
      link.searchParams.set('token', token);
      isSetup = purpose === AUTH_ACTION_TOKEN_PURPOSE.PASSWORD_SETUP;
    }

    const subject = isGoogleAccountCreated || isAccountCreated
      ? 'Welcome to Basha Vara!'
      : isSetup
      ? 'Set your Basha Vara password'
      : 'Reset your Basha Vara password';
    const text = [
      `Hello ${user.fullName},`,
      '',
      isGoogleAccountCreated
        ? 'Your Basha Vara account was created successfully with Google sign-in.'
        : isAccountCreated
        ? 'Your Basha Vara account has been created successfully. Welcome to the community!'
        : isSetup
        ? 'Use the secure link below to set a password for email sign-in.'
        : 'Use the secure link below to choose a new password.',
      ...(isGoogleAccountCreated || isAccountCreated
        ? ['You can now log in and start using the platform.', 'If you need any help, feel free to contact our support team.']
        : ['This link expires in 30 minutes and can only be used once.', '', link!.toString()]),
      '',
      'If you did not request this, you can ignore this email.',
    ].join('\n');

    await this.sendEmail(user.email, subject, text);
  }

  private async sendEmail(to: string, subject: string, text: string) {
    const from = process.env.EMAIL_FROM || 'Basha Vara <noreply@bashavara.com>';
    const [fromName, fromEmail] = from.includes('<')
      ? [from.slice(0, from.indexOf('<')).trim(), from.slice(from.indexOf('<') + 1, from.indexOf('>')).trim()]
      : ['Basha Vara', from.trim()];

    if (this.brevoApiKey) {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': this.brevoApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email: to }],
          subject,
          textContent: text,
        }),
      });
      if (!response.ok) {
        const details = await response.text();
        throw new Error(`Brevo request failed (${response.status}): ${details}`);
      }
      return;
    }

    await this.transporter!.sendMail({ from, to, subject, text });
  }
}
