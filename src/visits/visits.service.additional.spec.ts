import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { VisitsService } from './visits.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationEmailQueueService } from '../email/notification-email-queue.service.js';
import { NotificationDigestService } from '../email/notification-digest.service.js';
import { OtpService } from '../common/services/otp.service.js';
import { WorkflowAuditService } from '../common/services/workflow-audit.service.js';
import { IcsGeneratorService } from './services/ics-generator.service.js';
import { VisitReminderWorker } from './visit-reminder.worker.js';
import { VisitAutoExpireWorker } from './visit-auto-expire.worker.js';
import { TokenHoldWorker } from './token-hold.worker.js';

describe('VisitsService - Additional Tests', () => {
  let service: VisitsService;
  let prisma: any;
  let otpService: any;

  beforeEach(async () => {
    const mockPrisma = {
      visitRequest: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
      },
      property: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
      },
      payment: {
        create: vi.fn(),
      },
      escrow: {
        create: vi.fn(),
      },
      propertyAvailabilityWindow: {
        findMany: vi.fn(),
        deleteMany: vi.fn(),
        createMany: vi.fn(),
      },
      $transaction: vi.fn((cb) => cb(mockPrisma)),
    };

    const mockNotificationsService = {
      create: vi.fn(),
    };

    const mockEmailQueueService = {
      queueNotificationEmail: vi.fn(),
    };

    const mockDigestService = {
      queueForDigest: vi.fn(),
    };

    const mockOtpService = {
      generateOtp: vi.fn(),
      verifyOtp: vi.fn(),
      getOtpExpiryTime: vi.fn(),
    };

    const mockAuditService = {
      logTransition: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    };

    const mockIcsService = {
      generateIcs: vi.fn().mockReturnValue('BEGIN:VCALENDAR\nEND:VCALENDAR'),
    };

    const mockVisitReminderWorker = {
      scheduleReminders: vi.fn().mockResolvedValue(undefined),
    };

    const mockVisitAutoExpireWorker = {
      scheduleSingleExpire: vi.fn().mockResolvedValue(undefined),
    };

    const mockTokenHoldWorker = {
      scheduleExpiry: vi.fn().mockResolvedValue(undefined),
      handleLandlordSideCancellation: vi.fn().mockResolvedValue(undefined),
      handleTenantWalkaway: vi.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VisitsService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
        {
          provide: NotificationsService,
          useValue: mockNotificationsService,
        },
        {
          provide: NotificationEmailQueueService,
          useValue: mockEmailQueueService,
        },
        {
          provide: NotificationDigestService,
          useValue: mockDigestService,
        },
        {
          provide: OtpService,
          useValue: mockOtpService,
        },
        {
          provide: WorkflowAuditService,
          useValue: mockAuditService,
        },
        {
          provide: IcsGeneratorService,
          useValue: mockIcsService,
        },
        {
          provide: VisitReminderWorker,
          useValue: mockVisitReminderWorker,
        },
        {
          provide: VisitAutoExpireWorker,
          useValue: mockVisitAutoExpireWorker,
        },
        {
          provide: TokenHoldWorker,
          useValue: mockTokenHoldWorker,
        },
      ],
    }).compile();

    service = module.get<VisitsService>(VisitsService);
    prisma = module.get(PrismaService);
    otpService = module.get(OtpService);
  });

  describe('findTenantVisits', () => {
    it('should return visits for a tenant', async () => {
      const mockVisits = [
        {
          id: 'visit-1',
          tenantId: 'tenant-1',
          propertyId: 'prop-1',
          requestedDate: new Date(),
          requestedTime: '10:00',
          status: 'PENDING',
          visitType: 'IN_PERSON',
          guestCount: 1,
          contactPhone: null,
          message: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          property: {
            id: 'prop-1',
            title: 'Test Property',
            addressLine: '123 Test St',
            area: 'Dhanmondi',
            city: 'Dhaka',
            rentAmount: 25000,
            photos: [],
            landlord: {
              id: 'landlord-1',
              fullName: 'Test Landlord',
              email: 'landlord@test.com',
              phone: '01712345678',
            },
          },
        },
      ];

      prisma.visitRequest.count.mockResolvedValue(1);
      prisma.visitRequest.findMany.mockResolvedValue(mockVisits);

      const result = await service.findTenantVisits('tenant-1');

      expect(result).toMatchObject({
        data: mockVisits,
        total: 1,
        page: 1,
        limit: 10,
        pageSize: 10,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      });
      expect(prisma.visitRequest.findMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        skip: 0,
        take: 10,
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
      });
    });
  });

  describe('findLandlordVisits', () => {
    it('should return visits for landlord properties', async () => {
      const mockVisits = [
        {
          id: 'visit-1',
          tenantId: 'tenant-1',
          propertyId: 'prop-1',
          requestedDate: new Date(),
          requestedTime: '10:00',
          status: 'PENDING',
          visitType: 'IN_PERSON',
          guestCount: 1,
          contactPhone: null,
          message: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          tenant: {
            id: 'tenant-1',
            fullName: 'Test Tenant',
            avatarUrl: null,
            homeDistrict: 'Feni',
            tenantProfile: {
              shareProfileWithVisitLandlords: false,
              occupation: 'Teacher',
              maritalStatus: 'MARRIED',
              householdSize: 3,
              hasChildren: true,
              childrenCount: 1,
              youngestChildAge: 4,
              oldestChildAge: 4,
              hasPets: false,
              petType: null,
              smokingStatus: 'NON_SMOKER',
              returnTimePreference: '22:30',
              gender: 'OTHER',
              religion: 'Private',
              nationality: 'Private',
              budgetMin: null,
              budgetMax: null,
              bio: null,
            },
          },
          property: {
            id: 'prop-1',
            title: 'Test Property',
            addressLine: '123 Test St',
            area: 'Dhanmondi',
            city: 'Dhaka',
            rentAmount: 25000,
            photos: [],
          },
        },
      ];

      prisma.visitRequest.findMany.mockResolvedValue(mockVisits);
      prisma.visitRequest.count.mockResolvedValue(1);

      const result = await service.findLandlordVisits('landlord-1');

      expect(result.data[0].tenant.tenantProfile).toMatchObject({
        occupation: 'Teacher',
        householdSize: 3,
        hasPets: false,
        smokingStatus: 'NON_SMOKER',
        fullProfileShared: false,
      });
      expect(result.data[0].tenant.tenantProfile).not.toHaveProperty('religion');
      expect(result.data[0].tenant.tenantProfile).not.toHaveProperty('nationality');
      expect(result.data[0].tenant).not.toHaveProperty('email');
      expect(result.data[0].tenant).not.toHaveProperty('phone');
      expect(result).toMatchObject({ page: 1, pageSize: 25, total: 1, totalPages: 1 });
      expect(prisma.visitRequest.findMany).toHaveBeenCalledWith({
        where: {
          property: {
            landlordId: 'landlord-1',
          },
        },
        skip: 0,
        take: 25,
        orderBy: { createdAt: 'desc' },
        include: {
          tenant: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
              homeDistrict: true,
              tenantProfile: {
                select: {
                  shareProfileWithVisitLandlords: true,
                  occupation: true,
                  maritalStatus: true,
                  householdSize: true,
                  hasChildren: true,
                  childrenCount: true,
                  youngestChildAge: true,
                  oldestChildAge: true,
                  hasPets: true,
                  petType: true,
                  smokingStatus: true,
                  returnTimePreference: true,
                  gender: true,
                  religion: true,
                  nationality: true,
                  budgetMin: true,
                  budgetMax: true,
                  bio: true,
                },
              },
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
              photos: { take: 1 },
            },
          },
        },
      });
    });

    it('includes additional profile details only for an opted-in active visit', async () => {
      prisma.visitRequest.count.mockResolvedValue(1);
      prisma.visitRequest.findMany.mockResolvedValue([{
        id: 'visit-2',
        status: 'REQUESTED',
        tenant: {
          id: 'tenant-2',
          fullName: 'Tenant Two',
          homeDistrict: 'Feni',
          tenantProfile: {
            shareProfileWithVisitLandlords: true,
            occupation: 'Teacher',
            maritalStatus: 'MARRIED',
            householdSize: 3,
            hasChildren: true,
            childrenCount: 1,
            youngestChildAge: 4,
            oldestChildAge: 4,
            hasPets: false,
            petType: null,
            smokingStatus: 'NON_SMOKER',
            returnTimePreference: '22:30',
            gender: 'OTHER',
            religion: 'Private',
            nationality: 'Private',
            budgetMin: null,
            budgetMax: null,
            bio: null,
          },
        },
      }]);

      const { data: [visit] } = await service.findLandlordVisits('landlord-1');

      expect(visit.tenant.tenantProfile).toMatchObject({
        fullProfileShared: true,
        maritalStatus: 'MARRIED',
        hasChildren: true,
        childrenCount: 1,
        youngestChildAge: 4,
        oldestChildAge: 4,
        returnTimePreference: '22:30',
        gender: 'OTHER',
        religion: 'Private',
        nationality: 'Private',
        homeDistrict: 'Feni',
      });
    });

    it('never includes opted-in full profile details for terminal visits', async () => {
      prisma.visitRequest.count.mockResolvedValue(1);
      prisma.visitRequest.findMany.mockResolvedValue([{
        id: 'visit-3',
        status: 'COMPLETED',
        tenant: {
          id: 'tenant-3',
          fullName: 'Tenant Three',
          tenantProfile: {
            shareProfileWithVisitLandlords: true,
            occupation: 'Teacher',
            maritalStatus: 'MARRIED',
            householdSize: 3,
            hasChildren: true,
            childrenCount: 1,
            youngestChildAge: 4,
            oldestChildAge: 4,
            hasPets: false,
            petType: null,
            smokingStatus: 'NON_SMOKER',
            returnTimePreference: '22:30',
            gender: 'OTHER',
            religion: 'Private',
            nationality: 'Private',
            budgetMin: null,
            budgetMax: null,
            bio: null,
          },
        },
      }]);

      const { data: [visit] } = await service.findLandlordVisits('landlord-1');

      expect(visit.tenant.tenantProfile.fullProfileShared).toBe(false);
      expect(visit.tenant.tenantProfile).not.toHaveProperty('religion');
      expect(visit.tenant.tenantProfile).not.toHaveProperty('homeDistrict');
    });

    it('applies status, search, and offset pagination before returning rows', async () => {
      prisma.visitRequest.count.mockResolvedValue(31);
      prisma.visitRequest.findMany.mockResolvedValue([]);

      const result = await service.findLandlordVisits('landlord-1', {
        page: 2,
        pageSize: 10,
        status: 'pending',
        search: 'Feni',
      });

      expect(result).toMatchObject({ page: 2, pageSize: 10, total: 31, totalPages: 4 });
      expect(prisma.visitRequest.count).toHaveBeenCalledWith({
        where: expect.objectContaining({
          property: { landlordId: 'landlord-1' },
          status: { in: ['PENDING', 'REQUESTED', 'RESCHEDULE_PROPOSED'] },
          AND: expect.arrayContaining([
            expect.objectContaining({ OR: expect.any(Array) }),
          ]),
        }),
      });
      expect(prisma.visitRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({
        skip: 10,
        take: 10,
      }));
    });
  });

  describe('updateStatus', () => {
    it('should update visit status as landlord', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'PENDING',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      const updatedVisit = { ...mockVisit, status: 'CONFIRMED' };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);
      prisma.visitRequest.update.mockResolvedValue(updatedVisit);

      const result = await service.updateStatus('visit-1', 'landlord-1', ['LANDLORD'], {
        status: 'CONFIRMED',
      } as any);

      expect(result).toEqual(updatedVisit);
      expect(prisma.visitRequest.update).toHaveBeenCalledWith({
        where: { id: 'visit-1' },
        data: { status: 'CONFIRMED' },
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
    });

    it('should throw NotFoundException for non-existent visit', async () => {
      prisma.visitRequest.findUnique.mockResolvedValue(null);

      await expect(service.updateStatus('visit-1', 'user-1', ['TENANT'], {
        status: 'CANCELLED',
      } as any)).rejects.toThrow('Visit request with ID visit-1 not found');
    });

    it('should throw ForbiddenException for unauthorized user', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'PENDING',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);

      await expect(service.updateStatus('visit-1', 'other-user', ['TENANT'], {
        status: 'CANCELLED',
      } as any)).rejects.toThrow('You do not have permission to modify this visit request');
    });
  });

  describe('generateOtp', () => {
    it('should generate OTP for visit verification', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);
      otpService.generateOtp.mockReturnValue('123456');
      prisma.visitRequest.update.mockResolvedValue({ ...mockVisit, otpCode: '123456' });

      const result = await service.generateOtp('visit-1', 'tenant-1', 'tenant');

      expect(result).toHaveProperty('otp');
      expect(otpService.generateOtp).toHaveBeenCalledWith(`visit-1-tenant`);
    });
  });

  describe('verifyOtp', () => {
    it('should verify OTP successfully when landlord enters tenant code', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);
      otpService.verifyOtp.mockReturnValue(true);
      prisma.visitRequest.update.mockResolvedValue({ ...mockVisit, tenantOtpVerifiedAt: new Date() });

      const result = await service.verifyOtp('visit-1', 'landlord-1', 'landlord', '123456');

      expect(result).toHaveProperty('tenantOtpVerifiedAt');
      expect(otpService.verifyOtp).toHaveBeenCalledWith(`visit-1-tenant`, '123456');
    });

    it('should verify OTP successfully when tenant enters landlord code (self check-in)', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);
      otpService.verifyOtp.mockReturnValue(true);
      prisma.visitRequest.update.mockResolvedValue({ ...mockVisit, landlordOtpVerifiedAt: new Date() });

      const result = await service.verifyOtp('visit-1', 'tenant-1', 'tenant', '654321');

      expect(result).toHaveProperty('landlordOtpVerifiedAt');
      expect(otpService.verifyOtp).toHaveBeenCalledWith(`visit-1-landlord`, '654321');
    });

    it('should reject invalid OTP', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);
      otpService.verifyOtp.mockReturnValue(false);

      await expect(service.verifyOtp('visit-1', 'landlord-1', 'landlord', '000000'))
        .rejects.toThrow('Invalid or expired OTP');
    });
  });

  describe('completeVisit', () => {
    it('should complete visit when both OTPs verified', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        landlordOtpVerifiedAt: new Date(),
        tenantOtpVerifiedAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      const updatedVisit = {
        ...mockVisit,
        status: 'COMPLETED',
        visitVerifiedAt: new Date(),
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);
      prisma.visitRequest.update.mockResolvedValue(updatedVisit);

      const result = await service.completeVisit('visit-1', 'landlord-1');

      expect(result).toEqual(updatedVisit);
      expect(prisma.visitRequest.update).toHaveBeenCalledWith({
        where: { id: 'visit-1' },
        data: {
          status: 'COMPLETED',
          visitVerifiedAt: expect.any(Date),
        },
      });
    });

    it('should throw error if OTPs not verified', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        landlordOtpVerifiedAt: null,
        tenantOtpVerifiedAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);

      await expect(service.completeVisit('visit-1', 'landlord-1'))
        .rejects.toThrow('Both parties must verify OTP before completing visit');
    });
  });

  describe('initiateTokenHold', () => {
    it('should initiate token hold for accepted visit', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        tokenHoldAmount: null,
        tokenHoldExpiresAt: null,
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      const updatedVisit = {
        ...mockVisit,
        tokenHoldAmount: 5000,
        tokenHoldExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);
      prisma.visitRequest.update.mockResolvedValue(updatedVisit);
      prisma.property.update.mockResolvedValue({
        id: 'prop-1',
        lockedByVisitId: 'visit-1',
        lockedUntil: updatedVisit.tokenHoldExpiresAt,
      });

      const result = await service.initiateTokenHold('visit-1', 'tenant-1', 5000);

      expect(result).toEqual(updatedVisit);
      expect(prisma.visitRequest.update).toHaveBeenCalledWith({
        where: { id: 'visit-1' },
        data: {
          tokenHoldAmount: 5000,
          tokenHoldExpiresAt: expect.any(Date),
        },
      });
      expect(prisma.property.update).toHaveBeenCalledWith({
        where: { id: 'prop-1' },
        data: {
          lockedByVisitId: 'visit-1',
          lockedUntil: expect.any(Date),
        },
      });
    });

    it('should throw error if token hold already exists', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        tokenHoldAmount: 5000,
        tokenHoldExpiresAt: new Date(),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);

      await expect(service.initiateTokenHold('visit-1', 'tenant-1', 5000))
        .rejects.toThrow('Token hold already initiated for this visit');
    });

    it('should throw NotFoundException for non-existent visit', async () => {
      prisma.visitRequest.findUnique.mockResolvedValue(null);

      await expect(service.initiateTokenHold('visit-1', 'tenant-1', 5000))
        .rejects.toThrow('Visit not found');
    });

    it('should throw ForbiddenException for non-tenant', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        status: 'ACCEPTED',
        tokenHoldAmount: null,
        property: { id: 'prop-1', landlordId: 'landlord-1' },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);

      await expect(service.initiateTokenHold('visit-1', 'other-user', 5000))
        .rejects.toThrow('Only tenant can initiate token hold');
    });

    it('should throw BadRequestException for non-accepted visit', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        status: 'PENDING',
        tokenHoldAmount: null,
        property: { id: 'prop-1', landlordId: 'landlord-1' },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);

      await expect(service.initiateTokenHold('visit-1', 'tenant-1', 5000))
        .rejects.toThrow('Token hold can only be initiated for accepted visits');
    });
  });

  describe('lockProperty', () => {
    it('should lock property for landlord', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        tokenHoldAmount: 5000,
        tokenHoldExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      const updatedProperty = {
        id: 'prop-1',
        lockedByVisitId: 'visit-1',
        lockedUntil: mockVisit.tokenHoldExpiresAt,
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);
      prisma.property.update.mockResolvedValue(updatedProperty);

      const result = await service.lockProperty('visit-1', 'landlord-1');

      expect(result).toEqual(updatedProperty);
      expect(prisma.property.update).toHaveBeenCalledWith({
        where: { id: 'prop-1' },
        data: {
          lockedByVisitId: 'visit-1',
          lockedUntil: mockVisit.tokenHoldExpiresAt,
        },
      });
    });

    it('should throw error if token hold not initiated', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        requestedDate: new Date(),
        requestedTime: '10:00',
        status: 'ACCEPTED',
        visitType: 'IN_PERSON',
        guestCount: 1,
        contactPhone: null,
        message: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        tokenHoldAmount: null,
        tokenHoldExpiresAt: null,
        property: {
          id: 'prop-1',
          title: 'Test Property',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);

      await expect(service.lockProperty('visit-1', 'landlord-1'))
        .rejects.toThrow('Token hold must be initiated before locking property');
    });

    it('should throw NotFoundException for non-existent visit', async () => {
      prisma.visitRequest.findUnique.mockResolvedValue(null);

      await expect(service.lockProperty('visit-1', 'landlord-1'))
        .rejects.toThrow('Visit not found');
    });

    it('should throw ForbiddenException for non-landlord', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        tokenHoldAmount: 5000,
        tokenHoldExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        property: {
          id: 'prop-1',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);

      await expect(service.lockProperty('visit-1', 'other-user'))
        .rejects.toThrow('Only landlord can lock property');
    });

    it('should throw BadRequestException for expired token hold', async () => {
      const mockVisit = {
        id: 'visit-1',
        tenantId: 'tenant-1',
        propertyId: 'prop-1',
        tokenHoldAmount: 5000,
        tokenHoldExpiresAt: new Date(Date.now() - 1000), // Expired
        property: {
          id: 'prop-1',
          landlordId: 'landlord-1',
        },
      };

      prisma.visitRequest.findUnique.mockResolvedValue(mockVisit);

      await expect(service.lockProperty('visit-1', 'landlord-1'))
        .rejects.toThrow('Token hold has expired');
    });
  });

  describe('unlockProperty', () => {
    it('should unlock expired property lock', async () => {
      const mockProperty = {
        id: 'prop-1',
        lockedByVisitId: 'visit-1',
        lockedUntil: new Date(Date.now() - 1000), // Expired 1 second ago
      };

      prisma.property.findUnique.mockResolvedValue(mockProperty);
      prisma.property.update.mockResolvedValue({
        ...mockProperty,
        lockedByVisitId: null,
        lockedUntil: null,
      });

      const result = await service.unlockProperty('prop-1');

      expect(result).toEqual({ unlocked: true });
      expect(prisma.property.update).toHaveBeenCalledWith({
        where: { id: 'prop-1' },
        data: {
          lockedByVisitId: null,
          lockedUntil: null,
        },
      });
    });

    it('should throw error for non-existent property', async () => {
      prisma.property.findUnique.mockResolvedValue(null);

      await expect(service.unlockProperty('prop-1'))
        .rejects.toThrow('Property not found');
    });
  });
});
