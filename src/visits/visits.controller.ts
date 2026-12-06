import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { VisitsService } from './visits.service.js';
import {
  CreateVisitRequestDto,
  UpdateVisitRequestDto,
  UpdateVisitStatusDto,
  AcceptSlotDto,
  DeclineVisitDto,
  ProposeRescheduleDto,
  RespondRescheduleDto,
  CancelVisitDto,
  SetPropertyAvailabilityDto,
  VerifyCheckInDto,
  ConfirmVideoCallDto,
  ReportLandlordNoShowDto,
} from './dto/index.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../common/decorators/current-user.decorator.js';
import { SystemPermission } from '@prisma/client';
import { LandlordVisitQueryDto } from './dto/landlord-visit-query.dto.js';
import { TenantVisitQueryDto } from './dto/tenant-visit-query.dto.js';

@ApiTags('Visits')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('visits')
export class VisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Patch(':id/accept-slot')
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Landlord accepts a candidate slot, confirming the visit' })
  @ApiResponse({ status: 200, description: 'Visit slot confirmed successfully' })
  @ApiResponse({ status: 400, description: 'Double-booking or invalid slot' })
  async acceptSlot(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AcceptSlotDto,
  ) {
    return this.visitsService.acceptSlot(id, user.id, user.roles, dto);
  }

  @Patch(':id/decline')
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Landlord declines visit request with structured reason code' })
  @ApiResponse({ status: 200, description: 'Visit request declined successfully' })
  async declineVisit(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DeclineVisitDto,
  ) {
    return this.visitsService.declineVisit(id, user.id, user.roles, dto);
  }

  @Patch(':id/propose-reschedule')
  @ApiOperation({ summary: 'Propose a new visit date/time slot (Landlord or Tenant)' })
  @ApiResponse({ status: 200, description: 'Reschedule proposed successfully' })
  async proposeReschedule(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ProposeRescheduleDto,
  ) {
    return this.visitsService.proposeReschedule(id, user.id, user.roles, dto);
  }

  @Patch(':id/respond-reschedule')
  @ApiOperation({ summary: 'Accept or decline counterpart reschedule proposal' })
  @ApiResponse({ status: 200, description: 'Reschedule proposal responded to' })
  async respondReschedule(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RespondRescheduleDto,
  ) {
    return this.visitsService.respondReschedule(id, user.id, user.roles, dto);
  }

  @Patch(':id/cancel')
  @ApiOperation({ summary: 'Cancel a requested or confirmed visit (subject to 2h cutoff)' })
  @ApiResponse({ status: 200, description: 'Visit cancelled successfully' })
  @ApiResponse({ status: 400, description: 'Cannot cancel within cutoff window' })
  async cancelVisit(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CancelVisitDto,
  ) {
    return this.visitsService.cancelVisit(id, user.id, user.roles, dto);
  }

  @Get(':id/check-in-code')
  @Roles('TENANT', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Tenant retrieves their 6-digit verification code to display during visit' })
  @ApiResponse({ status: 200, description: 'Check-in code and window status returned' })
  @ApiResponse({ status: 403, description: 'Only scheduled tenant or admin can access check-in code' })
  async getTenantCheckInCode(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.visitsService.getTenantCheckInCode(id, user.id, user.roles);
  }

  @Post(':id/verify-check-in')
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Landlord verifies the tenant check-in code with optional GPS soft signal' })
  @ApiResponse({ status: 200, description: 'Visit verified and marked completed' })
  @ApiResponse({ status: 400, description: 'Invalid code or check-in window closed' })
  @ApiResponse({ status: 403, description: 'Verification locked after 5 failed attempts' })
  async verifyCheckIn(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: VerifyCheckInDto,
  ) {
    return this.visitsService.verifyCheckIn(id, user.id, user.roles, dto);
  }

  @Post(':id/confirm-video-call')
  @Roles('TENANT', 'LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Tenant or Landlord confirms completion of a scheduled video visit call' })
  @ApiResponse({ status: 200, description: 'Video call confirmed (marked COMPLETED when both confirm)' })
  async confirmVideoCall(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmVideoCallDto,
  ) {
    return this.visitsService.confirmVideoCall(id, user.id, user.roles, dto);
  }

  @Post(':id/report-landlord-no-show')
  @Roles('TENANT', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Tenant reports landlord no-show after scheduled visit window has concluded' })
  @ApiResponse({ status: 200, description: 'Landlord no-show recorded and trust score penalized' })
  @ApiResponse({ status: 400, description: 'Cannot report no-show before window ends' })
  async reportLandlordNoShow(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReportLandlordNoShowDto,
  ) {
    return this.visitsService.reportLandlordNoShow(id, user.id, user.roles, dto);
  }

  @Post(':id/report-no-show')
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Report tenant no-show after scheduled visit window has concluded' })
  @ApiResponse({ status: 200, description: 'No-show recorded successfully' })
  @ApiResponse({ status: 400, description: 'Cannot report no-show before window ends' })
  async reportNoShow(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.visitsService.reportNoShow(id, user.id, user.roles);
  }

  @Get(':id/ics')
  @ApiOperation({ summary: 'Export RFC 5545 .ics calendar invitation for confirmed visit' })
  @ApiResponse({ status: 200, description: 'iCalendar file' })
  async getIcs(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.visitsService.getVisitIcs(id, user.id, user.roles);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    return result.content;
  }

  @Post('system/auto-expire')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'System job: auto-expire visit requests older than 48 hours' })
  @ApiResponse({ status: 200, description: 'Expired requests processed' })
  async autoExpireRequests() {
    return this.visitsService.autoExpireRequests();
  }

  // Legacy status endpoint maintained for backward compatibility
  @Patch(':id/status')
  @ApiOperation({ summary: 'Update visit request status (accept, decline, cancel, or complete)' })
  @ApiResponse({ status: 200, description: 'Visit status updated successfully' })
  async updateStatus(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateVisitStatusDto,
  ) {
    return this.visitsService.updateStatus(id, user.id, user.roles, dto);
  }

  @Post(':id/generate-otp')
  @ApiOperation({ summary: 'Generate OTP for visit verification' })
  @ApiResponse({ status: 200, description: 'OTP generated successfully' })
  async generateOtp(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: { role: 'landlord' | 'tenant' },
  ) {
    return this.visitsService.generateOtp(id, user.id, dto.role);
  }

  @Post(':id/verify-otp')
  @ApiOperation({ summary: 'Verify OTP for visit' })
  @ApiResponse({ status: 200, description: 'OTP verified successfully' })
  async verifyOtp(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: { role: 'landlord' | 'tenant'; otp: string },
  ) {
    return this.visitsService.verifyOtp(id, user.id, dto.role, dto.otp);
  }

  @Post(':id/complete')
  @ApiOperation({ summary: 'Complete visit after OTP verification' })
  @ApiResponse({ status: 200, description: 'Visit completed successfully' })
  async completeVisit(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.visitsService.completeVisit(id, user.id);
  }

  @Post(':id/token-hold')
  @ApiOperation({ summary: 'Initiate token hold payment to lock property' })
  @ApiResponse({ status: 200, description: 'Token hold initiated successfully' })
  async initiateTokenHold(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: { amount: number },
  ) {
    return this.visitsService.initiateTokenHold(id, user.id, dto.amount);
  }

  @Post(':id/lock-property')
  @ApiOperation({ summary: 'Lock property for token hold period' })
  @ApiResponse({ status: 200, description: 'Property locked successfully' })
  async lockProperty(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.visitsService.lockProperty(id, user.id);
  }
}

