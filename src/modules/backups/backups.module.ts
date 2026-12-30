import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BackupFrequency } from '@prisma/client';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export interface EncryptedBackupEnvelope {
  version: string;
  algorithm: 'aes-256-gcm';
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
  checksumSha256: string;
}

@Injectable()
export class BackupsService {
  constructor(private readonly prisma: PrismaService) {}

  private getEncryptionKey(): Buffer {
    const hex =
      process.env.BACKUP_ENCRYPTION_KEY ||
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    return Buffer.from(hex.slice(0, 64), 'hex');
  }

  encryptPayload(payload: unknown): EncryptedBackupEnvelope {
    const json = JSON.stringify(payload);
    const iv = randomBytes(12);
    const key = this.getEncryptionKey();
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const checksumSha256 = createHash('sha256').update(encrypted).digest('hex');

    return {
      version: '1.0',
      algorithm: 'aes-256-gcm',
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
      ciphertextHex: encrypted.toString('hex'),
      checksumSha256,
    };
  }

  decryptAndVerifyPayload(envelope: EncryptedBackupEnvelope): Record<string, unknown> {
    const encrypted = Buffer.from(envelope.ciphertextHex, 'hex');
    const actualChecksum = createHash('sha256').update(encrypted).digest('hex');
    if (actualChecksum !== envelope.checksumSha256) {
      throw new BadRequestException('Backup integrity check failed: checksum mismatch');
    }

    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.getEncryptionKey(),
      Buffer.from(envelope.ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(envelope.authTagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted) as Record<string, unknown>;
  }

  async getConfig(userId: string) {
    return this.prisma.backupConfiguration.findUnique({ where: { userId } });
  }

  async updateConfig(userId: string, frequency: BackupFrequency, cloudEnabled: boolean) {
    return this.prisma.backupConfiguration.upsert({
      where: { userId },
      create: { userId, frequency, cloudEnabled },
      update: { frequency, cloudEnabled },
    });
  }

  async createBackup(userId: string) {
    const [
      settings,
      salaries,
      incomes,
      expenses,
      borrowedLoans,
      lentRecords,
      notes,
      reminders,
    ] = await Promise.all([
      this.prisma.userSetting.findUnique({ where: { userId } }),
      this.prisma.salaryRecord.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.incomeRecord.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.expense.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.borrowedLoan.findMany({
        where: { userId, deletedAt: null },
        include: { repayments: true },
      }),
      this.prisma.lentRecord.findMany({
        where: { userId, deletedAt: null },
        include: { collections: true },
      }),
      this.prisma.note.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.reminder.findMany({ where: { userId, deletedAt: null } }),
    ]);

    const snapshot = {
      exportedAt: new Date().toISOString(),
      userId,
      settings,
      salaries,
      incomes,
      expenses,
      borrowedLoans,
      lentRecords,
      notes,
      reminders,
    };

    const envelope = this.encryptPayload(snapshot);
    const serialized = JSON.stringify(envelope);

    const history = await this.prisma.backupHistory.create({
      data: {
        userId,
        version: envelope.version,
        fileName: `fintrack_backup_${Date.now()}.enc.json`,
        fileSizeBytes: Buffer.byteLength(serialized, 'utf8'),
        checksumSha256: envelope.checksumSha256,
        encryptionAlg: envelope.algorithm,
        status: 'COMPLETED',
      },
    });

    await this.prisma.backupConfiguration.upsert({
      where: { userId },
      create: { userId, lastBackupAt: new Date(), lastBackupState: 'COMPLETED' },
      update: { lastBackupAt: new Date(), lastBackupState: 'COMPLETED' },
    });

    return { history, envelope };
  }

  async listHistory(userId: string) {
    return this.prisma.backupHistory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async restoreBackup(
    userId: string,
    envelope: EncryptedBackupEnvelope,
    confirmRestore: boolean,
  ) {
    if (!confirmRestore) {
      throw new BadRequestException(
        'Explicit user confirmation (confirmRestore: true) is required before restoring backup data',
      );
    }

    const payload = this.decryptAndVerifyPayload(envelope);
    if (payload.userId !== userId) {
      throw new NotFoundException('Backup does not belong to the authenticated user');
    }

    const notes = Array.isArray(payload.notes) ? (payload.notes as Array<any>) : [];
    let restoredNotes = 0;

    await this.prisma.$transaction(async (tx) => {
      for (const n of notes) {
        const exists = await tx.note.findUnique({ where: { id: n.id } });
        if (!exists) {
          await tx.note.create({
            data: {
              id: n.id,
              userId,
              title: n.title,
              content: n.content,
              noteDate: new Date(n.noteDate),
              isPinned: Boolean(n.isPinned),
            },
          });
          restoredNotes += 1;
        }
      }
    });

    return {
      success: true,
      strategy: 'merge_skip_duplicates',
      restoredNotes,
    };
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
  updateConfig(
    @CurrentUser('userId') userId: string,
    @Body('frequency') frequency: BackupFrequency,
    @Body('cloudEnabled') cloudEnabled: boolean,
  ) {
    return this.backupsService.updateConfig(userId, frequency, cloudEnabled);
  }

  @Post('create')
  @ApiOperation({ summary: 'Create an AES-256-GCM encrypted backup snapshot' })
  create(@CurrentUser('userId') userId: string) {
    return this.backupsService.createBackup(userId);
  }

  @Get('history')
  @ApiOperation({ summary: 'List backup history and checksums' })
  history(@CurrentUser('userId') userId: string) {
    return this.backupsService.listHistory(userId);
  }

  @Post('restore')
  @ApiOperation({ summary: 'Verify checksum, decrypt, and restore backup with duplicate prevention' })
  restore(
    @CurrentUser('userId') userId: string,
    @Body('envelope') envelope: EncryptedBackupEnvelope,
    @Body('confirmRestore') confirmRestore: boolean,
  ) {
    return this.backupsService.restoreBackup(userId, envelope, confirmRestore);
  }
}

@Module({
  controllers: [BackupsController],
  providers: [BackupsService],
  exports: [BackupsService],
})
export class BackupsModule {}
