import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();
    if (!user || !user.roles) {
      throw new ForbiddenException('Access denied: User does not have the required permissions');
    }

    const activeRole = user.activeRole;

    // Administrative route decorators remain guarded by the active context.
    if (activeRole === 'ADMIN' || activeRole === 'SUPER_ADMIN') {
      if (requiredRoles.some((role) => ['ADMIN', 'SUPER_ADMIN', 'MODERATOR'].includes(role))) {
        return true;
      }
    }

    const hasRole = requiredRoles.some((role) => role === activeRole);
    if (!hasRole) {
      throw new ForbiddenException(
        `Access denied: Required role(s): ${requiredRoles.join(', ')}`,
      );
    }

    return true;
  }
}
