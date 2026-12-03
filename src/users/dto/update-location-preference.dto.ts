import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class UpdateLocationPreferenceDto {
  @ApiPropertyOptional({ example: 'Dhaka', description: 'Preferred city' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ example: 'Dhaka District', description: 'Preferred district' })
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional({ example: 'Dhanmondi, Gulshan, Banani', description: 'Comma-separated preferred areas' })
  @IsOptional()
  @IsString()
  preferredAreas?: string;

  @ApiPropertyOptional({ example: true, description: 'Enable location services' })
  @IsOptional()
  @IsBoolean()
  locationEnabled?: boolean;
}
