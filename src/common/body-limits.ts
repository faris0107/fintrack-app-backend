import type { INestApplication } from '@nestjs/common';
import { json, type NextFunction, type Request, type Response } from 'express';

/** Backup files are larger than other requests. Call before the app starts listening. */
export function allowLargeBackupUploads(app: INestApplication, apiPrefix: string): void {
  const parse = json({ limit: '20mb' });
  // Wrapped because Nest skips its own JSON parser, for all routes, when it finds one already added
  app.use(`/${apiPrefix}/backups/restore`, (req: Request, res: Response, next: NextFunction) =>
    parse(req, res, next),
  );
}
