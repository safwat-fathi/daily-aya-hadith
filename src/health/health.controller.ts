import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { HealthCheck } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import { DatabaseHealthIndicator } from './database-health.indicator';

interface LivenessResponse {
  status: 'ok';
  timestamp: string;
}

interface ReadinessResponse extends LivenessResponse {
  checks: {
    database: 'up';
  };
}

@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseHealthIndicator) {}

  // Unlimited so a rate limit can never look like an outage. `ready` queries the database, so it
  // keeps the default limit.
  @SkipThrottle()
  @Get('live')
  @HealthCheck()
  liveness(): LivenessResponse {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @HealthCheck()
  async readiness(): Promise<ReadinessResponse> {
    try {
      await this.database.ping();
    } catch (error) {
      throw new ServiceUnavailableException(
        {
          statusCode: 503,
          code: 'DATABASE_NOT_READY',
          message: 'Database readiness check failed.',
        },
        // Logged by AllExceptionsFilter, never sent to the caller.
        { cause: error },
      );
    }

    return {
      status: 'ok',
      checks: {
        database: 'up',
      },
      timestamp: new Date().toISOString(),
    };
  }
}
