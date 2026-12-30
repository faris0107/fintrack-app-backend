import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RecurrenceFrequency } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateRecurringExpenseDto {
  @ApiProperty()
  @IsUUID()
  categoryId!: string;

  @ApiProperty({ example: 'Netflix Premium' })
  @IsString()
  @MaxLength(120)
  title!: string;

  @ApiProperty({ example: 649 })
  @IsNumber()
  @IsPositive()
  amount!: number;

  @ApiProperty({ enum: RecurrenceFrequency })
  @IsEnum(RecurrenceFrequency)
  frequency!: RecurrenceFrequency;

  @ApiPropertyOptional({ description: 'Days interval when frequency is CUSTOM' })
  @IsOptional()
  @IsInt()
  @Min(1)
  customInterval?: number;

  @ApiProperty({ example: '2027-01-01T00:00:00.000Z' })
  @IsDateString()
  startDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  reminderEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Set if this is a subscription' })
  @IsOptional()
  @IsString()
  providerName?: string;
}

export class UpdateRecurringAmountDto {
  @ApiProperty({ example: 749 })
  @IsNumber()
  @IsPositive()
  newAmount!: number;

  @ApiProperty({ example: 'Subscription plan price increased' })
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class PayRecurringOccurrenceDto {
  @ApiProperty({ example: 649 })
  @IsNumber()
  @IsPositive()
  paidAmount!: number;

  @ApiProperty({ example: '2027-01-01T10:00:00.000Z' })
  @IsDateString()
  paidDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
