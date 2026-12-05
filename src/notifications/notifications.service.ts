import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationType } from '@prisma/client';
import { PushNotificationsService } from '../push-notifications/push-notifications.service.js';
import { buildPaginatedResult, resolvePagination } from '../common/pagination/pagination.util.js';
import { NotificationQueryDto } from './dto/notification-query.dto.js';

@Injectable()
export class NotificationsService {
  constructor(
    private prisma: PrismaService,
    private pushNotificationsService: PushNotificationsService,
  ) {}

  async create(userId: string, type: NotificationType, title: string, message: string, data?: any) {
    const notification = await this.prisma.notification.create({
      data: {
        userId,
        type,
        title,
        message,
        data: data || {},
      },
    });

    // Send push notification
    try {
      await this.pushNotificationsService.sendPushNotification({
        userId,
        title,
        body: message,
        data: data ? JSON.stringify(data) : undefined,
      });
    } catch (error) {
      // Log error but don't fail the notification creation
      console.error('Failed to send push notification:', error);
    }

    return notification;
  }

  async getUserNotifications(userId: string, queryOrUnreadOnly: boolean | NotificationQueryDto = false) {
    const query: NotificationQueryDto =
      typeof queryOrUnreadOnly === 'boolean'
        ? Object.assign(new NotificationQueryDto(), { unreadOnly: queryOrUnreadOnly })
        : queryOrUnreadOnly;

    const { page, limit, skip } = resolvePagination(query, { defaultLimit: 20 });
    const where: any = { userId };

    if (query.unreadOnly || query.category === 'unread') {
      where.isRead = false;
    }

    if (query.category === 'visits') {
      where.type = {
        in: [
          NotificationType.VISIT_REQUESTED,
          NotificationType.VISIT_ACCEPTED,
          NotificationType.VISIT_DECLINED,
          NotificationType.VISIT_CANCELLED,
          NotificationType.VISIT_COMPLETED,
        ],
      };
    } else if (query.category === 'applications') {
      where.type = {
        in: [
          NotificationType.APPLICATION_SUBMITTED,
          NotificationType.APPLICATION_UNDER_REVIEW,
          NotificationType.APPLICATION_SHORTLISTED,
          NotificationType.APPLICATION_REJECTED,
          NotificationType.APPLICATION_SELECTED,
          NotificationType.APPLICATION_WITHDRAWN,
        ],
      };
    } else if (query.category === 'properties') {
      where.type = {
        in: [
          NotificationType.PROPERTY_PUBLISHED,
          NotificationType.PROPERTY_RENTED,
          NotificationType.PROPERTY_PAUSED,
        ],
      };
    }

    const [total, notifications] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return buildPaginatedResult(notifications, total, page, limit);
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({
      where: {
        userId,
        isRead: false,
      },
    });
  }

  async markAsRead(notificationId: string, userId: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notification) {
      throw new Error('Notification not found');
    }

    if (notification.userId !== userId) {
      throw new Error('Access denied');
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
  }

  async markAllAsRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: {
        userId,
        isRead: false,
      },
      data: { isRead: true },
    });
  }

  async deleteNotification(notificationId: string, userId: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notification) {
      throw new Error('Notification not found');
    }

    if (notification.userId !== userId) {
      throw new Error('Access denied');
    }

    return this.prisma.notification.delete({
      where: { id: notificationId },
    });
  }
}
