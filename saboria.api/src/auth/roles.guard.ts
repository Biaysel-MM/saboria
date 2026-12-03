import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import type { RequestUser } from './jwt.strategy';

/** Roles del personal del local. 'admin' siempre pasa. */
export const STAFF_ROLES = ['mesero', 'cocina', 'caja'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export const ALL_ROLES = ['cliente', 'admin', ...STAFF_ROLES] as const;

const ROLES_KEY = 'saboria_roles';

/** Restringe un endpoint (o controlador) a ciertos roles del personal. */
export const Roles = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);

/**
 * JWT válido + rol de personal. Sin @Roles() acepta cualquier rol del
 * personal; con @Roles('cocina') solo ese rol (y admin).
 */
@Injectable()
export class StaffGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const ok = (await super.canActivate(ctx)) as boolean;
    if (!ok) return false;
    const user = ctx.switchToHttp().getRequest().user as RequestUser;
    const allowed =
      this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
        ctx.getHandler(),
        ctx.getClass(),
      ]) ?? [...STAFF_ROLES];
    if (user.role === 'admin' || allowed.includes(user.role)) return true;
    throw new ForbiddenException('Tu rol no tiene acceso a esta sección');
  }
}
