import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class LandlordVisitQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, description: 'Alias for pageSize' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ['pending', 'accepted', 'declined', 'completed', 'cancelled', 'expired'] })
  @IsOptional()
  @IsIn(['pending', 'accepted', 'declined', 'completed', 'cancelled', 'expired'])
  status?: 'pending' | 'accepted' | 'declined' | 'completed' | 'cancelled' | 'expired';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  propertyId?: string;
}