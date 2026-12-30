import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateLentRecordDto {
  @ApiProperty({ example: 'Alex' })
  @IsString()
  @MaxLength(120)
  personName!: string;

  @ApiPropertyOptional({ example: '+91-9988776655' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactInfo?: string;

  @ApiProperty({ example: 5000 })
  @IsNumber()
  @IsPositive()
  originalAmount!: number;

  @ApiProperty({ example: '2026-12-20T00:00:00.000Z' })
  @IsDateString()
  lentDate!: string;

  @ApiProperty({ example: '2027-01-10T00:00:00.000Z' })
  @IsDateString()
  expectedReturnDate!: string;

  @ApiProperty({ example: 'Personal assistance' })
  @IsString()
  @MaxLength(255)
  reason!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  reminderEnabled?: boolean;
}

export class UpdateLentRecordDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  personName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @IsPositive()
  originalAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedReturnDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  reminderEnabled?: boolean;

  @ApiProperty({ example: 'Alex requested 5 more days to return the balance' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  changeReason!: string;
}

export class CreateLentCollectionDto {
  @ApiProperty({ example: 2000 })
  @IsNumber()
  @IsPositive()
  amount!: number;

  @ApiProperty({ example: '2027-01-05T10:00:00.000Z' })
  @IsDateString()
  collectionDate!: string;

  @ApiPropertyOptional({ example: 'Bank Transfer' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  paymentMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