@ApiTags('Visits')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('me/visits')
export class TenantVisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Get()
  @Roles('TENANT', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Get paginated visit requests submitted by current tenant' })
  @ApiResponse({ status: 200, description: 'Paginated list of tenant visit requests' })
  async getMyVisits(
    @CurrentUser('id') tenantId: string,
    @Query() query: TenantVisitQueryDto,
  ) {
    return this.visitsService.findTenantVisits(tenantId, query);
  }

  @Put(':id')
  @Roles('TENANT')
  @ApiOperation({ summary: 'Update a pending visit request (tenant only)' })
  @ApiResponse({ status: 200, description: 'Visit request updated successfully' })
  @ApiResponse({ status: 400, description: 'Visit request is not pending or invalid data' })
  @ApiResponse({ status: 403, description: 'Not the owner of this visit request' })
  async updateVisit(
    @Param('id') id: string,
    @CurrentUser('id') tenantId: string,
    @Body() dto: UpdateVisitRequestDto,
  ) {
    return this.visitsService.update(id, tenantId, dto);
  }
}

@ApiTags('Visits')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('landlord/visits')
export class LandlordVisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Get()
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Get a paginated, searchable list of visit requests for landlord properties' })
  @ApiResponse({ status: 200, description: 'Paginated landlord property visit requests' })
  async getLandlordVisits(
    @CurrentUser('id') landlordId: string,
    @Query() query: LandlordVisitQueryDto,
  ) {
    return this.visitsService.findLandlordVisits(landlordId, query);
  }
}

@ApiTags('Visits')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('properties/:propertyId')
export class PropertyVisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Post('visits')
  @Roles('TENANT', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.VISIT_CREATE)
  @ApiOperation({ summary: 'Submit a physical property visit request (Tenant)' })
  @ApiResponse({ status: 201, description: 'Visit request submitted successfully' })
  @ApiResponse({ status: 400, description: 'Duplicate pending visit or self-booking attempt' })
  async createVisit(
    @Param('propertyId') propertyId: string,
    @CurrentUser('id') tenantId: string,
    @Body() dto: CreateVisitRequestDto,
  ) {
    return this.visitsService.create(propertyId, tenantId, dto);
  }

  @Get('availability')
  @ApiOperation({ summary: 'Get active availability windows for a property listing' })
  @ApiResponse({ status: 200, description: 'List of weekly availability windows' })
  async getAvailability(@Param('propertyId') propertyId: string) {
    return this.visitsService.getPropertyAvailability(propertyId);
  }

  @Post('availability')
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Configure weekly availability windows for a property listing' })
  @ApiResponse({ status: 200, description: 'Updated availability windows' })
  async setAvailability(
    @Param('propertyId') propertyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SetPropertyAvailabilityDto,
  ) {
    return this.visitsService.setPropertyAvailability(propertyId, user.id, user.roles, dto);
  }
}
