import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PropertyStatus, AmenityCategory } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import { PropertyQueryDto } from './dto/property-query.dto.js';
import { LandlordPropertyQueryDto } from './dto/landlord-property-query.dto.js';
import { CreateCustomAmenityDto } from './dto/create-custom-amenity.dto.js';
import { LocationSuggestionQueryDto } from './dto/location-suggestion-query.dto.js';
import { buildPaginatedResult, resolvePagination } from '../common/pagination/pagination.util.js';

export interface LocationSuggestion {
  value: string;
  context: string;
}

interface PhotonLocationProperties {
  name?: string;
  countrycode?: string;
  city?: string;
  district?: string;
  county?: string;
  state?: string;
  osm_key?: string;
  osm_value?: string;
  type?: string;
  extra?: { admin_level?: string };
}

@Injectable()
export class PropertiesService {
  private readonly logger = new Logger(PropertiesService.name);
  private readonly locationSuggestionCache = new Map<string, { expiresAt: number; values: LocationSuggestion[] }>();

  constructor(private prisma: PrismaService) {}

  private validateCoordinatePair(lat?: number, lng?: number) {
    if (lat === undefined && lng === undefined) return;
    if (
      lat === undefined || lng === undefined ||
      !Number.isFinite(lat) || !Number.isFinite(lng) ||
      lat < -90 || lat > 90 || lng < -180 || lng > 180
    ) {
      throw new BadRequestException('Provide a valid latitude and longitude together.');
    }
  }

