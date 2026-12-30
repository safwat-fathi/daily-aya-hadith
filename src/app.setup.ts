import { BadRequestException, RequestMethod, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { flattenValidationErrors } from './common/utils/validation-errors';

export function configureApplication(app: NestExpressApplication): void {
  app.useLogger(app.get(Logger));
  // Required for express-session's cookie.secure (admin-ui.setup.ts) to work behind a reverse
  // proxy — without any trust proxy setting, Express ignores X-Forwarded-Proto and treats every
  // request as insecure, so the Set-Cookie header is silently dropped. Any value >= 1 fixes that;
  // 2 (Cloudflare -> Nginx -> Node) is chosen for accurate req.ip resolution too, which rate
  // limiting depends on. It is only trustworthy if the origin accepts traffic from Cloudflare alone:
  // anyone reaching Nginx directly can put any address in X-Forwarded-For.
  app.set('trust proxy', 2);
  // Registered before static assets and routes so every response carries these. No site-wide CSP:
  // the public pages load the Tailwind CDN and use inline scripts. HSTS stops at this host because
  // other subdomains are not this app's to force onto HTTPS.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      strictTransportSecurity: { includeSubDomains: false },
    }),
  );
  // Admin pages load only /admin.js and /admin.css, so Helmet's default policy fits them. Upgrading
  // insecure requests is off because it breaks plain-HTTP local development in some browsers.
  app.use(
    '/api/v1/admin',
    helmet.contentSecurityPolicy({ directives: { upgradeInsecureRequests: null } }),
  );
  // The admin dashboard's HTML forms post `application/x-www-form-urlencoded` bodies using
  // bracket notation (`payload[arabicText]`, `sources[0][title]`) to build nested objects/arrays
  // that match the existing DTOs. This depends on `qs`'s `extended: true` parsing, which is
  // Nest's own default for the urlencoded body parser it registers automatically
  // (`ExpressAdapter.registerParserMiddleware` passes `{ extended: true }`) — verified against
  // the installed `@nestjs/platform-express` rather than assumed, so no override is added here.
  app.setGlobalPrefix('api/v1', {
    exclude: [
      // The landing page. Written `{/}` rather than '' or '/' because Nest before 11.2.8, on seeing
      // a bare root path here, registers global middleware for `/` alone — which silently turned
      // off request logging and request IDs everywhere else. Use '' again after upgrading.
      { path: '{/}', method: RequestMethod.GET },
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
      // Public legal/support pages must live at the root: the footer, sitemap and Google index
      // them as /privacy, /tos, /support (not /api/v1/...).
      { path: 'privacy', method: RequestMethod.GET },
      { path: 'tos', method: RequestMethod.GET },
      { path: 'support', method: RequestMethod.GET },
    ],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
      exceptionFactory: (errors) =>
        new BadRequestException({
          statusCode: 400,
          code: 'REQUEST_VALIDATION_FAILED',
          message: 'Request validation failed.',
          details: flattenValidationErrors(errors),
        }),
    }),
  );
  app.enableShutdownHooks();
}
