import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApplicationStatus, Prisma, PropertyStatus, NotificationType, VisitStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateRentalApplicationDto } from './dto/create-application.dto.js';
import { UpdateRentalApplicationDto } from './dto/update-application.dto.js';
import { UpdateApplicationStatusDto } from './dto/update-application-status.dto.js';
import { LandlordApplicationQueryDto } from './dto/landlord-application-query.dto.js';
import { TenantApplicationQueryDto } from './dto/tenant-application-query.dto.js';
import { buildPaginatedResult, resolvePagination } from '../common/pagination/pagination.util.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationEmailQueueService } from '../email/notification-email-queue.service.js';
import { NotificationDigestService } from '../email/notification-digest.service.js';
import { WORKFLOW_CONFIG } from '../config/workflow.config.js';
import { ApplicationStateMachine, type ApplicationActor } from './domain/application-state-machine.js';

@Injectable()
export class ApplicationsService {
  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private emailQueueService: NotificationEmailQueueService,
    private digestService: NotificationDigestService,
  ) {}

  async create(propertyId: string, tenantId: string, dto: CreateRentalApplicationDto) {
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
    });

    if (!property) {
      throw new NotFoundException(`Property with ID ${propertyId} not found`);
    }

    if (property.landlordId === tenantId) {
      throw new BadRequestException('You cannot apply for your own property');
    }

    if (property.status === PropertyStatus.RENTED || property.status === PropertyStatus.ARCHIVED) {
      throw new BadRequestException('This property is not currently accepting rental applications');
    }

    // Check if property is locked by another visit
    if (property.lockedByVisitId && property.lockedUntil && new Date() < property.lockedUntil) {
      const lockedVisit = await this.prisma.visitRequest.findUnique({
        where: { id: property.lockedByVisitId },
        select: { tenantId: true },
      });

      if (lockedVisit && lockedVisit.tenantId !== tenantId) {
        throw new BadRequestException('This property is currently locked by another tenant\'s token hold. Please try again later.');
      }
    }

    // Check for existing active application
    const existingActive = await this.prisma.rentalApplication.findFirst({
      where: {
        propertyId,
        tenantId,
        status: {
          in: [
            ApplicationStatus.SUBMITTED,
            ApplicationStatus.UNDER_REVIEW,
            ApplicationStatus.SHORTLISTED,
            ApplicationStatus.SELECTED,
          ],
        },
      },
    });

    if (existingActive) {
      throw new BadRequestException('You already have an active application submitted for this property');
    }

    // Require verified visit for application submission (mandatory policy)
    if (!dto.verifiedVisitId) {
      throw new BadRequestException('A verified visit is required to submit an application');
    }

    const verifiedVisit = await this.prisma.visitRequest.findUnique({
      where: { id: dto.verifiedVisitId },
    });

    if (!verifiedVisit) {
      throw new NotFoundException('Verified visit not found');
    }

    if (verifiedVisit.tenantId !== tenantId) {
      throw new BadRequestException('You can only use your own verified visits');
    }

    if (verifiedVisit.propertyId !== propertyId) {
      throw new BadRequestException('Verified visit must be for this property');
    }

    if (verifiedVisit.status !== VisitStatus.COMPLETED || !verifiedVisit.visitVerifiedAt) {
      throw new BadRequestException('Visit must be completed and verified before application');
    }

    // Check if verified visitor status is still valid (not expired)
    const now = new Date();
    const verifiedAt = verifiedVisit.visitVerifiedAt || verifiedVisit.createdAt;
    const expiryTime = new Date(verifiedAt.getTime() + WORKFLOW_CONFIG.verification.verifiedVisitorExpiryDays * 24 * 60 * 60 * 1000);
    if (now.getTime() > expiryTime.getTime()) {
      throw new BadRequestException('Verified visitor status has expired. Please schedule a new visit.');
    }

    // Check if this visit is already used for another application
    const existingAppWithVisit = await this.prisma.rentalApplication.findFirst({
      where: { verifiedVisitId: dto.verifiedVisitId },
    });

    if (existingAppWithVisit) {
      throw new BadRequestException('This verified visit is already linked to another application');
    }

    const application = await this.prisma.rentalApplication.create({
      data: {
        propertyId,
        tenantId,
        verifiedVisitId: dto.verifiedVisitId || null,
        coverNote: dto.coverNote?.trim() || null,
        moveInDate: dto.moveInDate,
        proposedRent: dto.proposedRent !== undefined ? new Prisma.Decimal(dto.proposedRent) : null,
        status: ApplicationStatus.SUBMITTED,
      },
      include: {
        property: {
          select: {
            id: true,
            title: true,
            addressLine: true,
            area: true,
            city: true,
            rentAmount: true,
            photos: { take: 1 },
            landlordId: true,
          },
        },
      },
    });

    // Notify landlord
    await this.notificationsService.create(
      property.landlordId,
      NotificationType.APPLICATION_SUBMITTED,
      'New Rental Application',
      `A tenant has applied for your property: ${property.title}`,
      { applicationId: application.id, propertyId, tenantId },
    );

    // Send email to landlord (batched via digest)
    const tenant = await this.prisma.user.findUnique({
      where: { id: tenantId },
      select: { fullName: true },
    });
    await this.digestService.queueForDigest(
      property.landlordId,
      'NEW_APPLICATION',
      {
        propertyTitle: property.title,
        tenantName: tenant?.fullName || 'A tenant',
        propertyId,
        applicationId: application.id,
      },
    );

    return application;
  }

  async update(applicationId: string, tenantId: string, dto: UpdateRentalApplicationDto) {
    const application = await this.prisma.rentalApplication.findUnique({
      where: { id: applicationId },
      include: {
        property: true,
      },
    });

    if (!application) {
      throw new NotFoundException(`Rental application with ID ${applicationId} not found`);
    }

    if (application.tenantId !== tenantId) {
      throw new ForbiddenException('You can only edit your own applications');
    }

    if (application.status !== ApplicationStatus.SUBMITTED) {
      throw new BadRequestException('You can only edit applications that are in submitted status');
    }

    // Validate verifiedVisitId if provided
    if (dto.verifiedVisitId !== undefined) {
      if (dto.verifiedVisitId) {
        const verifiedVisit = await this.prisma.visitRequest.findUnique({
          where: { id: dto.verifiedVisitId },
        });

        if (!verifiedVisit) {
          throw new NotFoundException('Verified visit not found');
        }

        if (verifiedVisit.tenantId !== tenantId) {
          throw new BadRequestException('You can only use your own verified visits');
        }

        if (verifiedVisit.propertyId !== application.propertyId) {
          throw new BadRequestException('Verified visit must be for this property');
        }

        if (verifiedVisit.status !== VisitStatus.COMPLETED || !verifiedVisit.visitVerifiedAt) {
          throw new BadRequestException('Visit must be completed and verified before application');
        }

        // Check if this visit is already used for another application
        const existingAppWithVisit = await this.prisma.rentalApplication.findFirst({
          where: {
            verifiedVisitId: dto.verifiedVisitId,
            id: { not: applicationId },
          },
        });

        if (existingAppWithVisit) {
          throw new BadRequestException('This verified visit is already linked to another application');
        }
      }
    }

    const updatedApplication = await this.prisma.rentalApplication.update({
      where: { id: applicationId },
      data: {
        ...(dto.coverNote !== undefined && { coverNote: dto.coverNote?.trim() || null }),
        ...(dto.moveInDate !== undefined && { moveInDate: dto.moveInDate }),
        ...(dto.proposedRent !== undefined && { proposedRent: new Prisma.Decimal(dto.proposedRent) }),
        ...(dto.verifiedVisitId !== undefined && { verifiedVisitId: dto.verifiedVisitId || null }),
      },
      include: {
        property: {
          select: {
            id: true,
            title: true,
            addressLine: true,
            area: true,
            city: true,
            rentAmount: true,
            photos: { take: 1 },
            landlordId: true,
          },
        },
      },
    });

    return updatedApplication;
  }

  private mapApplicationStatusFilter(status?: 'submitted' | 'under_review' | 'shortlisted' | 'selected' | 'rejected' | 'withdrawn'): ApplicationStatus[] | undefined {
    if (!status) return undefined;
    const statuses: Record<'submitted' | 'under_review' | 'shortlisted' | 'selected' | 'rejected' | 'withdrawn', ApplicationStatus[]> = {
      submitted: [ApplicationStatus.SUBMITTED],
      under_review: [ApplicationStatus.UNDER_REVIEW],
      shortlisted: [ApplicationStatus.SHORTLISTED],
      selected: [ApplicationStatus.SELECTED],
      rejected: [ApplicationStatus.REJECTED],
      withdrawn: [ApplicationStatus.WITHDRAWN],
    };
    return statuses[status];
  }

  async findTenantApplications(tenantId: string, query: TenantApplicationQueryDto = new TenantApplicationQueryDto()) {
    const { page, limit, skip } = resolvePagination(query, { defaultLimit: 10 });
    const where: Prisma.RentalApplicationWhereInput = { tenantId };
    const mappedStatuses = this.mapApplicationStatusFilter(query.status);
    if (mappedStatuses) {
      where.status = { in: mappedStatuses };
    }
    const search = query.search?.trim();
    if (search) {
      where.property = {
        is: {
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { area: { contains: search, mode: 'insensitive' } },
            { addressLine: { contains: search, mode: 'insensitive' } },
          ],
        },
      };
    }

    const [total, applications] = await Promise.all([
      this.prisma.rentalApplication.count({ where }),
      this.prisma.rentalApplication.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          property: {
            select: {
              id: true,
              title: true,
              addressLine: true,
              area: true,
              city: true,
              rentAmount: true,
              status: true,
              photos: { take: 1 },
              landlord: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phone: true,
                },
              },
            },
          },
        },
      }),
    ]);

    return buildPaginatedResult(applications, total, page, limit);
  }

  async findLandlordApplications(landlordId: string, query: LandlordApplicationQueryDto | string = new LandlordApplicationQueryDto()) {
    const normalizedQuery: LandlordApplicationQueryDto = typeof query === 'string'
      ? Object.assign(new LandlordApplicationQueryDto(), { propertyId: query })
      : query;
    const { page, limit, skip } = resolvePagination(normalizedQuery, { defaultLimit: 25 });
    const mappedStatuses = this.mapApplicationStatusFilter(normalizedQuery.status);
    const where: Prisma.RentalApplicationWhereInput = {
      property: {
        landlordId,
        ...(normalizedQuery.propertyId && { id: normalizedQuery.propertyId }),
      },
      ...(mappedStatuses && { status: { in: mappedStatuses } }),
    };

    const search = normalizedQuery.search?.trim();
    if (search) {
      where.AND = [{ OR: [
        { tenant: { is: { fullName: { contains: search, mode: 'insensitive' } } } },
        { tenant: { is: { email: { contains: search, mode: 'insensitive' } } } },
        { property: { is: { title: { contains: search, mode: 'insensitive' } } } },
        { property: { is: { area: { contains: search, mode: 'insensitive' } } } },
      ] }];
    }

    const [total, applications] = await Promise.all([
      this.prisma.rentalApplication.count({ where }),
      this.prisma.rentalApplication.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          tenant: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              avatarUrl: true,
              tenantProfile: true,
            },
          },
          property: {
            select: {
              id: true,
              title: true,
              addressLine: true,
              area: true,
              city: true,
              rentAmount: true,
              status: true,
              photos: { take: 1 },
            },
          },
        },
      }),
    ]);

    return buildPaginatedResult(applications, total, page, limit);
  }

  async updateStatus(
    applicationId: string,
    userId: string,
    roles: string[],
    dto: UpdateApplicationStatusDto,
  ) {
    const application = await this.prisma.rentalApplication.findUnique({
      where: { id: applicationId },
      include: {
        property: true,
      },
    });

    if (!application) {
      throw new NotFoundException(`Rental application with ID ${applicationId} not found`);
    }

    const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
    const isLandlord = application.property.landlordId === userId;
    const isTenant = application.tenantId === userId;
    const targetStatus = ApplicationStateMachine.normalize(dto.status);

    if (!isAdmin && !isLandlord && !isTenant) {
      throw new ForbiddenException('You do not have permission to modify this rental application');
    }

    // Tenant can only withdraw
    if (isTenant && !isAdmin && !isLandlord) {
      if (targetStatus !== ApplicationStatus.WITHDRAWN) {
        throw new ForbiddenException('Tenants can only withdraw their own applications');
      }

      if (
        ApplicationStateMachine.normalize(application.status) !== targetStatus &&
        !ApplicationStateMachine.canTransition(application.status, targetStatus, 'TENANT')
      ) {
        throw new BadRequestException(`Cannot withdraw an application in ${application.status} status`);
      }

      return this.prisma.rentalApplication.update({
        where: { id: applicationId },
        data: { status: ApplicationStatus.WITHDRAWN },
      });
    }

    const actor: ApplicationActor = isAdmin ? 'ADMIN' : 'LANDLORD';
    if (
      ApplicationStateMachine.normalize(application.status) !== targetStatus &&
      !ApplicationStateMachine.canTransition(application.status, targetStatus, actor)
    ) {
      throw new BadRequestException(
        `Invalid application status transition from ${application.status} to ${targetStatus}`,
      );
    }

    if (application.status === targetStatus) {
      return this.prisma.rentalApplication.update({
        where: { id: applicationId },
        data: { status: targetStatus },
        include: {
          property: {
            select: { id: true, title: true, area: true },
          },
          tenant: {
            select: { id: true, fullName: true, email: true },
          },
        },
      });
    }

    if (ApplicationStateMachine.normalize(application.status) === targetStatus) {
      return application;
    }

    // Landlord / Admin selection workflow
    if (targetStatus === ApplicationStatus.SELECTED) {
      // Transactional boundary: select tenant, set payment deadline, waitlist others
      return this.prisma.$transaction(async (tx) => {
        const paymentDeadline = new Date(Date.now() + WORKFLOW_CONFIG.application.escrowPaymentDeadlineHours * 60 * 60 * 1000);

        const selectedApp = await tx.rentalApplication.update({
          where: { id: applicationId },
          data: {
            status: ApplicationStatus.SELECTED,
            paymentDeadline,
          },
          include: {
            property: true,
            tenant: {
              select: {
                id: true,
                fullName: true,
                email: true,
              },
            },
          },
        });

        // Waitlist other pending/under-review/shortlisted applications for this property
        await tx.rentalApplication.updateMany({
          where: {
            propertyId: application.propertyId,
            id: { not: applicationId },
            status: {
              in: ApplicationStateMachine.getAllowedSources(ApplicationStatus.WAITLISTED, 'SYSTEM'),
            },
          },
          data: { status: ApplicationStatus.WAITLISTED },
        });

        // Notify waitlisted applicants
        const waitlistedApps = await tx.rentalApplication.findMany({
          where: {
            propertyId: application.propertyId,
            status: ApplicationStatus.WAITLISTED,
          },
          select: {
            tenantId: true,
          },
        });

        for (const app of waitlistedApps) {
          await this.notificationsService.create(
            app.tenantId,
            NotificationType.APPLICATION_UNDER_REVIEW,
            'Application Waitlisted',
            `Your application for ${selectedApp.property.title} has been waitlisted. You will be notified if the selected tenant does not complete payment.`,
            { propertyId: application.propertyId },
          );
        }

        // Notify selected tenant with payment deadline
        await this.notificationsService.create(
          application.tenantId,
          NotificationType.APPLICATION_SELECTED,
          'Application Selected',
          `Congratulations! Your application for ${selectedApp.property.title} has been selected. Please complete escrow payment within 48 hours.`,
          { applicationId, propertyId: application.propertyId },
        );

        // Send email to selected tenant
        await this.emailQueueService.queueNotificationEmail(
          application.tenantId,
          'APPLICATION_SELECTED',
          {
            propertyTitle: selectedApp.property.title,
            propertyId: application.propertyId,
            applicationId,
          },
        );

        return selectedApp;
      });
    }

    // Other status updates (UNDER_REVIEW, SHORTLISTED, REJECTED)
    const updatedApplication = await this.prisma.rentalApplication.update({
      where: { id: applicationId },
      data: { status: targetStatus },
      include: {
        property: {
          select: {
            id: true,
            title: true,
            area: true,
          },
        },
        tenant: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    // Send notifications based on status change
    let notificationType: NotificationType;
    let notificationTitle: string;
    let notificationMessage: string;
    let recipientId: string;

    if (targetStatus === ApplicationStatus.UNDER_REVIEW) {
      notificationType = NotificationType.APPLICATION_UNDER_REVIEW;
      notificationTitle = 'Application Under Review';
      notificationMessage = `Your application for ${updatedApplication.property.title} is under review`;
      recipientId = application.tenantId;
    } else if (targetStatus === ApplicationStatus.SHORTLISTED) {
      notificationType = NotificationType.APPLICATION_SHORTLISTED;
      notificationTitle = 'Application Shortlisted';
      notificationMessage = `Your application for ${updatedApplication.property.title} has been shortlisted`;
      recipientId = application.tenantId;
    } else if (targetStatus === ApplicationStatus.REJECTED) {
      notificationType = NotificationType.APPLICATION_REJECTED;
      notificationTitle = 'Application Rejected';
      notificationMessage = `Your application for ${updatedApplication.property.title} has been rejected`;
      recipientId = application.tenantId;
    } else if (targetStatus === ApplicationStatus.WITHDRAWN) {
      notificationType = NotificationType.APPLICATION_WITHDRAWN;
      notificationTitle = 'Application Withdrawn';
      notificationMessage = `An application for your property ${updatedApplication.property.title} has been withdrawn`;
      recipientId = application.property.landlordId;
    } else {
      return updatedApplication;
    }

    await this.notificationsService.create(
      recipientId,
      notificationType,
      notificationTitle,
      notificationMessage,
      { applicationId, propertyId: application.propertyId },
    );

    return updatedApplication;
  }

  /**
   * Promotes the next waitlisted applicant to SELECTED status
   * Called when the previously selected tenant fails to complete payment
   */
  async promoteNextWaitlisted(propertyId: string) {
    const nextApplicant = await this.prisma.rentalApplication.findFirst({
      where: {
        propertyId,
        status: ApplicationStatus.WAITLISTED,
      },
      orderBy: { createdAt: 'asc' },
      include: {
        property: true,
        tenant: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    if (!nextApplicant) {
      // No waitlisted applicants, revert property to PUBLISHED
      await this.prisma.property.update({
        where: { id: propertyId },
        data: { status: PropertyStatus.PUBLISHED },
      });
      return { promoted: false, reason: 'No waitlisted applicants' };
    }

    if (!ApplicationStateMachine.canTransition(nextApplicant.status, ApplicationStatus.SELECTED, 'SYSTEM')) {
      throw new BadRequestException(`Cannot promote an application in ${nextApplicant.status} status`);
    }

    // Set new payment deadline and promote
    const paymentDeadline = new Date(Date.now() + WORKFLOW_CONFIG.application.escrowPaymentDeadlineHours * 60 * 60 * 1000);

    const promotedApp = await this.prisma.rentalApplication.update({
      where: { id: nextApplicant.id },
      data: {
        status: ApplicationStatus.SELECTED,
        paymentDeadline,
      },
      include: {
        property: true,
        tenant: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    // Notify the promoted tenant
    await this.notificationsService.create(
      nextApplicant.tenantId,
      NotificationType.APPLICATION_SELECTED,
      'Application Promoted',
      `The previous applicant did not complete payment. Your application for ${nextApplicant.property.title} has been promoted. Please complete escrow payment within 48 hours.`,
      { applicationId: nextApplicant.id, propertyId },
    );

    // Send email to promoted tenant
    await this.emailQueueService.queueNotificationEmail(
      nextApplicant.tenantId,
      'APPLICATION_SELECTED',
      {
        propertyTitle: nextApplicant.property.title,
        propertyId,
        applicationId: nextApplicant.id,
      },
    );

    return { promoted: true, application: promotedApp };
  }
}
