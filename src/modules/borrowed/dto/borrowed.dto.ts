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

export class CreateBorrowedLoanDto {
  @ApiProperty({ example: 'John' })
  @IsString()
  @MaxLength(120)
  personName!: string;

  @ApiPropertyOptional({ example: '+91-9876543210' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactInfo?: string;

  @ApiProperty({ example: 10000 })
  @IsNumber()
  @IsPositive()
  originalAmount!: number;

  @ApiPropertyOptional({ example: 'NONE' })
  @IsOptional()
  @IsString()
  interestType?: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  interestValue?: number;

  @ApiProperty({ example: '2026-12-10T00:00:00.000Z' })
  @IsDateString()
  borrowedDate!: string;

  @ApiProperty({ example: '2027-01-10T00:00:00.000Z' })
  @IsDateString()
  expectedRepaymentDate!: string;

  @ApiProperty({ example: 'Personal emergency' })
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

export class UpdateBorrowedLoanDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  personName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactInfo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @IsPositive()
  originalAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedRepaymentDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  reminderEnabled?: boolean;

  @ApiProperty({ example: 'Person requested five additional days' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  changeReason!: string;
}

export class CreateBorrowedRepaymentDto {
  @ApiProperty({ example: 2000 })
  @IsNumber()
  @IsPositive()
  amount!: number;

  @ApiProperty({ example: '2026-12-15T10:00:00.000Z' })
  @IsDateString()
  repaymentDate!: string;

  @ApiPropertyOptional({ example: 'UPI' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  paymentMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
