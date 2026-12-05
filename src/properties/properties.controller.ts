import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { PropertiesService } from './properties.service.js';
import { PropertyQueryDto } from './dto/property-query.dto.js';
import { LandlordPropertyQueryDto } from './dto/landlord-property-query.dto.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import { CreateCustomAmenityDto } from './dto/create-custom-amenity.dto.js';
import { LocationSuggestionQueryDto } from './dto/location-suggestion-query.dto.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { OwnershipGuard } from '../common/guards/ownership.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { RequireOwnership } from '../common/decorators/ownership.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../common/decorators/current-user.decorator.js';
import { PropertyStatus, SystemPermission } from '@prisma/client';

@ApiTags('Properties')
@Controller('properties')
export class PropertiesController {
  constructor(private readonly propertiesService: PropertiesService) {}

  @Get()
  @ApiOperation({ summary: 'Search and filter public rental properties' })
  @ApiResponse({ status: 200, description: 'Paginated list of properties matching filter criteria' })
  async getProperties(@Query() query: PropertyQueryDto) {
    return this.propertiesService.findAll(query);
  }

  @Get('compatible')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('TENANT')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get properties compatible with tenant profile' })
  @ApiResponse({ status: 200, description: 'Paginated list of compatible properties' })
  async getCompatibleProperties(
    @CurrentUser('id') tenantId: string,
    @Query() query: PropertyQueryDto,
  ) {
    return this.propertiesService.findCompatibleProperties(tenantId, query);
  }

  @Get('amenities/list')
  @ApiOperation({ summary: 'Get all available amenities' })
  @ApiResponse({ status: 200, description: 'List of all amenities' })
  async getAmenities() {
    return this.propertiesService.getAmenities();
  }

  @Get('location-suggestions')
  @ApiOperation({ summary: 'Suggest locations found in published property listings' })
  @ApiResponse({ status: 200, description: 'Matching district, city, or area suggestions' })
  async getLocationSuggestions(@Query() query: LocationSuggestionQueryDto) {
    return this.propertiesService.getLocationSuggestions(query);
  }

  @Get('quick-filter-facets')
  @ApiOperation({ summary: 'Get popular filters from published property listings' })
  @ApiResponse({ status: 200, description: 'Available published property types and popular areas with counts' })
  async getQuickFilterFacets() {
    return this.propertiesService.getQuickFilterFacets();
  }

  @Post('amenities/custom')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Create a custom amenity' })
  @ApiResponse({ status: 201, description: 'Custom amenity created successfully' })
  @ApiResponse({ status: 409, description: 'Amenity with this name already exists' })
  async createCustomAmenity(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateCustomAmenityDto,
  ) {
    return this.propertiesService.createCustomAmenity(userId, dto);
  }

  @Get('landlord/mine')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List paginated properties managed by authenticated landlord' })
  @ApiResponse({ status: 200, description: 'Paginated landlord property portfolio with engagement stats' })
  async getMyProperties(
    @CurrentUser('id') landlordId: string,
    @Query() query: LandlordPropertyQueryDto,
  ) {
    return this.propertiesService.findLandlordProperties(landlordId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get detailed property listing by ID' })
  @ApiResponse({ status: 200, description: 'Property details with amenities, photos, and landlord info' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async getPropertyById(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    // Check if optional user token is present to calculate isFavourited
    const user = (req as any).user as AuthenticatedUser | undefined;
    return this.propertiesService.findById(id, user?.id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.PROPERTY_CREATE)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Create a new property listing (Landlords and Admins)' })
  @ApiResponse({ status: 201, description: 'Property successfully created' })
  async createProperty(
    @CurrentUser('id') landlordId: string,
    @Body() dto: CreatePropertyDto,
  ) {
    return this.propertiesService.create(landlordId, dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OwnershipGuard)
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.PROPERTY_UPDATE_OWN)
  @RequireOwnership('property', 'id')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Update an existing property listing' })
  @ApiResponse({ status: 200, description: 'Property updated successfully' })
  @ApiResponse({ status: 403, description: 'Forbidden if not the property landlord owner' })
  async updateProperty(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePropertyDto,
  ) {
    return this.propertiesService.update(id, user.id, user.roles, dto);
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OwnershipGuard)
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.PROPERTY_CHANGE_STATUS_OWN)
  @RequireOwnership('property', 'id')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Publish a draft or paused property listing' })
  @ApiResponse({ status: 200, description: 'Property status changed to PUBLISHED' })
  async publishProperty(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.propertiesService.changeStatus(id, user.id, user.roles, PropertyStatus.PUBLISHED);
  }

  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OwnershipGuard)
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.PROPERTY_CHANGE_STATUS_OWN)
  @RequireOwnership('property', 'id')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Pause a published property listing' })
  @ApiResponse({ status: 200, description: 'Property status changed to PAUSED' })
  async pauseProperty(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.propertiesService.changeStatus(id, user.id, user.roles, PropertyStatus.PAUSED);
  }

  @Post(':id/mark-rented')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OwnershipGuard)
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.PROPERTY_CHANGE_STATUS_OWN)
  @RequireOwnership('property', 'id')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Mark property listing as rented out' })
  @ApiResponse({ status: 200, description: 'Property status changed to RENTED' })
  async markRented(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.propertiesService.changeStatus(id, user.id, user.roles, PropertyStatus.RENTED);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OwnershipGuard)
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.PROPERTY_DELETE_OWN)
  @RequireOwnership('property', 'id')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Archive or remove a property listing' })
  @ApiResponse({ status: 200, description: 'Property archived or deleted successfully' })
  async deleteProperty(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.propertiesService.deleteProperty(id, user.id, user.roles);
  }
}
