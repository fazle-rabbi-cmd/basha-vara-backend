import { IsIn } from 'class-validator';

export class ActiveRoleDto {
  @IsIn(['TENANT', 'LANDLORD', 'MODERATOR', 'ADMIN', 'SUPER_ADMIN'])
  activeRole: 'TENANT' | 'LANDLORD' | 'MODERATOR' | 'ADMIN' | 'SUPER_ADMIN';
}
