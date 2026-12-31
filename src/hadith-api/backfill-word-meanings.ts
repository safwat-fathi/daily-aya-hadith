import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ClockModule } from '../common/clock/clock.module';
import { AppConfigModule } from '../config/app-config.module';
import { PrismaModule } from '../prisma/prisma.module';
import { HadithApiModule } from './hadith-api.module';
import { HadithImportService } from './hadith-import.service';

/**
 * `pnpm hadith:backfill-word-meanings [--apply]` — see `HadithImportService.backfillWordMeanings()`.
 * Without `--apply` it only reports what would change.
 *
 * Deliberately not `AppModule`: that would also start the delivery scheduler, the workspace purge
 * and a second Slack Socket Mode connection next to the running app.
 */
@Module({ imports: [AppConfigModule, ClockModule, PrismaModule, HadithApiModule] })
class BackfillModule {}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const logger = new Logger('WordMeaningsBackfill');
  const app = await NestFactory.createApplicationContext(BackfillModule, {
    logger: ['error', 'warn', 'log'],
  });

  try {
    const result = await app.get(HadithImportService).backfillWordMeanings(apply);

    for (const { hadithId, contentId, message } of result.errors) {
      logger.error(`Hadith ${hadithId} (content ${contentId}): ${message}`);
    }
    logger.log(
      `${result.checked} without word meanings: ${result.updated} ${apply ? 'updated' : 'would be updated'}, ` +
        `${result.withoutMeanings} have none on HadeethEnc, ${result.errors.length} failed.`,
    );
    if (!apply) {
      logger.log('Dry run, nothing was changed. Run again with --apply to save.');
    }
    if (result.errors.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  Logger.error(
    `Backfill stopped. Finished hadiths are saved; run it again to continue. Reason: ${error instanceof Error ? error.message : String(error)}`,
    'WordMeaningsBackfill',
  );
  process.exitCode = 1;
});
