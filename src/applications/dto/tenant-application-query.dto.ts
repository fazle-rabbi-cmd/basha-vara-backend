import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';

export class TenantApplicationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ['submitted', 'under_review', 'shortlisted', 'selected', 'rejected', 'withdrawn'] })
  @IsOptional()
  @IsIn(['submitted', 'under_review', 'shortlisted', 'selected', 'rejected', 'withdrawn'])
  status?: 'submitted' | 'under_review' | 'shortlisted' | 'selected' | 'rejected' | 'withdrawn';
}
