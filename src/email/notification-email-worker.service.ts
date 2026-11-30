import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';
import { PgBoss } from 'pg-boss';
import {
  NOTIFICATION_EMAIL_QUEUE,
  type NotificationEmailJob,
  type NotificationEmailPurpose,
} from './notification-email.types.js';

@Injectable()
export class NotificationEmailWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationEmailWorkerService.name);
  private transporter?: Transporter;
  private brevoApiKey?: string;
  private boss?: PgBoss;
  private prisma: PrismaService;

  constructor(
    prismaService?: PrismaService,
  ) {
    this.prisma = prismaService || new PrismaService();
  }

  async onModuleInit() {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL environment variable is required for PgBoss');
    }
    this.boss = new PgBoss(dbUrl);
    await this.boss.start();
    await this.boss.createQueue(NOTIFICATION_EMAIL_QUEUE);

    // Initialize Prisma if not already initialized
    await this.prisma.onModuleInit();

    await new Promise(resolve => setTimeout(resolve, 1000)); // Wait for initialization
    const emailFrom = process.env.EMAIL_FROM;
    this.brevoApiKey = process.env.BREVO_API_KEY?.trim() || undefined;
    const host = process.env.SMTP_HOST;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (!emailFrom || (!this.brevoApiKey && (!host || !user || !pass))) {
      this.logger.warn('Email worker not configured - skipping notification emails');
      return;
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

    await this.boss!.work(NOTIFICATION_EMAIL_QUEUE, async (jobs: { data: NotificationEmailJob }[]) => {
      for (const job of jobs) {
        this.logger.log(`Notification email job picked up: ${JSON.stringify(job.data)}`);
        try {
          await this.processEmail(job.data);
          this.logger.log(`Notification email processed for user ${job.data.userId}`);
        } catch (error) {
          this.logger.error(`Failed to process notification email for user ${job.data.userId}:`, error);
          throw error;
        }
      }
    }).then(() => {
      this.logger.log(`Notification email worker registered on queue: ${NOTIFICATION_EMAIL_QUEUE}`);
    }).catch((error) => {
      this.logger.error(`Failed to register notification email worker: ${error.message}`);
    });
    this.logger.log(`Notification email worker started with ${this.brevoApiKey ? 'Brevo' : 'SMTP'} delivery`);
  }

  async onModuleDestroy() {
    this.transporter?.close();
    if (this.boss) {
      await this.boss.stop();
    }
  }

  private async processEmail(job: NotificationEmailJob) {
    const user = await this.prisma.user.findUnique({
      where: { id: job.userId },
      select: { id: true, email: true, fullName: true },
    });
    if (!user) return;

    const { subject, text } = this.getEmailContent(job.purpose, user.fullName, job.data);
    await this.sendEmail(user.email, subject, text);
  }

  private getEmailContent(
    purpose: NotificationEmailPurpose,
    userName: string,
    data: NotificationEmailJob['data'],
  ): { subject: string; text: string } {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

    switch (purpose) {
      case 'NEW_VISIT_REQUEST':
        return {
          subject: `New Visit Request: ${data.propertyTitle}`,
          text: [
            `Hello ${userName},`,
            '',
            `You have received a new visit request for your property: ${data.propertyTitle}`,
            '',
            `Requested by: ${data.tenantName}`,
            `Date: ${data.visitDate}`,
            `Time: ${data.visitTime}`,
            '',
            `You can review and respond to this request in your dashboard.`,
            `${frontendUrl}/landlord/visits`,
            '',
            'Best regards,',
            'Basha Vara Team',
          ].join('\n'),
        };

      case 'NEW_APPLICATION':
        return {
          subject: `New Rental Application: ${data.propertyTitle}`,
          text: [
            `Hello ${userName},`,
            '',
            `You have received a new rental application for your property: ${data.propertyTitle}`,
            '',
            `Applicant: ${data.tenantName}`,
            '',
            `You can review the application and cover letter in your dashboard.`,
            `${frontendUrl}/landlord/applications`,
            '',
            'Best regards,',
            'Basha Vara Team',
          ].join('\n'),
        };

      case 'APPLICATION_SELECTED':
        return {
          subject: `Congratulations! Your Application was Selected`,
          text: [
            `Hello ${userName},`,
            '',
            `Great news! Your rental application for ${data.propertyTitle} has been selected by the landlord.`,
            '',
            `The landlord will contact you soon to discuss the next steps.`,
            '',
            `You can view your application status in your dashboard.`,
            `${frontendUrl}/tenant/applications`,
            '',
            'Congratulations!',
            'Basha Vara Team',
          ].join('\n'),
        };

      case 'VISIT_ACCEPTED':
        return {
          subject: `Visit Request Accepted: ${data.propertyTitle}`,
          text: [
            `Hello ${userName},`,
            '',
            `Your visit request for ${data.propertyTitle} has been accepted!`,
            '',
            `Visit Details:`,
            `Date: ${data.visitDate}`,
            `Time: ${data.visitTime}`,
            '',
            `Please arrive on time. If you need to reschedule, please contact the landlord.`,
            '',
            `You can view your visit status in your dashboard.`,
            `${frontendUrl}/tenant/visits`,
            '',
            'Best regards,',
            'Basha Vara Team',
          ].join('\n'),
        };

      case 'VISIT_CANCELLED':
        return {
          subject: `Visit Request Cancelled: ${data.propertyTitle}`,
          text: [
            `Hello ${userName},`,
            '',
            `Your visit request for ${data.propertyTitle} has been cancelled.`,
            '',
            `This is because the property has been rented by another tenant.`,
            '',
            `We apologize for any inconvenience. You can continue browsing other available properties.`,
            '',
            `You can view your visit status in your dashboard.`,
            `${frontendUrl}/tenant/visits`,
            '',
            'Best regards,',
            'Basha Vara Team',
          ].join('\n'),
        };

      case 'DIGEST_SUMMARY':
        const visitCount = data.items?.filter(i => i.type === 'visit').length || 0;
        const appCount = data.items?.filter(i => i.type === 'application').length || 0;
        const totalCount = visitCount + appCount;
        
        let digestText = [
          `Hello ${userName},`,
          '',
          `You have ${totalCount} new notification${totalCount > 1 ? 's' : ''} on Basha Vara:`,
          '',
        ];
        
        if (visitCount > 0) {
          digestText.push(`${visitCount} new visit request${visitCount > 1 ? 's' : ''}:`);
          data.items?.filter(i => i.type === 'visit').forEach(item => {
            digestText.push(`  • ${item.propertyTitle} - ${item.tenantName} (${item.visitDate} ${item.visitTime})`);
          });
          digestText.push('');
        }
        
        if (appCount > 0) {
          digestText.push(`${appCount} new application${appCount > 1 ? 's' : ''}:`);
          data.items?.filter(i => i.type === 'application').forEach(item => {
            digestText.push(`  • ${item.propertyTitle} - ${item.tenantName}`);
          });
          digestText.push('');
        }
        
        digestText.push(
          `View all notifications in your dashboard.`,
          `${frontendUrl}/notifications`,
          '',
          'Best regards,',
          'Basha Vara Team',
        );
        
        return {
          subject: `You have ${totalCount} new notification${totalCount > 1 ? 's' : ''} on Basha Vara`,
          text: digestText.join('\n'),
        };

      default:
        return {
          subject: 'Basha Vara Notification',
          text: 'You have a new notification on Basha Vara.',
        };
    }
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
