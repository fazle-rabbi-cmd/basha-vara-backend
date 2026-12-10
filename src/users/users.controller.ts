import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { UsersService } from './users.service.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { ContactInfoGuard } from '../common/guards/contact-info.guard.js';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { CurrentUser, AuthenticatedUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UpdateTenantProfileDto } from './dto/update-tenant-profile.dto.js';
import { UpdateLandlordProfileDto } from './dto/update-landlord-profile.dto.js';
import { UpdateContactPrivacyDto } from './dto/update-contact-privacy.dto.js';
import { UpdateLocationPreferenceDto } from './dto/update-location-preference.dto.js';
import { ActiveRoleDto } from './dto/active-role.dto.js';
import { ProfileCompletionService } from './profile-completion.service.js';
import { SystemPermission } from '@prisma/client';

@ApiTags('Users')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly profileCompletionService: ProfileCompletionService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Get current user profile and role details' })
  @ApiResponse({ status: 200, description: 'User profile retrieved successfully' })
  async getMyProfile(@CurrentUser('id') userId: string) {
    return this.usersService.getUserById(userId, userId);
  }

  @Public()
  @Get('public/:id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Get public user profile (limited info for other users)' })
  @ApiResponse({ status: 200, description: 'Public profile retrieved successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async getPublicProfile(
    @Param('id') id: string,
    @CurrentUser() requestingUser?: AuthenticatedUser | null,
  ) {
    return this.usersService.getPublicProfile(id, requestingUser);
  }

  @Get(':id')
  @UseGuards(ContactInfoGuard)
  @RequirePermissions(SystemPermission.USER_READ_ANY)
  @ApiOperation({ summary: 'Get user by ID (for landlords to view tenant info)' })
  @ApiResponse({ status: 200, description: 'User retrieved successfully' })
  async getUserById(@Param('id') id: string, @CurrentUser('id') requestingUserId: string) {
    return this.usersService.getUserById(id, requestingUserId);
  }

  @Patch('me')
  @RequirePermissions(SystemPermission.USER_UPDATE_OWN)
  @ApiOperation({ summary: 'Update basic user account info (name, phone, avatar)' })
  @ApiResponse({ status: 200, description: 'User account updated successfully' })
  async updateMyProfile(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.updateUser(userId, dto);
  }

  @Patch('me/tenant-profile')
  @Roles('TENANT', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.USER_UPDATE_OWN)
  @ApiOperation({ summary: 'Update tenant preferences and search criteria' })
  @ApiResponse({ status: 200, description: 'Tenant profile updated successfully' })
  async updateTenantProfile(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateTenantProfileDto,
  ) {
    return this.usersService.updateTenantProfile(userId, dto);
  }

  @Patch('me/landlord-profile')
  @Roles('LANDLORD', 'ADMIN', 'SUPER_ADMIN')
  @RequirePermissions(SystemPermission.USER_UPDATE_OWN)
  @ApiOperation({ summary: 'Update landlord profile and contact details' })
  @ApiResponse({ status: 200, description: 'Landlord profile updated successfully' })
  async updateLandlordProfile(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateLandlordProfileDto,
  ) {
    return this.usersService.updateLandlordProfile(userId, dto);
  }

  @Patch('me/contact-privacy')
  @RequirePermissions(SystemPermission.USER_UPDATE_OWN)
  @ApiOperation({ summary: 'Update contact privacy settings' })
  @ApiResponse({ status: 200, description: 'Contact privacy settings updated successfully' })
  async updateContactPrivacy(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateContactPrivacyDto,
  ) {
    return this.usersService.updateContactPrivacy(userId, dto);
  }

  @Get('active-role')
  @ApiOperation({ summary: 'Get the active workspace role and effective permissions' })
  async getActiveRole(@CurrentUser('id') userId: string) {
    return this.usersService.getActiveRoleContext(userId);
  }

  @Patch('active-role')
  @ApiOperation({ summary: 'Switch to an assigned workspace role' })
  @ApiResponse({ status: 200, description: 'Active role updated successfully' })
  @ApiResponse({ status: 403, description: 'Requested role is not assigned to the user' })
  async switchActiveRole(
    @CurrentUser('id') userId: string,
    @Body() dto: ActiveRoleDto,
  ) {
    return this.usersService.switchActiveRole(userId, dto.activeRole);
  }

  @Get('me/profile-completion')
  @ApiOperation({ summary: 'Get profile completion percentage' })
  @ApiResponse({ status: 200, description: 'Profile completion percentage retrieved successfully' })
  async getProfileCompletion(@CurrentUser('id') userId: string) {
    return this.profileCompletionService.calculateProfileCompletion(userId);
  }

  @Get('me/location-preference')
  @ApiOperation({ summary: 'Get user location preferences' })
  @ApiResponse({ status: 200, description: 'Location preferences retrieved successfully' })
  async getLocationPreference(@CurrentUser('id') userId: string) {
    return this.usersService.getLocationPreference(userId);
  }

  @Patch('me/location-preference')
  @RequirePermissions(SystemPermission.USER_UPDATE_OWN)
  @ApiOperation({ summary: 'Update user location preferences' })
  @ApiResponse({ status: 200, description: 'Location preferences updated successfully' })
  async updateLocationPreference(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateLocationPreferenceDto,
  ) {
    return this.usersService.updateLocationPreference(userId, dto);
  }
}
