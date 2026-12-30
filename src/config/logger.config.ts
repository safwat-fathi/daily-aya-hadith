import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { RequestMethod } from '@nestjs/common';
import type { Request } from 'express';
import type { Params } from 'nestjs-pino';
import type { LevelWithSilent, SerializedRequest, SerializedResponse } from 'pino';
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
 * Levels carry meaning because production may run at `LOG_LEVEL=warn`: anything worth noticing must
 * be `warn` or above. A 404 is not — nearly all of them are bots probing for other software.
 */
function requestLogLevel(
  request: IncomingMessage,
  response: ServerResponse,
  error?: Error,
): LevelWithSilent {
  if (error !== undefined || response.statusCode >= 500) {
    return 'error';
  }

  if (response.statusCode >= 400 && response.statusCode !== 404) {
    return 'warn';
  }

  return request.url?.startsWith('/health/') ? 'silent' : 'info';
}

/**
 * An allowlist, not the default dump of every header: cookies, admin keys and Slack's OAuth `code`
 * all travel in requests. The query string is dropped from `url` and logged as `query`, where
 * single parameters can be redacted by name.
 */
function serializeRequest(request: SerializedRequest): Record<string, unknown> {
  return {
    id: request.id,
    method: request.method,
    url: request.url.split('?')[0],
    query: request.query,
  };
}

function serializeResponse(response: SerializedResponse): Record<string, unknown> {
  return { statusCode: response.statusCode };
}

/** Client IPs are personal data, so they are logged only where they help identify abuse. */
function requestSummary(
  request: IncomingMessage,
  response: ServerResponse,
  summary: object,
): object {
  return response.statusCode === 401 || response.statusCode === 429
    ? { ...summary, ip: (request as Request).ip }
    : summary;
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
      customLogLevel: requestLogLevel,
      customSuccessObject: requestSummary,
      // pino-http invents an error for every 5xx, whose stack only points at itself. The real one is
      // logged by AllExceptionsFilter under the same request ID.
      customErrorObject: (
        _request,
        response,
        _error,
        { responseTime }: { responseTime: number },
      ) => ({
        res: response,
        responseTime,
      }),
      serializers: { req: serializeRequest, res: serializeResponse },
      redact: {
        paths: [
          // One-time credentials in the Slack OAuth callback URL.
          'req.query.code',
          'req.query.state',
          // The serializers above already leave headers and bodies out. The rest stays as a second
          // layer, in case one of them is ever logged on purpose.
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
