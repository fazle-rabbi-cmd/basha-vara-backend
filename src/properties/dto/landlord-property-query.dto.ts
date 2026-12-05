import { ApiPropertyOptional } from '@nestjs/swagger';
import { PropertyStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';

export class LandlordPropertyQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PropertyStatus, description: 'Filter by property status' })
  @IsOptional()
  @IsEnum(PropertyStatus)
  status?: PropertyStatus;

  @ApiPropertyOptional({ maxLength: 100, description: 'Search by title, area, or address' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
