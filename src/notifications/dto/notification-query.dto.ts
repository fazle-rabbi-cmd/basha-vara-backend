import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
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
}
