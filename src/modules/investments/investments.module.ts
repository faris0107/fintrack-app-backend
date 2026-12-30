import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsNumber, IsOptional, IsPositive, IsString, MaxLength } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export class CreateInvestmentDto {
  @ApiProperty({ example: 'Nifty 50 Index SIP' })
  @IsString()
  @MaxLength(120)
  title!: string;

  @ApiProperty({ example: 'SIP' })
  @IsString()
  investmentType!: string;

  @ApiProperty({ example: 60000 })
  @IsNumber()
  @IsPositive()
  investedAmount!: number;

  @ApiProperty({ example: 68500 })
  @IsNumber()
  @IsPositive()
  currentValue!: number;

  @ApiPropertyOptional({ example: 5000 })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  monthlySipAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  nextSipDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  maturityDate?: string;
}

@Injectable()
export class InvestmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const items = await this.prisma.investment.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    const totalInvested = items.reduce((s, i) => s + Number(i.investedAmount), 0);
    const totalCurrentValue = items.reduce((s, i) => s + Number(i.currentValue), 0);
    return { items, totalInvested, totalCurrentValue, totalGain: totalCurrentValue - totalInvested };
  }

  async create(userId: string, dto: CreateInvestmentDto) {
    return this.prisma.investment.create({
      data: {
        userId,
        title: dto.title.trim(),
        investmentType: dto.investmentType,
        investedAmount: dto.investedAmount,
        currentValue: dto.currentValue,
        monthlySipAmount: dto.monthlySipAmount ?? null,
        nextSipDate: dto.nextSipDate ? new Date(dto.nextSipDate) : null,
        maturityDate: dto.maturityDate ? new Date(dto.maturityDate) : null,
      },
    });
  }

  async updateValue(userId: string, id: string, currentValue: number) {
    const existing = await this.prisma.investment.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Investment not found');
    return this.prisma.investment.update({ where: { id }, data: { currentValue } });
  }

  async remove(userId: string, id: string) {
    const existing = await this.prisma.investment.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Investment not found');
    await this.prisma.investment.update({ where: { id }, data: { deletedAt: new Date() } });
    return { success: true };
  }
}

@ApiTags('Investments & SIPs')
@ApiBearerAuth()
@Controller('investments')
export class InvestmentsController {
  constructor(private readonly investmentsService: InvestmentsService) {}

  @Get()
  @ApiOperation({ summary: 'List investments, SIPs, RDs, FDs and portfolio gain' })
  list(@CurrentUser('userId') userId: string) {
    return this.investmentsService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Add an investment or SIP' })
  create(@CurrentUser('userId') userId: string, @Body() dto: CreateInvestmentDto) {
    return this.investmentsService.create(userId, dto);
  }

  @Put(':id/value')
  @ApiOperation({ summary: 'Update current valuation of an investment' })
  updateValue(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body('currentValue') currentValue: number,
  ) {
    return this.investmentsService.updateValue(userId, id, Number(currentValue));
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete an investment' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.investmentsService.remove(userId, id);
  }
}

@Module({
  controllers: [InvestmentsController],
  providers: [InvestmentsService],
})
export class InvestmentsModule {}
