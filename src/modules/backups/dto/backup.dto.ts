import { ApiProperty } from '@nestjs/swagger';
import { BackupFrequency } from '@prisma/client';
import { Equals, IsBoolean, IsEnum, IsObject } from 'class-validator';

export class UpdateBackupConfigDto {
  @ApiProperty({ enum: BackupFrequency })
  @IsEnum(BackupFrequency)
  frequency!: BackupFrequency;

  @ApiProperty()
  @IsBoolean()
  cloudEnabled!: boolean;
}

export class ConfirmRestoreDto {
  @ApiProperty({ example: true })
  @Equals(true, { message: 'confirmRestore: true is required before restoring a backup' })
  confirmRestore!: boolean;
}

export class RestoreBackupDto extends ConfirmRestoreDto {
  @ApiProperty({ description: 'Contents of a saved backup file' })
  @IsObject()
  envelope!: Record<string, unknown>;
}
