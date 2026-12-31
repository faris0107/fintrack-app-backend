import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateSalaryDto {
  @ApiPropertyOptional({ example: 'Monthly Salary' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiProperty({ example: 35000 })
  @IsNumber()
  @IsPositive()
  expectedAmount!: number;

  @ApiPropertyOptional({ example: 42000 })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  grossAmount?: number;

  @ApiPropertyOptional({ example: 4000 })
  @IsOptional()
  @IsNumber()
  taxDeduction?: number;

  @ApiPropertyOptional({ example: 2800 })
  @IsOptional()
  @IsNumber()
  pfDeduction?: number;

  @ApiPropertyOptional({ example: 200 })
  @IsOptional()
  @IsNumber()
  otherDeductions?: number;

  @ApiProperty({ example: '2027-01-05T00:00:00.000Z' })
  @IsDateString()
  expectedDate!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  recurringDay?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateSalaryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @IsPositive()
  expectedAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  recurringDay?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ description: 'Reason for updating salary record' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ConfirmSalaryDto {
  @ApiPropertyOptional({ example: 35000 })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  receivedAmount?: number;

  @ApiProperty({ example: '2027-01-05T09:00:00.000Z' })
  @IsDateString()
  receivedDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateIncomeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  incomeType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @IsPositive()
  amount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  receivedDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateIncomeDto {
  @ApiProperty({ example: 'Annual Performance Bonus' })
  @IsString()
  @MaxLength(120)
  title!: string;

  @ApiProperty({ example: 'BONUS' })
  @IsString()
  @MaxLength(32)
  incomeType!: string;

  @ApiProperty({ example: 15000 })
  @IsNumber()
  @IsPositive()
  amount!: number;

  @ApiProperty({ example: '2026-12-28T00:00:00.000Z' })
  @IsDateString()
  receivedDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
