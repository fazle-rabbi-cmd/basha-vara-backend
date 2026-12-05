import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { PropertiesService } from './properties.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('PropertiesService - Search & Filter Tests', () => {
  let service: PropertiesService;
  let prisma: any;

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ features: [] }),
    }));

    const mockPrisma = {
      property: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        groupBy: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      tenantProfile: {
        findUnique: vi.fn(),
      },
      amenity: {
        findMany: vi.fn(),
        create: vi.fn(),
      },
      propertyPhoto: {
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      propertyAmenity: {
        create: vi.fn(),
        deleteMany: vi.fn(),
      },
      favourite: {
        findUnique: vi.fn(),
      },
      $transaction: vi.fn((callback) => callback(mockPrisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PropertiesService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<PropertiesService>(PropertiesService);
    prisma = module.get(PrismaService);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  describe('findAll', () => {
    it('should return paginated properties', async () => {
      const mockProperties = [
        {
          id: 'prop-1',
          title: 'Test Property',
          description: 'Test description',
          propertyType: 'APARTMENT',
          rentAmount: 25000,
          depositAmount: 50000,
          bedrooms: 2,
          bathrooms: 1,
          areaSqft: 1000,
          floor: 1,
          totalFloors: 5,
          addressLine: '123 Test St',
          area: 'Dhanmondi',
          city: 'Dhaka',
          district: 'Dhaka',
          lat: 23.7461,
          lng: 90.3742,
          availableFrom: new Date(),
          status: 'PUBLISHED',
          viewCount: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          landlordId: 'landlord-1',
          photos: [],
          amenities: [],
          landlord: {
            id: 'landlord-1',
            fullName: 'Test Landlord',
            avatarUrl: null,
            landlordProfile: null,
          },
        },
      ];

      prisma.property.count.mockResolvedValue(1);
      prisma.property.findMany.mockResolvedValue(mockProperties);

      const result = await service.findAll({ page: 1, limit: 12 } as any);

      expect(result).toEqual({
        data: mockProperties,
        total: 1,
        page: 1,
        limit: 12,
        pageSize: 12,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      });
    });

    it('should filter by area', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ area: 'Dhanmondi' } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          area: { contains: 'Dhanmondi', mode: 'insensitive' },
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should filter by city', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ city: 'Dhaka' } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          city: { contains: 'Dhaka', mode: 'insensitive' },
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should filter by district and match any preferred area', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({
        district: 'Dhaka',
        areas: ['Gulshan', 'Dhanmondi'],
      } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          district: { contains: 'Dhaka', mode: 'insensitive' },
          AND: [
            {
              OR: [
                { area: { contains: 'Gulshan', mode: 'insensitive' } },
                { area: { contains: 'Dhanmondi', mode: 'insensitive' } },
              ],
            },
          ],
        }),
      }));
    });

    it('should filter by property type', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ propertyType: 'APARTMENT' } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          propertyType: 'APARTMENT',
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should filter by bedrooms and bathrooms', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ bedrooms: 2, bathrooms: 1 } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          bedrooms: { gte: 2 },
          bathrooms: { gte: 1 },
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should filter by rent range', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ minRent: 10000, maxRent: 50000 } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          rentAmount: {
            gte: expect.any(Object),
            lte: expect.any(Object),
          },
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should search by title, description, area, or address', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ search: 'test' } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          OR: [
            { title: { contains: 'test', mode: 'insensitive' } },
            { description: { contains: 'test', mode: 'insensitive' } },
            { area: { contains: 'test', mode: 'insensitive' } },
            { addressLine: { contains: 'test', mode: 'insensitive' } },
          ],
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should filter by amenities', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ amenities: ['wifi', 'gym'] } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            expect.objectContaining({
              amenities: expect.objectContaining({
                some: expect.objectContaining({
                  amenity: { slug: 'wifi' },
                }),
              }),
            }),
            expect.objectContaining({
              amenities: expect.objectContaining({
                some: expect.objectContaining({
                  amenity: { slug: 'gym' },
                }),
              }),
            }),
          ]),
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should handle pagination correctly', async () => {
      prisma.property.count.mockResolvedValue(25);
      prisma.property.findMany.mockResolvedValue([]);

      const result = await service.findAll({ page: 2, limit: 10 } as any);

      expect(result.page).toBe(2);
      expect(result.limit).toBe(10);
      expect(result.totalPages).toBe(3);
      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.any(Object),
        skip: 10,
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should sort by different fields', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ sortBy: 'rentAmount', sortOrder: 'asc' } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.any(Object),
        skip: 0,
        take: 12,
        orderBy: { rentAmount: 'asc' },
        include: expect.any(Object),
      });
    });

    it('should filter by availableBy date', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      const availableBy = new Date('2025-01-01');
      await service.findAll({ availableBy } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          availableFrom: { lte: availableBy },
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should filter by amenity UUID', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      const uuid = '123e4567-e89b-12d3-a456-426614174000';
      await service.findAll({ amenities: [uuid] } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            expect.objectContaining({
              amenities: expect.objectContaining({
                some: expect.objectContaining({
                  amenity: { id: uuid },
                }),
              }),
            }),
          ]),
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should filter by minRent only', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ minRent: 15000 } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          rentAmount: expect.objectContaining({
            gte: expect.any(Object),
          }),
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });

    it('should filter by maxRent only', async () => {
      prisma.property.count.mockResolvedValue(0);
      prisma.property.findMany.mockResolvedValue([]);

      await service.findAll({ maxRent: 30000 } as any);

      expect(prisma.property.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          rentAmount: expect.objectContaining({
            lte: expect.any(Object),
          }),
        }),
        skip: 0,
        take: 12,
        orderBy: { createdAt: 'desc' },
        include: expect.any(Object),
      });
    });
  });

  describe('getLocationSuggestions', () => {
    it('suggests Feni district from map data even without a published listing', async () => {
      prisma.property.findMany.mockResolvedValue([]);
      vi.mocked(global.fetch).mockResolvedValue({
        ok: true,
        json: async () => ({
          features: [
            { properties: {
              name: 'Feni District',
              countrycode: 'BD',
              osm_key: 'boundary',
              osm_value: 'administrative',
              extra: { admin_level: '5' },
              state: 'Chattogram Division',
            } },
            { properties: {
              name: 'Dhaka District',
              countrycode: 'BD',
              osm_key: 'boundary',
              osm_value: 'administrative',
              extra: { admin_level: '5' },
            } },
            { properties: {
              name: 'Feni',
              countrycode: 'US',
              osm_key: 'boundary',
              osm_value: 'administrative',
              extra: { admin_level: '5' },
            } },
          ],
        }),
      } as Response);

      await expect(service.getLocationSuggestions({
        level: 'district',
        query: 'Feni',
      } as any)).resolves.toEqual([{ value: 'Feni', context: 'Chattogram Division' }]);
    });

    it('scopes city suggestions to the selected district and country', async () => {
      prisma.property.findMany.mockResolvedValue([]);
      vi.mocked(global.fetch).mockResolvedValue({
        ok: true,
        json: async () => ({
          features: [
            { properties: {
              name: 'Feni',
              countrycode: 'BD',
              osm_key: 'place',
              osm_value: 'city',
              type: 'city',
              county: 'Feni Sadar Upazila',
            } },
            { properties: {
              name: 'Chattogram',
              countrycode: 'BD',
              osm_key: 'place',
              osm_value: 'city',
              type: 'city',
              county: 'Chattogram District',
            } },
          ],
        }),
      } as Response);

      await expect(service.getLocationSuggestions({
        level: 'city',
        query: 'Fe',
        district: 'Feni',
      } as any)).resolves.toEqual([{ value: 'Feni', context: 'Feni' }]);

      const requestUrl = new URL(String(vi.mocked(global.fetch).mock.calls[0][0]));
      expect(requestUrl.searchParams.get('q')).toBe('Fe, Feni, Bangladesh');
      expect(requestUrl.searchParams.get('bbox')).toBe('88.0,20.5,92.7,26.7');
    });

    it('returns neighborhood place results for the selected city', async () => {
      prisma.property.findMany.mockResolvedValue([]);
      vi.mocked(global.fetch).mockResolvedValue({
        ok: true,
        json: async () => ({
          features: [
            { properties: {
              name: 'Gulshan',
              countrycode: 'BD',
              city: 'Dhaka',
              osm_key: 'place',
              osm_value: 'suburb',
            } },
            { properties: {
              name: 'Gulshan Mosque',
              countrycode: 'BD',
              city: 'Dhaka',
              osm_key: 'amenity',
              osm_value: 'place_of_worship',
            } },
          ],
        }),
      } as Response);

      await expect(service.getLocationSuggestions({
        level: 'area',
        query: 'Gul',
        district: 'Dhaka',
        city: 'Dhaka',
      } as any)).resolves.toEqual([{ value: 'Gulshan', context: 'Dhaka, Dhaka' }]);
    });

    it('returns matching published districts only', async () => {
      prisma.property.findMany.mockResolvedValue([{ district: 'Dhaka' }]);

      await expect(service.getLocationSuggestions({
        level: 'district',
        query: 'dha',
      } as any)).resolves.toEqual([{ value: 'Dhaka', context: 'District' }]);

      expect(prisma.property.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          status: 'PUBLISHED',
          district: { contains: 'dha', mode: 'insensitive' },
        },
        distinct: ['district'],
        take: 8,
      }));
    });

    it('scopes city suggestions to the selected district', async () => {
      prisma.property.findMany.mockResolvedValue([{ city: 'Dhaka', district: 'Dhaka' }]);

      await expect(service.getLocationSuggestions({
        level: 'city',
        query: 'dha',
        district: 'Dhaka',
      } as any)).resolves.toEqual([{ value: 'Dhaka', context: 'Dhaka' }]);

      expect(prisma.property.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          status: 'PUBLISHED',
          district: { contains: 'Dhaka', mode: 'insensitive' },
          city: { contains: 'dha', mode: 'insensitive' },
        },
        distinct: ['city', 'district'],
      }));
    });

    it('scopes area suggestions to the selected district and city', async () => {
      prisma.property.findMany.mockResolvedValue([{
        area: 'Dhanmondi',
        city: 'Dhaka',
        district: 'Dhaka',
      }]);

      await expect(service.getLocationSuggestions({
        level: 'area',
        query: 'dhan',
        district: 'Dhaka',
        city: 'Dhaka',
      } as any)).resolves.toEqual([{ value: 'Dhanmondi', context: 'Dhaka, Dhaka' }]);

      expect(prisma.property.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          status: 'PUBLISHED',
          district: { contains: 'Dhaka', mode: 'insensitive' },
          city: { contains: 'Dhaka', mode: 'insensitive' },
          area: { contains: 'dhan', mode: 'insensitive' },
        },
        distinct: ['area', 'city', 'district'],
      }));
    });

    it('skips the database for queries shorter than two characters', async () => {
      await expect(service.getLocationSuggestions({
        level: 'district',
        query: 'd',
      } as any)).resolves.toEqual([]);
      expect(prisma.property.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getQuickFilterFacets', () => {
    it('returns live published property types and popular areas with counts', async () => {
      prisma.property.groupBy
        .mockResolvedValueOnce([
          { propertyType: 'APARTMENT', _count: { _all: 12 } },
          { propertyType: 'FLAT', _count: { _all: 8 } },
        ])
        .mockResolvedValueOnce([
          { area: 'Gulshan', _count: { _all: 9 } },
          { area: 'Feni Sadar', _count: { _all: 4 } },
        ]);

      await expect(service.getQuickFilterFacets()).resolves.toEqual({
        propertyTypes: [
          { value: 'apartment', count: 12 },
          { value: 'flat', count: 8 },
        ],
        areas: [
          { value: 'Gulshan', count: 9 },
          { value: 'Feni Sadar', count: 4 },
        ],
      });

      expect(prisma.property.groupBy).toHaveBeenNthCalledWith(1, expect.objectContaining({
        by: ['propertyType'],
        where: { status: 'PUBLISHED' },
        take: 5,
      }));
      expect(prisma.property.groupBy).toHaveBeenNthCalledWith(2, expect.objectContaining({
        by: ['area'],
        where: { status: 'PUBLISHED', area: { not: '' } },
        take: 8,
      }));
    });
  });

  describe('validateCoordinatePair', () => {
    it('should validate coordinates in create', async () => {
      await expect(service.create('landlord-1', {
        title: 'Test',
        lat: 91, // Invalid latitude
        lng: 90.3742,
      } as any)).rejects.toThrow('Provide a valid latitude and longitude together');
    });

    it('should validate coordinates in update', async () => {
      prisma.property.findUnique.mockResolvedValue({
        id: 'prop-1',
        landlordId: 'landlord-1',
        status: 'DRAFT',
      });

      await expect(service.update('prop-1', 'landlord-1', ['LANDLORD'], {
        lat: 23.7461,
        // lng missing
      } as any)).rejects.toThrow('Provide a valid latitude and longitude together');
    });
  });
});
