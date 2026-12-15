import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';

export type NotificationCategory = 'all' | 'unread' | 'visits' | 'applications' | 'properties';

export class NotificationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ type: Boolean, description: 'Return only unread notifications' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  unreadOnly?: boolean;

  @ApiPropertyOptional({ enum: ['all', 'unread', 'visits', 'applications', 'properties'] })
  @IsOptional()
  @IsIn(['all', 'unread', 'visits', 'applications', 'properties'])
  category?: NotificationCategory;

  @ApiPropertyOptional({ description: 'Filter by target role (TENANT, LANDLORD, ADMIN, BOTH)' })
  @IsOptional()
  @IsString()
  @IsIn(['TENANT', 'LANDLORD', 'ADMIN', 'BOTH'])
  role?: string;
}
