import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { BackupFrequency, BackupHistory, Prisma } from '@prisma/client';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { existsSync } from 'fs';
import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import * as path from 'path';
import { gunzipSync, gzipSync } from 'zlib';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { BackupData, collectBackupData, restoreBackupData } from './backup-data';
import { ConfirmRestoreDto, RestoreBackupDto, UpdateBackupConfigDto } from './dto/backup.dto';

const VERSION = '2.0';
const KEEP_BACKUPS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const INTERVAL_DAYS: Partial<Record<BackupFrequency, number>> = { DAILY: 1, WEEKLY: 7, MONTHLY: 30 };

export interface EncryptedBackupEnvelope {
  version: string;
  algorithm: 'aes-256-gcm';
  ivHex: string;
  authTagHex: string;
  ciphertextBase64: string;
  checksumSha256: string;
}

interface BackupPayload {
  exportedAt: string;
  userId: string;
  data: BackupData;
}

@Injectable()
export class BackupsService {
  private readonly logger = new Logger(BackupsService.name);

  constructor(private readonly prisma: PrismaService) {}

  private getEncryptionKey(): Buffer {
    const hex =
      process.env.BACKUP_ENCRYPTION_KEY ||
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    return Buffer.from(hex.slice(0, 64), 'hex');
  }

  encryptPayload(payload: BackupPayload): EncryptedBackupEnvelope {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.getEncryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(gzipSync(JSON.stringify(payload))), cipher.final()]);
    return {
      version: VERSION,
      algorithm: 'aes-256-gcm',
      ivHex: iv.toString('hex'),
      authTagHex: cipher.getAuthTag().toString('hex'),
      ciphertextBase64: encrypted.toString('base64'),
      checksumSha256: createHash('sha256').update(encrypted).digest('hex'),
    };
  }

  decryptAndVerifyPayload(input: object): BackupPayload {
    const envelope = input as Partial<EncryptedBackupEnvelope>;
    const { ivHex, authTagHex, ciphertextBase64, checksumSha256 } = envelope;
    if (![ivHex, authTagHex, ciphertextBase64, checksumSha256].every((v) => typeof v === 'string')) {
      throw new BadRequestException('This is not a FinTrack backup file');
    }
    if (envelope.version !== VERSION) {
      throw new BadRequestException('This backup was made by a different version of FinTrack');
    }
    const encrypted = Buffer.from(ciphertextBase64!, 'base64');
    if (createHash('sha256').update(encrypted).digest('hex') !== checksumSha256) {
      throw new BadRequestException('This backup file is damaged');
    }
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.getEncryptionKey(), Buffer.from(ivHex!, 'hex'), {
        authTagLength: 16,
      });
      decipher.setAuthTag(Buffer.from(authTagHex!, 'hex'));
      const json = gunzipSync(Buffer.concat([decipher.update(encrypted), decipher.final()])).toString('utf8');
      return JSON.parse(json) as BackupPayload;
    } catch {
      throw new BadRequestException('This backup file was changed, or made by another FinTrack server');
    }
  }

  async getConfig(userId: string) {
    const config = await this.prisma.backupConfiguration.findUnique({ where: { userId } });
    return config ?? { frequency: BackupFrequency.MANUAL, cloudEnabled: false, lastBackupAt: null };
  }

  async updateConfig(userId: string, { frequency, cloudEnabled }: UpdateBackupConfigDto) {
    return this.prisma.backupConfiguration.upsert({
      where: { userId },
      create: { userId, frequency, cloudEnabled },
      update: { frequency, cloudEnabled },
    });
  }

  private userDir(userId: string): string {
    return path.resolve(process.env.BACKUP_STORAGE_DIR || './storage/backups', userId);
  }

  private filePath(backup: Pick<BackupHistory, 'userId' | 'fileName'>): string {
    return path.join(this.userDir(backup.userId), path.basename(backup.fileName));
  }

  async deleteStoredFiles(userId: string): Promise<void> {
    try {
      await rm(this.userDir(userId), { recursive: true, force: true });
    } catch (err) {
      this.logger.error(`Could not delete backup files: ${(err as Error).message}`);
    }
  }

  /** Saves an encrypted copy of the user's data on the server and returns it. */
  async createBackup(userId: string) {
    const data = await this.prisma.$transaction((tx) => collectBackupData(tx, userId), {
      // One moment in time, so linked records always match
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 60000,
    });
    const now = new Date();
    const envelope = this.encryptPayload({ exportedAt: now.toISOString(), userId, data });
    const serialized = JSON.stringify(envelope);
    const fileName = `fintrack_backup_${now.toISOString().slice(0, 10)}_${now.getTime()}.json`;

    await mkdir(this.userDir(userId), { recursive: true });
    await writeFile(this.filePath({ userId, fileName }), serialized, { mode: 0o600 });

    const history = await this.prisma.backupHistory.create({
      data: {
        userId,
        version: envelope.version,
        fileName,
        fileSizeBytes: Buffer.byteLength(serialized, 'utf8'),
        checksumSha256: envelope.checksumSha256,
        encryptionAlg: envelope.algorithm,
        status: 'COMPLETED',
      },
    });
    const state = { lastBackupAt: now, lastBackupState: 'COMPLETED' };
    await this.prisma.backupConfiguration.upsert({
      where: { userId },
      create: { userId, frequency: BackupFrequency.MANUAL, cloudEnabled: false, ...state },
      update: state,
    });
    await this.deleteOldBackups(userId);
    return { history, envelope };
  }

  private async deleteOldBackups(userId: string): Promise<void> {
    for (const old of (await this.listHistory(userId)).slice(KEEP_BACKUPS)) {
      await rm(this.filePath(old), { force: true });
      await this.prisma.backupHistory.delete({ where: { id: old.id } });
    }
  }

  /** Newest first. Backups made before copies were kept on the server have no file to restore. */
  async listHistory(userId: string) {
    const rows = await this.prisma.backupHistory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.filter((row) => existsSync(this.filePath(row)));
  }

  async readBackup(userId: string, id: string): Promise<EncryptedBackupEnvelope> {
    const row = await this.prisma.backupHistory.findFirst({ where: { id, userId } });
    if (!row || !existsSync(this.filePath(row))) throw new NotFoundException('Backup not found');
    return JSON.parse(await readFile(this.filePath(row), 'utf8'));
  }

  async restoreBackup(userId: string, envelope: object) {
    const payload = this.decryptAndVerifyPayload(envelope);
    if (payload.userId !== userId) {
      throw new BadRequestException('This backup belongs to a different FinTrack account');
    }
    const restored = await this.prisma.$transaction(
      async (tx) => {
        const counts = await restoreBackupData(tx, userId, payload.data);
        await tx.auditLog.create({
          data: { userId, action: 'BACKUP_RESTORED', resource: 'backups', metadata: counts },
        });
        return counts;
      },
      { timeout: 60000 },
    );
    return {
      success: true,
      strategy: 'merge_skip_existing',
      backupDate: payload.exportedAt,
      restored,
      // What the user would recognise as a record, not its events and log entries
      total: Object.entries(restored)
        .filter(([model]) => !['FinancialCalendarEvent', 'FinancialActivityHistory', 'BudgetAlertHistory'].includes(model))
        .reduce((sum, [, count]) => sum + count, 0),
    };
  }

  @Cron(CronExpression.EVERY_HOUR)
  async runScheduledBackups(now = new Date()): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    await this.backUpDueAccounts(now);
  }

  async backUpDueAccounts(now: Date): Promise<void> {
    const due = await this.prisma.backupConfiguration.findMany({
      where: {
        cloudEnabled: true,
        user: { isActive: true, deletedAt: null },
        OR: Object.entries(INTERVAL_DAYS).flatMap(([frequency, days]) => [
          { frequency: frequency as BackupFrequency, lastBackupAt: null },
          {
            frequency: frequency as BackupFrequency,
            lastBackupAt: { lte: new Date(now.getTime() - days * DAY_MS) },
          },
        ]),
      },
      take: 200,
    });
    for (const config of due) {
      // Claimed first so a second server doesn't make the same backup
      const claimed = await this.prisma.backupConfiguration.updateMany({
        where: { id: config.id, lastBackupAt: config.lastBackupAt },
        data: { lastBackupAt: now },
      });
      if (claimed.count === 0) continue;
      try {
        await this.createBackup(config.userId);
      } catch (err) {
        this.logger.error(`Scheduled backup failed, will retry: ${(err as Error).message}`);
        await this.prisma.backupConfiguration.updateMany({
          where: { id: config.id },
          data: { lastBackupAt: config.lastBackupAt, lastBackupState: 'FAILED' },
        });
      }
    }
  }
}

