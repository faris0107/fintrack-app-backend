import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReminderType } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateReminderDto {
  @ApiProperty({ enum: ReminderType })
  @IsEnum(ReminderType)
  reminderType!: ReminderType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  entityType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  entityId?: string;

  @ApiProperty({ example: 'Pay John Loan Installment' })
  @IsString()
  @MaxLength(160)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: '2027-01-09T09:00:00.000Z' })
  @IsDateString()
  scheduledAt!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  recurrenceRule?: string;
}

export class UpdateNotificationPreferencesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  soundEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  vibrationEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultSound?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  salarySound?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  borrowedSound?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  lentSound?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customSound?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  overdueSound?: string;

  @ApiPropertyOptional({ example: { '7': true, '3': true, '2': true, '1': true, '0': true, overdue: true } })
  @IsOptional()
  @IsObject()
  enabledOffsetsJson?: Record<string, boolean>;
}
