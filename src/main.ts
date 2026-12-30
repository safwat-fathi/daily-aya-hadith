import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureAdminUiViews } from './admin-ui/admin-ui.setup';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { errorFields } from './common/utils/error-fields';
import type { AppEnvironment } from './config/env.validation';
import { configureSwagger } from './swagger/setup-swagger';

// Records why the process is about to die, unhandled rejections included. Only a monitor: Node still
// exits and PM2 still restarts it, since carrying on in an unknown state would be worse.
process.on('uncaughtExceptionMonitor', (error, origin) => {
  Logger.fatal({ event: 'process_crashed', origin, ...errorFields(error) }, 'Bootstrap');
  // Until startup finishes, `bufferLogs` holds every line in memory, where this one would be lost.
  Logger.flush();
});

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });

  configureApplication(app);
  configureSwagger(app);
  configureAdminUiViews(app);

  const config = app.get(ConfigService<AppEnvironment, true>);
  await app.listen(config.get('PORT', { infer: true }));
}

void bootstrap();
