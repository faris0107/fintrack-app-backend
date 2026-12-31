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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsNumber, IsOptional, IsPositive, IsString, MaxLength } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export class CreateSavingsGoalDto {
  @ApiProperty({ example: 'Emergency Fund' })
  @IsString()
  @MaxLength(120)
  title!: string;

  @ApiProperty({ example: 100000 })
  @IsNumber()
  @IsPositive()
  targetAmount!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  targetDate?: string;

  @ApiPropertyOptional({ example: 5000 })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  autoAllocateAmount?: number;
}

export class ContributeSavingsDto {
  @ApiProperty({ example: 5000 })
  @IsNumber()
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

@Injectable()
export class SavingsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const goals = await this.prisma.savingsGoal.findMany({
      where: { userId, deletedAt: null },
      include: { contributions: { orderBy: { contributedAt: 'desc' }, take: 5 } },
      orderBy: { createdAt: 'desc' },
    });
    return goals.map((g) => {
      const pct = Number(g.targetAmount) > 0
        ? Math.min(100, Math.round((Number(g.currentAmount) / Number(g.targetAmount)) * 10000) / 100)
        : 0;
      return { ...g, progressPercent: pct };
    });
  }

  async create(userId: string, dto: CreateSavingsGoalDto) {
    return this.prisma.savingsGoal.create({
      data: {
        userId,
        title: dto.title.trim(),
        targetAmount: dto.targetAmount,
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
        autoAllocateAmount: dto.autoAllocateAmount ?? null,
      },
    });
  }

  async contribute(userId: string, goalId: string, dto: ContributeSavingsDto) {
    const goal = await this.prisma.savingsGoal.findFirst({
      where: { id: goalId, userId, deletedAt: null },
    });
    if (!goal) throw new NotFoundException('Savings goal not found');

    const nextAmount = Number(goal.currentAmount) + dto.amount;
    const nextStatus = nextAmount >= Number(goal.targetAmount) ? 'COMPLETED' : 'ACTIVE';

    return this.prisma.$transaction(async (tx) => {
      const contribution = await tx.savingsContribution.create({
        data: {
          userId,
          goalId,
          amount: dto.amount,
          notes: dto.notes ?? null,
        },
      });
      const updatedGoal = await tx.savingsGoal.update({
        where: { id: goalId, currentAmount: goal.currentAmount },
        data: { currentAmount: nextAmount, status: nextStatus },
      });
      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'SAVINGS_GOAL',
          entityId: goalId,
          action: 'CONTRIBUTION',
          previousValue: String(goal.currentAmount),
          newValue: String(nextAmount),
          changeReason: dto.notes?.trim() || `Contributed ${dto.amount} to ${goal.title}`,
        },
      });
      return { contribution, goal: updatedGoal };
    });
  }

  async remove(userId: string, id: string) {
    const goal = await this.prisma.savingsGoal.findFirst({ where: { id, userId, deletedAt: null } });
    if (!goal) throw new NotFoundException('Savings goal not found');
    await this.prisma.savingsGoal.update({ where: { id }, data: { deletedAt: new Date() } });
    return { success: true };
  }
}

@ApiTags('Savings Goals')
@ApiBearerAuth()
@Controller('savings')
export class SavingsController {
  constructor(private readonly savingsService: SavingsService) {}

  @Get()
  @ApiOperation({ summary: 'List savings goals and progress' })
  list(@CurrentUser('userId') userId: string) {
    return this.savingsService.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a savings goal' })
  create(@CurrentUser('userId') userId: string, @Body() dto: CreateSavingsGoalDto) {
    return this.savingsService.create(userId, dto);
  }

  @Post(':id/contribute')
  @ApiOperation({ summary: 'Add contribution to a savings goal' })
  contribute(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: ContributeSavingsDto,
  ) {
    return this.savingsService.contribute(userId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete a savings goal' })
  remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.savingsService.remove(userId, id);
  }
}

@Module({
  controllers: [SavingsController],
  providers: [SavingsService],
  exports: [SavingsService],
})
export class SavingsModule {}
