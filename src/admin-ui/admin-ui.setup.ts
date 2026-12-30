import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import connectPgSimple from 'connect-pg-simple';
import session from 'express-session';
import { Pool } from 'pg';
import type { AppEnvironment } from '../config/env.validation';
import { ADMIN_SESSION_IDLE_MS, SESSION_COOKIE_NAME } from './constants';

const PgSession = connectPgSimple(session);

/**
 * View engine, static assets, and session middleware for the admin dashboard. Paths are resolved
 * from `process.cwd()` rather than `__dirname` — `views/` and `public/` are project-root
 * directories, not compiled by `tsc`, so their location relative to the compiled `dist/` output
 * depends on how deeply this file is nested; `process.cwd()` sidesteps that arithmetic entirely
 * and matches how this app is always started (`pnpm start`/`start:dev` from the project root).
 */
export function configureAdminUiViews(app: NestExpressApplication): void {
  const config = app.get(ConfigService<AppEnvironment, true>);

  app.setBaseViewsDir(join(process.cwd(), 'views'));
  app.setViewEngine('ejs');
  app.useStaticAssets(join(process.cwd(), 'public'));

  // Dedicated pool, separate from Prisma's own connection to the same database (prisma.service.ts)
  // — connect-pg-simple manages its own lifecycle and issues raw SQL against the `session` table
  // (prisma/schema.prisma's `Session` model, migrated like any other table) rather than going
  // through Prisma.
  const pool = new Pool({ connectionString: config.get('DATABASE_URL', { infer: true }) });

  // An idle-client error with no listener is an unhandled 'error' event and crashes the process.
  pool.on('error', (error: Error) => Logger.error(`Session pool error: ${error.message}`));

  // Signed with both secrets, so rotating either one logs everyone out. With SESSION_SECRET alone,
  // sessions opened with a leaked ADMIN_API_KEY would survive replacing that key.
  const cookieSecret = createHmac('sha256', config.get('SESSION_SECRET', { infer: true }))
    .update(config.get('ADMIN_API_KEY', { infer: true }))
    .digest('hex');

  app.use(
    session({
      store: new PgSession({ pool, tableName: 'session', createTableIfMissing: false }),
      secret: cookieSecret,
      resave: false,
      saveUninitialized: false,
      // Re-sends the cookie on every response, making `maxAge` an idle timeout. The hard limit is
      // `adminUntil`, checked in admin-ui-session.guard.ts.
      rolling: true,
      name: SESSION_COOKIE_NAME,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: ADMIN_SESSION_IDLE_MS,
        secure: config.get('NODE_ENV', { infer: true }) === 'production',
      },
    }),
  );
}
