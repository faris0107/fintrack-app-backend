import { Body, Controller, Get, Injectable, Module, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsPositive, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';

export class UpsertCurrencyRateDto {
  @ApiProperty({ example: 'USD' })
  @IsString()
  @MaxLength(8)
  baseCode!: string;

  @ApiProperty({ example: 'INR' })
  @IsString()
  @MaxLength(8)
  targetCode!: string;

  @ApiProperty({ example: 84.5 })
  @IsNumber()
  @IsPositive()
  rate!: number;
}

@Injectable()
export class CurrencyService {
  constructor(private readonly prisma: PrismaService) {}

  async listRates() {
    return this.prisma.currencyRate.findMany({ orderBy: { baseCode: 'asc' } });
  }

  async upsertRate(dto: UpsertCurrencyRateDto) {
    const baseCode = dto.baseCode.toUpperCase();
    const targetCode = dto.targetCode.toUpperCase();
    return this.prisma.currencyRate.upsert({
      where: { baseCode_targetCode: { baseCode, targetCode } },
      create: { baseCode, targetCode, rate: dto.rate },
      update: { rate: dto.rate },
    });
  }

  async convert(amount: number, from: string, to: string) {
    const f = from.toUpperCase();
    const t = to.toUpperCase();
    if (f === t) return { amount, from: f, to: t, rate: 1, convertedAmount: amount };

    const direct = await this.prisma.currencyRate.findUnique({
      where: { baseCode_targetCode: { baseCode: f, targetCode: t } },
    });
    if (direct) {
      const rate = Number(direct.rate);
      return { amount, from: f, to: t, rate, convertedAmount: Math.round(amount * rate * 100) / 100 };
    }

    const inverse = await this.prisma.currencyRate.findUnique({
      where: { baseCode_targetCode: { baseCode: t, targetCode: f } },
    });
    const rate = inverse ? 1 / Number(inverse.rate) : 1;
    return { amount, from: f, to: t, rate, convertedAmount: Math.round(amount * rate * 100) / 100 };
  }
}

@ApiTags('Multi-Currency')
@ApiBearerAuth()
@Controller('currency')
export class CurrencyController {
  constructor(private readonly currencyService: CurrencyService) {}

  @Get('rates')
  @ApiOperation({ summary: 'List configured currency exchange rates' })
  listRates() {
    return this.currencyService.listRates();
  }

  @Post('rates')
  @ApiOperation({ summary: 'Set or update an exchange rate' })
  upsertRate(@Body() dto: UpsertCurrencyRateDto) {
    return this.currencyService.upsertRate(dto);
  }

  @Get('convert')
  @ApiOperation({ summary: 'Convert an amount between currencies' })
  convert(
    @Query('amount') amount: number,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.currencyService.convert(Number(amount), from, to);
  }
}

@Module({
  controllers: [CurrencyController],
  providers: [CurrencyService],
})
export class CurrencyModule {}
