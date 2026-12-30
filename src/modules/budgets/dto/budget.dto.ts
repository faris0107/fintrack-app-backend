import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class CategoryBudgetInputDto {
  @ApiProperty()
  @IsUUID()
  categoryId!: string;

  @ApiProperty({ example: 5000 })
  @IsNumber()
  @IsPositive()
  limitAmount!: number;

  @ApiPropertyOptional({ example: [80, 90, 100] })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  alertThresholds?: number[];
}

export class UpsertMonthlyBudgetDto {
  @ApiProperty({ example: 2026 })
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;

  @ApiProperty({ example: 20000 })
  @IsNumber()
  @IsPositive()
  overallLimit!: number;

  @ApiPropertyOptional({ example: [80, 90, 100] })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  alertThresholds?: number[];

  @ApiPropertyOptional({ type: [CategoryBudgetInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CategoryBudgetInputDto)
  categoryBudgets?: CategoryBudgetInputDto[];
}
