import { Body, Controller, Get, Injectable, Module, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { LoanStatus, SalaryStatus } from '@prisma/client';
import { IsNumber, Max, Min } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export class SetCashDto {
  @ApiProperty({ example: 25000, description: 'Cash and bank balance the user has right now' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-9999999999)
  @Max(9999999999)
  actualCash!: number;
}

const roundMoney = (value: number) => Math.round(value * 100) / 100;

export interface LoanSimulationInput {
  id: string;
  personName: string;
  balance: number;
  annualInterestPercent: number;
}

export function simulatePayoffStrategy(
  loans: LoanSimulationInput[],
  monthlyBudget: number,
  strategy: 'SNOWBALL' | 'AVALANCHE',
) {
  const active = loans
    .filter((l) => l.balance > 0)
    .map((l) => ({ ...l }));

  if (active.length === 0 || monthlyBudget <= 0) {
    return { strategy, months: 0, totalInterestPaid: 0, payoffOrder: [] as string[] };
  }

  active.sort((a, b) =>
    strategy === 'SNOWBALL'
      ? a.balance - b.balance
      : b.annualInterestPercent - a.annualInterestPercent,
  );

  let months = 0;
  let totalInterestPaid = 0;
  const payoffOrder: string[] = [];

  while (active.some((l) => l.balance > 0.01) && months < 360) {
    months += 1;
    let remainingBudget = monthlyBudget;

    for (const loan of active) {
      if (loan.balance <= 0) continue;
      const monthlyRate = loan.annualInterestPercent / 100 / 12;
      const interest = loan.balance * monthlyRate;
      loan.balance += interest;
      totalInterestPaid += interest;
    }

    for (const loan of active) {
      if (loan.balance <= 0 || remainingBudget <= 0) continue;
      const payment = Math.min(loan.balance, remainingBudget);
      loan.balance -= payment;
      remainingBudget -= payment;
      if (loan.balance <= 0.01) {
        loan.balance = 0;
        if (!payoffOrder.includes(loan.personName)) {
          payoffOrder.push(loan.personName);
        }
      }
    }
  }

  return {
    strategy,
    months,
    totalInterestPaid: Math.round(totalInterestPaid * 100) / 100,
    payoffOrder,
  };
}

@Injectable()
export class NetWorthService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Cash is what is left of the money received after spending it or moving it elsewhere: saving,
   * investing and lending take money out of cash, borrowing puts money in. None of those change
   * the net worth. It can be negative when money from before the app was used was never entered.
   */
  async getSummary(userId: string) {
    const [settings, salaries, incomes, expenses, savingsGoals, investments, lent, borrowed] = await Promise.all([
      this.prisma.userSetting.findUnique({ where: { userId }, select: { openingBalance: true } }),
      this.prisma.salaryRecord.findMany({
        where: { userId, deletedAt: null, status: SalaryStatus.RECEIVED },
      }),
      this.prisma.incomeRecord.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.expense.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.savingsGoal.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.investment.findMany({ where: { userId, deletedAt: null } }),
      this.prisma.lentRecord.findMany({
        where: { userId, deletedAt: null, status: { not: LoanStatus.SETTLED } },
      }),
      this.prisma.borrowedLoan.findMany({
        where: { userId, deletedAt: null, status: { not: LoanStatus.SETTLED } },
      }),
    ]);

    const totalCashIn =
      salaries.reduce((s, r) => s + Number(r.receivedAmount ?? r.expectedAmount), 0) +
      incomes.reduce((s, i) => s + Number(i.amount), 0);
    const totalCashOut = expenses.reduce((s, e) => s + Number(e.amount), 0);
    const savingsTotal = savingsGoals.reduce((s, g) => s + Number(g.currentAmount), 0);
    const investmentsTotal = investments.reduce((s, i) => s + Number(i.currentValue), 0);
    const lentReceivable = lent.reduce((s, l) => s + Number(l.remainingBalance), 0);
    const borrowedPayable = borrowed.reduce((s, b) => s + Number(b.outstandingBalance), 0);
    const invested = investments.reduce((s, i) => s + Number(i.investedAmount), 0);
    const openingBalance = Number(settings?.openingBalance ?? 0);

    const cashBalance =
      openingBalance + totalCashIn - totalCashOut - savingsTotal - invested - lentReceivable + borrowedPayable;
    const assets = cashBalance + savingsTotal + investmentsTotal + lentReceivable;

    return {
      openingBalance,
      cashBalance: roundMoney(cashBalance),
      savingsTotal: roundMoney(savingsTotal),
      investmentsTotal: roundMoney(investmentsTotal),
      lentReceivable: roundMoney(lentReceivable),
      totalAssets: roundMoney(assets),
      borrowedPayable: roundMoney(borrowedPayable),
      netWorth: roundMoney(assets - borrowedPayable),
    };
  }

  /** Corrects the calculated cash by adjusting the balance the user started with. */
  async setActualCash(userId: string, actualCash: number) {
    const { cashBalance, openingBalance } = await this.getSummary(userId);
    await this.prisma.userSetting.update({
      where: { userId },
      data: { openingBalance: roundMoney(openingBalance + actualCash - cashBalance) },
    });
    return this.getSummary(userId);
  }

  async getPayoffPlan(userId: string, monthlyBudget = 5000) {
    const borrowed = await this.prisma.borrowedLoan.findMany({
      where: { userId, deletedAt: null, status: { not: LoanStatus.SETTLED } },
    });

    const inputs: LoanSimulationInput[] = borrowed.map((b) => ({
      id: b.id,
      personName: b.personName,
      balance: Number(b.outstandingBalance),
      annualInterestPercent: b.interestType === 'PERCENT' ? Number(b.interestValue ?? 0) : 0,
    }));

    const snowball = simulatePayoffStrategy(inputs, monthlyBudget, 'SNOWBALL');
    const avalanche = simulatePayoffStrategy(inputs, monthlyBudget, 'AVALANCHE');

    return {
      monthlyBudget,
      activeLoansCount: inputs.length,
      totalDebt: inputs.reduce((s, l) => s + l.balance, 0),
      snowball,
      avalanche,
      recommendedStrategy:
        avalanche.totalInterestPaid <= snowball.totalInterestPaid ? 'AVALANCHE' : 'SNOWBALL',
    };
  }
}

@ApiTags('Net Worth & Debt Payoff')
@ApiBearerAuth()
@Controller('net-worth')
export class NetWorthController {
  constructor(private readonly netWorthService: NetWorthService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Calculate Net Worth (Assets - Liabilities)' })
  getSummary(@CurrentUser('userId') userId: string) {
    return this.netWorthService.getSummary(userId);
  }

  @Put('cash')
  @ApiOperation({ summary: 'Set the cash the user really has; later records are counted from there' })
  setCash(@CurrentUser('userId') userId: string, @Body() dto: SetCashDto) {
    return this.netWorthService.setActualCash(userId, dto.actualCash);
  }

  @Get('payoff-plan')
  @ApiOperation({ summary: 'Compare Snowball vs Avalanche debt payoff strategies' })
  getPayoffPlan(
    @CurrentUser('userId') userId: string,
    @Query('monthlyBudget') monthlyBudget = 5000,
  ) {
    return this.netWorthService.getPayoffPlan(userId, Number(monthlyBudget));
  }
}

@Module({
  controllers: [NetWorthController],
  providers: [NetWorthService],
})
export class NetWorthModule {}
