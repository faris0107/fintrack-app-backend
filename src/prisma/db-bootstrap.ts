import { Logger } from '@nestjs/common';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const logger = new Logger('DatabaseBootstrap');

function findBackendRoot(): string {
  const candidates = [
    process.cwd(),
    path.resolve(__dirname, '..', '..'),
    path.resolve(__dirname, '..', '..', '..'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'prisma', 'schema.prisma'))) {
      return dir;
    }
  }
  return process.cwd();
}

/**
 * Automatically applies any pending SQL migrations in prisma/migrations/
 * whenever the backend starts or restarts.
 * Already-applied migrations are tracked in `_prisma_migrations` and skipped.
 */
export function runPendingMigrations(): void {
  if (process.env.NODE_ENV === 'test' || process.env.AUTO_RUN_MIGRATIONS === 'false') {
    return;
  }

  const backendRoot = findBackendRoot();
  const schemaPath = path.join(backendRoot, 'prisma', 'schema.prisma');
  logger.log('Checking and applying pending MariaDB migrations...');
  execSync(`npx prisma migrate deploy --schema="${schemaPath}"`, {
    cwd: backendRoot,
    stdio: 'inherit',
  });
  logger.log('Database migrations are up to date.');
}
