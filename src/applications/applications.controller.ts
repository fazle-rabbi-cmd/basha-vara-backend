import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApplicationsService } from './applications.service.js';
import { CreateRentalApplicationDto } from './dto/create-application.dto.js';
import { UpdateRentalApplicationDto } from './dto/update-application.dto.js';
import { UpdateApplicationStatusDto } from './dto/update-application-status.dto.js';
import { LandlordApplicationQueryDto } from './dto/landlord-application-query.dto.js';
import { TenantApplicationQueryDto } from './dto/tenant-application-query.dto.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { OwnershipGuard } from '../common/guards/ownership.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { RequireOwnership } from '../common/decorators/ownership.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../common/decorators/current-user.decorator.js';
import { SystemPermission } from '@prisma/client';

@ApiTags('Applications')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, OwnershipGuard)
@Controller('applications')
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Patch(':id/status')
  @RequirePermissions(SystemPermission.APPLICATION_STATUS_UPDATE_OWN)
  @RequireOwnership('application', 'id')
  @ApiOperation({
    summary: 'Update rental application status (shortlist, reject, withdraw, or select final tenant)',
  })
  @ApiResponse({ status: 200, description: 'Application status updated successfully' })
  async updateStatus(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateApplicationStatusDto,
  ) {
    return this.applicationsService.updateStatus(id, user.id, user.roles, dto);
  }
}

@ApiTags('Applications')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('me/applications')
export class TenantApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Get()
  @Roles('TENANT', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Get paginated rental applications submitted by current tenant' })
  @ApiResponse({ status: 200, description: 'Paginated list of submitted tenant rental applications' })
  async getMyApplications(
    @CurrentUser('id') tenantId: string,
    @Query() query: TenantApplicationQueryDto,
  ) {
    return this.applicationsService.findTenantApplications(tenantId, query);
  }

  @Put(':id')
  @Roles('TENANT')
  @ApiOperation({ summary: 'Update a submitted application (tenant only)' })
  @ApiResponse({ status: 200, description: 'Application updated successfully' })
  @ApiResponse({ status: 400, description: 'Application is not submitted or invalid data' })
  @ApiResponse({ status: 403, description: 'Not the owner of this application' })
  async updateApplication(
    @Param('id') id: string,
    @CurrentUser('id') tenantId: string,
    @Body() dto: UpdateRentalApplicationDto,
  ) {
    return this.applicationsService.update(id, tenantId, dto);
  }
}

@ApiTags('Applications')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('landlord/applications')
export class LandlordApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Get()
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Get all rental applications submitted for landlord properties' })
  @ApiQuery({ name: 'propertyId', required: false, description: 'Filter by specific property ID' })
  @ApiResponse({ status: 200, description: 'List of applicants with tenant profile details' })
  async getLandlordApplications(
    @CurrentUser('id') landlordId: string,
    @Query() query: LandlordApplicationQueryDto,
  ) {
    return this.applicationsService.findLandlordApplications(landlordId, query);
  }
}

@ApiTags('Applications')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('properties/:propertyId/applications')
export class PropertyApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post()
  @Roles('TENANT', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.APPLICATION_CREATE)
  @ApiOperation({ summary: 'Submit a formal rental application for a property (Tenant)' })
  @ApiResponse({ status: 201, description: 'Application submitted successfully' })
  @ApiResponse({ status: 400, description: 'Duplicate active application or property not accepting applications' })
  async createApplication(
    @Param('propertyId') propertyId: string,
    @CurrentUser('id') tenantId: string,
    @Body() dto: CreateRentalApplicationDto,
  ) {
    return this.applicationsService.create(propertyId, tenantId, dto);
  }
}
