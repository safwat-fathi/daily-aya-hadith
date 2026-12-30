import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CLOCK, type Clock } from '../common/clock/clock';

export const ADMIN_LOGIN_PATH = '/api/v1/admin/login';

/**
 * Shared with `LoginController`: if the login page judged a session differently from this guard, an
 * expired one would redirect between the two forever.
 */
export function isAdminSession(request: Request, clock: Clock): boolean {
  return (request.session.adminUntil ?? 0) > clock.now().getTime();
}

/**
 * Browser-facing counterpart to `AdminKeyGuard`: checks the login session instead of the
 * `X-Admin-Key` header, since HTML navigation and form posts can't carry a custom header. Every
 * admin-ui controller is marked `@Public()` (bypassing the global header-based guard) and
 * protected by this one instead — the JSON API's guard and security model are untouched.
 */
@Injectable()
export class AdminUiSessionGuard implements CanActivate {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    if (isAdminSession(request, this.clock)) {
      // Keeps admin pages out of the browser's history cache, so Back after logout shows nothing.
      response.setHeader('Cache-Control', 'no-store');
      return true;
    }

    response.redirect(ADMIN_LOGIN_PATH);
    return false;
  }
}
