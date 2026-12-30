import { timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Body, Controller, Get, Inject, Logger, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { minutes, Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CLOCK, type Clock } from '../common/clock/clock';
import { Public } from '../common/decorators/public.decorator';
import { digest } from '../common/guards/admin-key.guard';
import type { AppEnvironment } from '../config/env.validation';
import { ADMIN_LOGIN_PATH, isAdminSession } from './admin-ui-session.guard';
import { ADMIN_SESSION_MAX_MS, SESSION_COOKIE_NAME } from './constants';

type SessionCallback = (error?: Error | null) => void;

/**
 * Deliberately outside `AdminUiSessionGuard`'s protection — everything else in `admin-ui/` needs
 * that guard, but applying it here would redirect an unauthenticated visitor to `/login` from
 * `/login` itself. `@Public()` alone is enough: it only bypasses the header-based `AdminKeyGuard`,
 * which browser navigation can't satisfy anyway.
 */
@Public()
@Controller('admin')
export class LoginController {
  private readonly logger = new Logger(LoginController.name);

  constructor(
    private readonly config: ConfigService<AppEnvironment, true>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Get('login')
  showLogin(@Req() request: Request, @Res() response: Response): void {
    if (isAdminSession(request, this.clock)) {
      response.redirect('/api/v1/admin/content');
      return;
    }

    response.render('login', { title: 'Log in', error: null });
  }

  @Throttle({ default: { limit: 10, ttl: minutes(15) } })
  @Post('login')
  async login(
    // `unknown`: the urlencoded parser builds an object from `adminKey[x]=1`.
    @Body('adminKey') adminKey: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const expected = digest(this.config.get('ADMIN_API_KEY', { infer: true }));

    if (typeof adminKey !== 'string' || !timingSafeEqual(expected, digest(adminKey))) {
      this.logger.warn({ event: 'admin_login_failed', ip: request.ip });
      response.status(401).render('login', { title: 'Log in', error: 'Invalid admin key.' });
      return;
    }

    // A new session ID on login, so one known from before it is never the authenticated one.
    await promisify((done: SessionCallback) => request.session.regenerate(done))();
    request.session.adminUntil = this.clock.now().getTime() + ADMIN_SESSION_MAX_MS;
    // express-session sends a redirect's headers before its own save finishes, so without this the
    // browser can reach the next page before the session exists.
    const { session } = request;
    await promisify((done: SessionCallback) => session.save(done))();
    // express-session doesn't notice that save, because regenerate() replaced the session it was
    // tracking, and would write the row again after the headers are out. A logout arriving in
    // between would be undone: the deleted session would come back. So its own save does nothing.
    session.save = (done): typeof session => {
      setImmediate(() => done?.(null));
      return session;
    };
    response.redirect('/api/v1/admin/content');
  }

  @Post('logout')
  async logout(@Req() request: Request, @Res() response: Response): Promise<void> {
    // A failure here must surface: the session would still be valid on the server.
    await promisify((done: SessionCallback) => request.session.destroy(done))();
    response.clearCookie(SESSION_COOKIE_NAME);
    response.redirect(ADMIN_LOGIN_PATH);
  }
}