@ApiTags('Backups & Restore')
@ApiBearerAuth()
@Controller('backups')
export class BackupsController {
  constructor(private readonly backupsService: BackupsService) {}

  @Get('config')
  @ApiOperation({ summary: 'Get automatic backup configuration' })
  getConfig(@CurrentUser('userId') userId: string) {
    return this.backupsService.getConfig(userId);
  }

  @Put('config')
  @ApiOperation({ summary: 'Update backup schedule (DAILY, WEEKLY, MONTHLY, MANUAL)' })
  updateConfig(@CurrentUser('userId') userId: string, @Body() dto: UpdateBackupConfigDto) {
    return this.backupsService.updateConfig(userId, dto);
  }

  @Post('create')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Create an AES-256-GCM encrypted backup, kept on the server and returned' })
  create(@CurrentUser('userId') userId: string) {
    return this.backupsService.createBackup(userId);
  }

  @Get('history')
  @ApiOperation({ summary: 'List the backups kept on the server' })
  history(@CurrentUser('userId') userId: string) {
    return this.backupsService.listHistory(userId);
  }

  @Get(':id/file')
  @ApiOperation({ summary: 'Get the encrypted contents of a backup' })
  file(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.backupsService.readBackup(userId, id);
  }

  @Post('restore')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Bring back deleted records from a backup file' })
  restore(@CurrentUser('userId') userId: string, @Body() dto: RestoreBackupDto) {
    return this.backupsService.restoreBackup(userId, dto.envelope);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Bring back deleted records from a backup kept on the server' })
  async restoreStored(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() _confirm: ConfirmRestoreDto,
  ) {
    return this.backupsService.restoreBackup(userId, await this.backupsService.readBackup(userId, id));
  }
}

@Module({
  controllers: [BackupsController],
  providers: [BackupsService],
  exports: [BackupsService],
})
export class BackupsModule {}
