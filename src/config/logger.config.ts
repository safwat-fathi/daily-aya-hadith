import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { RequestMethod } from '@nestjs/common';
import type { Params } from 'nestjs-pino';
import type { AppEnvironment } from './env.validation';

const MAX_REQUEST_ID_LENGTH = 128;

function resolveRequestId(
  request: IncomingMessage,
  response: ServerResponse<IncomingMessage>,
): string {
  const header = request.headers['x-request-id'];
  const incoming = Array.isArray(header) ? undefined : header?.trim();
  const requestId = incoming && incoming.length <= MAX_REQUEST_ID_LENGTH ? incoming : randomUUID();

  response.setHeader('x-request-id', requestId);
  return requestId;
}

/**
 * Takes only the two fields it reads. Declaring the whole `AppEnvironment` forced the caller to
 * hand-copy every variable into a throwaway object, which meant each new variable had to be
 * added in a place that never used it — and one was already being silently omitted.
 */
export function createLoggerConfig(
  environment: Pick<AppEnvironment, 'NODE_ENV' | 'LOG_LEVEL'>,
): Params {
  return {
    forRoutes: [{ path: '{*path}', method: RequestMethod.ALL }],
    pinoHttp: {
      level: environment.LOG_LEVEL,
      genReqId: resolveRequestId,
      redact: {
        paths: [
          'req.headers.x-admin-key',
          'req.headers.authorization',
          // Either one is enough to take over an admin session.
          'req.headers.cookie',
          'res.headers["set-cookie"]',
          'req.body.adminApiKey',
          'req.body.botToken',
          'req.body.databaseUrl',
          'req.body.token',
          'req.body.tokenSecretKey',
          'req.body.slackBotToken',
          // A Slack SDK HTTP error carries the request configuration, which includes the
          // `Bearer xoxb-…` header. Redact it in case such an error ever reaches the serializer.
          'err.config.headers.authorization',
          'err.request.headers.authorization',
        ],
        censor: '[REDACTED]',
      },
      transport:
        environment.NODE_ENV === 'development'
          ? {
              target: 'pino-pretty',
              options: {
                colorize: true,
                ignore: 'pid,hostname',
                singleLine: true,
                translateTime: 'SYS:standard',
              },
            }
          : undefined,
    },
  };
}
