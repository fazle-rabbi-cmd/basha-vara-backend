import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';

export class TenantVisitQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ['pending', 'accepted', 'declined', 'completed', 'cancelled', 'expired'] })
  @IsOptional()
  @IsIn(['pending', 'accepted', 'declined', 'completed', 'cancelled', 'expired'])
  status?: 'pending' | 'accepted' | 'declined' | 'completed' | 'cancelled' | 'expired';
}