  private buildPropertyWhere(query: PropertyQueryDto): Prisma.PropertyWhereInput {
    const where: Prisma.PropertyWhereInput = {
      status: query.status ?? PropertyStatus.PUBLISHED,
    };

    if (query.area) {
      where.area = { contains: query.area.trim(), mode: 'insensitive' };
    }

    if (query.city) {
      where.city = { contains: query.city.trim(), mode: 'insensitive' };
    }

    if (query.district) {
      where.district = { contains: query.district.trim(), mode: 'insensitive' };
    }

    if (query.propertyType) {
      where.propertyType = query.propertyType;
    }

    if (query.bedrooms) {
      where.bedrooms = { gte: Number(query.bedrooms) };
    }

    if (query.bathrooms) {
      where.bathrooms = { gte: Number(query.bathrooms) };
    }

    if (query.availableBy) {
      where.availableFrom = { lte: query.availableBy };
    }

    if (query.minRent !== undefined || query.maxRent !== undefined) {
      where.rentAmount = {};
      if (query.minRent !== undefined) {
        where.rentAmount.gte = new Prisma.Decimal(query.minRent);
      }
      if (query.maxRent !== undefined) {
        where.rentAmount.lte = new Prisma.Decimal(query.maxRent);
      }
    }

    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { description: { contains: s, mode: 'insensitive' } },
        { area: { contains: s, mode: 'insensitive' } },
        { addressLine: { contains: s, mode: 'insensitive' } },
      ];
    }

    const additionalConditions: Prisma.PropertyWhereInput[] = [];
    if (query.areas?.length) {
      additionalConditions.push({
        OR: query.areas.map((area) => ({
          area: { contains: area.trim(), mode: 'insensitive' },
        })),
      });
    }

    if (query.amenities && query.amenities.length > 0) {
      additionalConditions.push(...query.amenities.map((amenity) => {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(amenity);
        return {
          amenities: {
            some: {
              amenity: isUuid ? { id: amenity } : { slug: amenity },
            },
          },
        };
      }));
    }

    if (additionalConditions.length) where.AND = additionalConditions;
    return where;
  }

  private async queryProperties(where: Prisma.PropertyWhereInput, query: PropertyQueryDto) {
    const { page, limit, skip } = resolvePagination(query, { defaultLimit: 12 });
    const sortField = query.sortBy || 'createdAt';
    const sortDirection = query.sortOrder || 'desc';
    const orderBy: Prisma.PropertyOrderByWithRelationInput = {
      [sortField]: sortDirection,
    };

    const [total, properties] = await Promise.all([
      this.prisma.property.count({ where }),
      this.prisma.property.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          photos: {
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
          },
          amenities: {
            include: {
              amenity: true,
            },
          },
          landlord: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
              landlordProfile: true,
            },
          },
        },
      }),
    ]);

    const formatted = properties.map((prop) => ({
      ...prop,
      amenities: prop.amenities.map((pa) => pa.amenity),
    }));

    return buildPaginatedResult(formatted, total, page, limit);
  }

  async findAll(query: PropertyQueryDto) {
    const where = this.buildPropertyWhere(query);
    return this.queryProperties(where, query);
  }

  async getLocationSuggestions({ level, query, district, city }: LocationSuggestionQueryDto) {
    const search = query.trim();
    if (search.length < 2) return [];

    const cacheKey = [level, search, district || '', city || ''].map((part) => part.toLocaleLowerCase()).join('|');
    const cached = this.locationSuggestionCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.values;

    const [mapSuggestions, listingSuggestions] = await Promise.all([
      this.getPhotonLocationSuggestions(level, search, district, city),
      this.getListingLocationSuggestions(level, search, district, city),
    ]);

    const seen = new Set<string>();
    const values = [...mapSuggestions, ...listingSuggestions].filter((suggestion) => {
      const key = suggestion.value.trim().toLocaleLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 8);

    this.locationSuggestionCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, values });
    if (this.locationSuggestionCache.size > 500) {
      const oldestKey = this.locationSuggestionCache.keys().next().value;
      if (oldestKey) this.locationSuggestionCache.delete(oldestKey);
    }

    return values;
  }

  private async getListingLocationSuggestions(
    level: LocationSuggestionQueryDto['level'],
    search: string,
    district?: string,
    city?: string,
  ): Promise<LocationSuggestion[]> {

    const where: Prisma.PropertyWhereInput = { status: PropertyStatus.PUBLISHED };

    if (level === 'district') {
      where.district = { contains: search, mode: 'insensitive' };
      const rows = await this.prisma.property.findMany({
        where,
        select: { district: true },
        distinct: ['district'],
        orderBy: { district: 'asc' },
        take: 8,
      });
      return rows.map(({ district: value }) => ({ value, context: 'District' }));
    }

    if (district?.trim()) {
      where.district = { contains: district.trim(), mode: 'insensitive' };
    }

    if (level === 'city') {
      where.city = { contains: search, mode: 'insensitive' };
      const rows = await this.prisma.property.findMany({
        where,
        select: { city: true, district: true },
        distinct: ['city', 'district'],
        orderBy: { city: 'asc' },
        take: 8,
      });
      return rows.map(({ city: value, district: parent }) => ({ value, context: parent }));
    }

    if (city?.trim()) {
      where.city = { contains: city.trim(), mode: 'insensitive' };
    }
    where.area = { contains: search, mode: 'insensitive' };
    const rows = await this.prisma.property.findMany({
      where,
      select: { area: true, city: true, district: true },
      distinct: ['area', 'city', 'district'],
      orderBy: { area: 'asc' },
      take: 8,
    });
    return rows.map(({ area: value, city: parent, district: region }) => ({
      value,
      context: [parent, region].filter(Boolean).join(', '),
    }));
  }

  private async getPhotonLocationSuggestions(
    level: LocationSuggestionQueryDto['level'],
    query: string,
    district?: string,
    city?: string,
  ): Promise<LocationSuggestion[]> {
    try {
      const endpoint = process.env.PHOTON_API_URL || 'https://photon.komoot.io/api/';
      const url = new URL(endpoint);
      const searchParts = [query];
      if (level === 'city' && district) searchParts.push(district);
      if (level === 'area' && city) searchParts.push(city);
      if (level === 'area' && district) searchParts.push(district);
      searchParts.push('Bangladesh');

      url.searchParams.set('q', searchParts.join(', '));
      url.searchParams.set('limit', '15');
      url.searchParams.set('lang', 'en');
      url.searchParams.set('bbox', '88.0,20.5,92.7,26.7');

      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3500),
      });
      if (!response.ok) throw new Error(`Photon returned ${response.status}`);

      const payload = await response.json() as { features?: { properties?: PhotonLocationProperties }[] };
      return (payload.features || []).flatMap(({ properties }) => {
        if (!properties || properties.countrycode?.toUpperCase() !== 'BD' || !properties.name?.trim()) {
          return [];
        }

        const name = properties.name.trim();
        const osmKey = properties.osm_key?.toLowerCase();
        const osmValue = properties.osm_value?.toLowerCase();
        const value = level === 'district' ? name.replace(/\s+(district|zila|zilla)$/i, '').trim() : name;
        if (!value.toLocaleLowerCase().includes(query.toLocaleLowerCase())) return [];

        if (level === 'district') {
          if (osmKey !== 'boundary' || osmValue !== 'administrative' || properties.extra?.admin_level !== '5') {
            return [];
          }
          return [{ value, context: properties.state || 'Bangladesh' }];
        }

        if (level === 'city') {
          const cityPlaceTypes = ['city', 'town', 'village', 'municipality'];
          const parentDistrict = district?.trim().toLocaleLowerCase();
          const parentFields = [properties.district, properties.county, properties.city, properties.name]
            .filter(Boolean)
            .map((field) => field!.toLocaleLowerCase());
          const matchesDistrict = !parentDistrict || parentFields.some((field) =>
            field === parentDistrict || field.startsWith(`${parentDistrict} `),
          );
          if (osmKey !== 'place' || !cityPlaceTypes.includes(osmValue || '') || !matchesDistrict) return [];
          return [{ value, context: district || properties.state || 'Bangladesh' }];
        }

        const areaPlaceTypes = ['suburb', 'neighbourhood', 'quarter', 'locality'];
        if (osmKey !== 'place' || !areaPlaceTypes.includes(osmValue || '')) return [];
        if (city && properties.city?.toLocaleLowerCase() !== city.trim().toLocaleLowerCase()) return [];
        return [{ value, context: [properties.city || city, district].filter(Boolean).join(', ') }];
      });
    } catch (error) {
      this.logger.warn(`Photon location lookup failed; using published listings only: ${error instanceof Error ? error.message : 'unknown error'}`);
      return [];
    }
  }

  private buildCompatibilityConditions(tenantProfile: any): Prisma.PropertyWhereInput[] {
    const conditions: Prisma.PropertyWhereInput[] = [];

    const tenantOccupation = tenantProfile.occupation?.toLowerCase() || '';
    const isStudent = tenantOccupation.includes('student') || tenantOccupation.includes('university') || tenantOccupation.includes('college');
    const isWorking = !isStudent && tenantOccupation.length > 0;
    const allowedOccupations = [null, 'ANY', 'BOTH'];
    if (isStudent) allowedOccupations.push('STUDENT');
    if (isWorking) allowedOccupations.push('WORKING');
    conditions.push({
      OR: allowedOccupations.map((val) => ({ allowedOccupation: val })),
    });

    if (tenantProfile.maritalStatus) {
      conditions.push({
        OR: [
          { allowedMaritalStatus: null },
          { allowedMaritalStatus: 'ANY' },
          { allowedMaritalStatus: tenantProfile.maritalStatus },
        ],
      });
    }

    const isFamily = tenantProfile.maritalStatus === 'MARRIED' || Boolean(tenantProfile.householdSize && tenantProfile.householdSize > 1);
    conditions.push({
      OR: [
        { allowedFamilyType: null },
        { allowedFamilyType: 'ANY' },
        { allowedFamilyType: isFamily ? 'FAMILY' : 'BACHELOR' },
      ],
    });

    if (tenantProfile.householdSize) {
      conditions.push(
        { OR: [{ maxFamilySize: null }, { maxFamilySize: { gte: tenantProfile.householdSize } }] },
        { OR: [{ maxOccupancy: null }, { maxOccupancy: { gte: tenantProfile.householdSize } }] },
      );
    }

    if (tenantProfile.hasChildren && tenantProfile.childrenCount && tenantProfile.childrenCount > 0) {
      if (tenantProfile.youngestChildAge !== null && tenantProfile.youngestChildAge !== undefined) {
        conditions.push({
          OR: [{ minChildrenAge: null }, { minChildrenAge: { lte: tenantProfile.youngestChildAge } }],
        });
        const youngestAge = tenantProfile.youngestChildAge;
        if (youngestAge < 2) conditions.push({ allowInfants: true });
        if (youngestAge >= 2 && youngestAge <= 5) conditions.push({ allowToddlers: true });
        if (youngestAge >= 6 && youngestAge <= 12) conditions.push({ allowSchoolAge: true });
        if (youngestAge >= 13 && youngestAge <= 17) conditions.push({ allowTeens: true });
      }
      if (tenantProfile.oldestChildAge !== null && tenantProfile.oldestChildAge !== undefined) {
        conditions.push({
          OR: [{ maxChildrenAge: null }, { maxChildrenAge: { gte: tenantProfile.oldestChildAge } }],
        });
      }
    }

    if (tenantProfile.hasPets) {
      conditions.push({ allowPets: true });
    }
    if (tenantProfile.smokingStatus === 'SMOKER') {
      conditions.push({ allowSmoking: true });
    }
    if (tenantProfile.returnTimePreference) {
      conditions.push({
        OR: [
          { strictReturnTime: false },
          { minReturnTime: null },
          { minReturnTime: { gte: tenantProfile.returnTimePreference } },
        ],
      });
    }
    if (tenantProfile.gender) {
      conditions.push({
        OR: [
          { preferredGender: null },
          { preferredGender: 'ANY' },
          { preferredGender: tenantProfile.gender },
        ],
      });
    }

    return conditions;
  }

  private isPropertyCompatible(property: any, tenantProfile: any): boolean {
    if (property.allowedOccupation && property.allowedOccupation !== 'ANY' && property.allowedOccupation !== 'BOTH') {
      const tenantOccupation = tenantProfile.occupation?.toLowerCase() || '';
      const isStudent = tenantOccupation.includes('student') || tenantOccupation.includes('university') || tenantOccupation.includes('college');
      const isWorking = !isStudent && tenantOccupation.length > 0;
      if (property.allowedOccupation === 'STUDENT' && !isStudent) return false;
      if (property.allowedOccupation === 'WORKING' && !isWorking) return false;
    }

    if (property.allowedMaritalStatus && property.allowedMaritalStatus !== 'ANY') {
      if (tenantProfile.maritalStatus !== property.allowedMaritalStatus) return false;
    }

    if (property.allowedFamilyType && property.allowedFamilyType !== 'ANY') {
      const isFamily = tenantProfile.maritalStatus === 'MARRIED' || (tenantProfile.householdSize && tenantProfile.householdSize > 1);
      if (property.allowedFamilyType === 'FAMILY' && !isFamily) return false;
      if (property.allowedFamilyType === 'BACHELOR' && isFamily) return false;
    }

    if (property.maxFamilySize && tenantProfile.householdSize && tenantProfile.householdSize > property.maxFamilySize) {
      return false;
    }

    if (property.maxOccupancy && tenantProfile.householdSize && tenantProfile.householdSize > property.maxOccupancy) {
      return false;
    }

    if (tenantProfile.hasChildren && tenantProfile.childrenCount && tenantProfile.childrenCount > 0) {
      if (property.minChildrenAge !== null && property.minChildrenAge !== undefined && tenantProfile.youngestChildAge) {
        if (tenantProfile.youngestChildAge < property.minChildrenAge) return false;
      }
      if (property.maxChildrenAge !== null && property.maxChildrenAge !== undefined && tenantProfile.oldestChildAge) {
        if (tenantProfile.oldestChildAge > property.maxChildrenAge) return false;
      }
      if (tenantProfile.youngestChildAge !== null && tenantProfile.youngestChildAge !== undefined) {
        const youngestAge = tenantProfile.youngestChildAge;
        if (youngestAge < 2 && !property.allowInfants) return false;
        if (youngestAge >= 2 && youngestAge <= 5 && !property.allowToddlers) return false;
        if (youngestAge >= 6 && youngestAge <= 12 && !property.allowSchoolAge) return false;
        if (youngestAge >= 13 && youngestAge <= 17 && !property.allowTeens) return false;
      }
    }

    if (!property.allowPets && tenantProfile.hasPets) return false;
    if (!property.allowSmoking && tenantProfile.smokingStatus === 'SMOKER') return false;

    if (property.strictReturnTime && property.minReturnTime && tenantProfile.returnTimePreference) {
      if (tenantProfile.returnTimePreference > property.minReturnTime) return false;
    }

    if (property.preferredGender && property.preferredGender !== 'ANY') {
      if (tenantProfile.gender !== property.preferredGender) return false;
    }

    return true;
  }

  async findCompatibleProperties(tenantId: string, query: PropertyQueryDto) {
    const tenantProfile = await this.prisma.tenantProfile.findUnique({
      where: { userId: tenantId },
    });

    if (!tenantProfile) {
      return this.findAll(query);
    }

    const baseWhere = this.buildPropertyWhere(query);
    const existingAnd = Array.isArray(baseWhere.AND) ? baseWhere.AND : baseWhere.AND ? [baseWhere.AND] : [];
    const where: Prisma.PropertyWhereInput = {
      ...baseWhere,
      AND: [...existingAnd, ...this.buildCompatibilityConditions(tenantProfile)],
    };

    const result = await this.queryProperties(where, query);
    const compatibleProperties = result.data.filter((property) =>
      this.isPropertyCompatible(property, tenantProfile),
    );
    const effectiveTotal = compatibleProperties.length < result.data.length
      ? compatibleProperties.length
      : result.total;

    return buildPaginatedResult(compatibleProperties, effectiveTotal, result.page, result.limit);
  }

  async findById(id: string, currentUserId?: string) {
    const property = await this.prisma.property.findUnique({
      where: { id },
      include: {
        photos: {
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        },
        amenities: {
          include: {
            amenity: true,
          },
        },
        landlord: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            avatarUrl: true,
            landlordProfile: true,
          },
        },
      },
    });

    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }

    // Increment viewCount asynchronously
    await this.prisma.property
      .update({
        where: { id },
        data: { viewCount: { increment: 1 } },
      })
      .catch(() => {});

    let isFavourited = false;
    if (currentUserId) {
      const fav = await this.prisma.favourite.findUnique({
        where: {
          tenantId_propertyId: {
            tenantId: currentUserId,
            propertyId: id,
          },
        },
      });
      isFavourited = !!fav;
    }

    return {
      ...property,
      amenities: property.amenities.map((pa) => pa.amenity),
      isFavourited,
    };
  }

  async create(landlordId: string, dto: CreatePropertyDto) {
    this.validateCoordinatePair(dto.lat, dto.lng);
    return this.prisma.$transaction(async (tx) => {
      const property = await tx.property.create({
        data: {
          landlordId,
          title: dto.title.trim(),
          description: dto.description.trim(),
          propertyType: dto.propertyType,
          rentAmount: new Prisma.Decimal(dto.rentAmount),
          depositAmount: dto.depositAmount !== undefined ? new Prisma.Decimal(dto.depositAmount) : null,
          bedrooms: dto.bedrooms,
          bathrooms: dto.bathrooms,
          areaSqft: dto.areaSqft,
          floor: dto.floor,
          totalFloors: dto.totalFloors,
          balconyCount: dto.balconyCount,
          addressLine: dto.addressLine.trim(),
          area: dto.area.trim(),
          city: dto.city?.trim() || 'Dhaka',
          district: dto.district?.trim() || 'Dhaka',
          lat: dto.lat,
          lng: dto.lng,
          availableFrom: dto.availableFrom,
          status: dto.status ?? PropertyStatus.DRAFT,
          photos: dto.photos && dto.photos.length > 0
            ? {
                create: dto.photos.map((p, index) => ({
                  url: p.url,
                  caption: p.caption,
                  isPrimary: p.isPrimary ?? index === 0,
                  sortOrder: p.sortOrder ?? index,
                })),
              }
            : undefined,
          amenities: dto.amenityIds && dto.amenityIds.length > 0
            ? {
                create: dto.amenityIds.map((amenityId) => ({
                  amenityId,
                })),
              }
            : undefined,
          // Landlord Preferences
          allowedOccupation: dto.allowedOccupation,
          allowedMaritalStatus: dto.allowedMaritalStatus,
          allowedFamilyType: dto.allowedFamilyType,
          maxFamilySize: dto.maxFamilySize,
          maxOccupancy: dto.maxOccupancy,
          minChildrenAge: dto.minChildrenAge,
          maxChildrenAge: dto.maxChildrenAge,
          allowInfants: dto.allowInfants ?? true,
          allowToddlers: dto.allowToddlers ?? true,
          allowSchoolAge: dto.allowSchoolAge ?? true,
          allowTeens: dto.allowTeens ?? true,
          allowPets: dto.allowPets ?? false,
          allowSmoking: dto.allowSmoking ?? false,
          strictReturnTime: dto.strictReturnTime ?? false,
          minReturnTime: dto.minReturnTime,
          quietHoursStart: dto.quietHoursStart,
          quietHoursEnd: dto.quietHoursEnd,
          preferredGender: dto.preferredGender,
        },
        include: {
          photos: true,
          amenities: {
            include: { amenity: true },
          },
        },
      });

      return {
        ...property,
        amenities: property.amenities.map((pa) => pa.amenity),
      };
    });
  }

  async update(id: string, userId: string, roles: string[], dto: UpdatePropertyDto) {
    this.validateCoordinatePair(dto.lat, dto.lng);
    const property = await this.prisma.property.findUnique({
      where: { id },
      include: { photos: true, amenities: true },
    });

    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }

    const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
    if (!isAdmin && property.landlordId !== userId) {
      throw new ForbiddenException('You do not have permission to modify this property');
    }

    return this.prisma.$transaction(async (tx) => {
      // If new amenities provided, replace existing relations
      if (dto.amenityIds !== undefined) {
        await tx.propertyAmenity.deleteMany({
          where: { propertyId: id },
        });

        if (dto.amenityIds.length > 0) {
          await tx.propertyAmenity.createMany({
            data: dto.amenityIds.map((amenityId) => ({
              propertyId: id,
              amenityId,
            })),
          });
        }
      }

      // If new photos provided, replace existing
      if (dto.photos !== undefined) {
        await tx.propertyPhoto.deleteMany({
          where: { propertyId: id },
        });

        if (dto.photos.length > 0) {
          await tx.propertyPhoto.createMany({
            data: dto.photos.map((p, idx) => ({
              propertyId: id,
              url: p.url,
              caption: p.caption,
              isPrimary: p.isPrimary ?? idx === 0,
              sortOrder: p.sortOrder ?? idx,
            })),
          });
        }
      }

      const updated = await tx.property.update({
        where: { id },
        data: {
          ...(dto.title !== undefined && { title: dto.title.trim() }),
          ...(dto.description !== undefined && { description: dto.description.trim() }),
          ...(dto.propertyType !== undefined && { propertyType: dto.propertyType }),
          ...(dto.rentAmount !== undefined && { rentAmount: new Prisma.Decimal(dto.rentAmount) }),
          ...(dto.depositAmount !== undefined && {
            depositAmount: dto.depositAmount !== null ? new Prisma.Decimal(dto.depositAmount) : null,
          }),
          ...(dto.bedrooms !== undefined && { bedrooms: dto.bedrooms }),
          ...(dto.bathrooms !== undefined && { bathrooms: dto.bathrooms }),
          ...(dto.areaSqft !== undefined && { areaSqft: dto.areaSqft }),
          ...(dto.floor !== undefined && { floor: dto.floor }),
          ...(dto.totalFloors !== undefined && { totalFloors: dto.totalFloors }),
          ...(dto.balconyCount !== undefined && { balconyCount: dto.balconyCount }),
          ...(dto.addressLine !== undefined && { addressLine: dto.addressLine.trim() }),
          ...(dto.area !== undefined && { area: dto.area.trim() }),
          ...(dto.city !== undefined && { city: dto.city.trim() }),
          ...(dto.district !== undefined && { district: dto.district.trim() }),
          ...(dto.lat !== undefined && { lat: dto.lat }),
          ...(dto.lng !== undefined && { lng: dto.lng }),
          ...(dto.availableFrom !== undefined && { availableFrom: dto.availableFrom }),
          ...(dto.status !== undefined && { status: dto.status }),
          // Landlord Preferences
          ...(dto.allowedOccupation !== undefined && { allowedOccupation: dto.allowedOccupation }),
          ...(dto.allowedMaritalStatus !== undefined && { allowedMaritalStatus: dto.allowedMaritalStatus }),
          ...(dto.allowedFamilyType !== undefined && { allowedFamilyType: dto.allowedFamilyType }),
          ...(dto.maxFamilySize !== undefined && { maxFamilySize: dto.maxFamilySize }),
          ...(dto.maxOccupancy !== undefined && { maxOccupancy: dto.maxOccupancy }),
          ...(dto.minChildrenAge !== undefined && { minChildrenAge: dto.minChildrenAge }),
          ...(dto.maxChildrenAge !== undefined && { maxChildrenAge: dto.maxChildrenAge }),
          ...(dto.allowInfants !== undefined && { allowInfants: dto.allowInfants }),
          ...(dto.allowToddlers !== undefined && { allowToddlers: dto.allowToddlers }),
          ...(dto.allowSchoolAge !== undefined && { allowSchoolAge: dto.allowSchoolAge }),
          ...(dto.allowTeens !== undefined && { allowTeens: dto.allowTeens }),
          ...(dto.allowPets !== undefined && { allowPets: dto.allowPets }),
          ...(dto.allowSmoking !== undefined && { allowSmoking: dto.allowSmoking }),
          ...(dto.strictReturnTime !== undefined && { strictReturnTime: dto.strictReturnTime }),
          ...(dto.minReturnTime !== undefined && { minReturnTime: dto.minReturnTime }),
          ...(dto.quietHoursStart !== undefined && { quietHoursStart: dto.quietHoursStart }),
          ...(dto.quietHoursEnd !== undefined && { quietHoursEnd: dto.quietHoursEnd }),
          ...(dto.preferredGender !== undefined && { preferredGender: dto.preferredGender }),
        },
        include: {
          photos: {
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
          },
          amenities: {
            include: { amenity: true },
          },
        },
      });

      return {
        ...updated,
        amenities: updated.amenities.map((pa) => pa.amenity),
      };
    });
  }

  async changeStatus(id: string, userId: string, roles: string[], newStatus: PropertyStatus) {
    const property = await this.prisma.property.findUnique({
      where: { id },
    });

    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }

    const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
    if (!isAdmin && property.landlordId !== userId) {
      throw new ForbiddenException('You do not have permission to change this property status');
    }

    return this.prisma.property.update({
      where: { id },
      data: { status: newStatus },
    });
  }

  async findLandlordProperties(landlordId: string, query?: PropertyStatus | LandlordPropertyQueryDto) {
    const normalizedQuery: LandlordPropertyQueryDto = typeof query === 'string'
      ? Object.assign(new LandlordPropertyQueryDto(), { status: query })
      : (query ?? new LandlordPropertyQueryDto());

    const { page, limit, skip } = resolvePagination(normalizedQuery, { defaultLimit: 12 });
    const where: Prisma.PropertyWhereInput = {
      landlordId,
      ...(normalizedQuery.status && { status: normalizedQuery.status }),
    };

    const search = normalizedQuery.search?.trim();
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { area: { contains: search, mode: 'insensitive' } },
        { addressLine: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [total, properties] = await Promise.all([
      this.prisma.property.count({ where }),
      this.prisma.property.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          photos: {
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
          },
          amenities: {
            include: { amenity: true },
          },
          _count: {
            select: {
              applications: true,
              visits: true,
              favourites: true,
            },
          },
        },
      }),
    ]);

    const formatted = properties.map((prop) => ({
      ...prop,
      amenities: prop.amenities.map((pa) => pa.amenity),
      applicationCount: prop._count.applications,
      visitCount: prop._count.visits,
      favouriteCount: prop._count.favourites,
    }));

    return buildPaginatedResult(formatted, total, page, limit);
  }

  async deleteProperty(id: string, userId: string, roles: string[]) {
    const property = await this.prisma.property.findUnique({
      where: { id },
    });

    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }

    const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
    if (!isAdmin && property.landlordId !== userId) {
      throw new ForbiddenException('You do not have permission to delete this property');
    }

    // If already in DRAFT and has no applications, hard delete; otherwise archive
    if (property.status === PropertyStatus.DRAFT) {
      return this.prisma.property.delete({
        where: { id },
      });
    }

    return this.prisma.property.update({
      where: { id },
      data: { status: PropertyStatus.ARCHIVED },
    });
  }

  async getAmenities() {
    return this.prisma.amenity.findMany({
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
  }

  async getQuickFilterFacets() {
    const [propertyTypes, areas] = await Promise.all([
      this.prisma.property.groupBy({
        by: ['propertyType'],
        where: { status: PropertyStatus.PUBLISHED },
        _count: { _all: true },
        orderBy: [{ _count: { id: 'desc' } }, { propertyType: 'asc' }],
        take: 5,
      }),
      this.prisma.property.groupBy({
        by: ['area'],
        where: {
          status: PropertyStatus.PUBLISHED,
          area: { not: '' },
        },
        _count: { _all: true },
        orderBy: [{ _count: { id: 'desc' } }, { area: 'asc' }],
        take: 8,
      }),
    ]);

    return {
      propertyTypes: propertyTypes.map((facet) => ({
        value: facet.propertyType.toLowerCase(),
        count: facet._count._all,
      })),
      areas: areas.map((facet) => ({
        value: facet.area,
        count: facet._count._all,
      })),
    };
  }

  async createCustomAmenity(userId: string, dto: CreateCustomAmenityDto) {
    const slug = dto.name
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^\w-]+/g, '');

    try {
      const amenity = await this.prisma.amenity.create({
        data: {
          name: dto.name.trim(),
          slug,
          category: dto.category,
          isCustom: true,
          createdBy: userId,
          usageCount: 0,
        },
      });

      return amenity;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new ConflictException('An amenity with this name already exists');
        }
      }
      throw error;
    }
  }
}
