import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { LoanStatus, SalaryStatus } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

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

  async getSummary(userId: string) {
    const [salaries, incomes, expenses, savingsGoals, investments, lent, borrowed] = await Promise.all([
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
    const cashBalance = Math.max(0, totalCashIn - totalCashOut);
    const savingsTotal = savingsGoals.reduce((s, g) => s + Number(g.currentAmount), 0);
    const investmentsTotal = investments.reduce((s, i) => s + Number(i.currentValue), 0);
    const lentReceivable = lent.reduce((s, l) => s + Number(l.remainingBalance), 0);
    const borrowedPayable = borrowed.reduce((s, b) => s + Number(b.outstandingBalance), 0);

    const assets = cashBalance + savingsTotal + investmentsTotal + lentReceivable;
    const netWorth = assets - borrowedPayable;

    return {
      cashBalance,
      savingsTotal,
      investmentsTotal,
      lentReceivable,
      totalAssets: assets,
      borrowedPayable,
      netWorth,
    };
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
