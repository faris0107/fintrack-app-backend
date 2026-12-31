import { Injectable } from '@nestjs/common';
import { LoanStatus, ReminderStatus, SalaryStatus } from '@prisma/client';
import { monthRange, zonedDate } from '../../common/dates';
import { userTimeZone } from '../../common/user-timezone';
import { PrismaService } from '../../prisma/prisma.service';

export type DashboardPeriod =
  | 'this_month'
  | 'last_month'
  | 'last_3_months'
  | 'last_6_months'
  | 'this_year'
  | 'custom';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  /** Months begin at midnight in the user's timezone. */
  resolveDateRange(
    period: DashboardPeriod,
    timeZone: string,
    startDate?: string,
    endDate?: string,
    now = new Date(),
  ) {
    const { year, month } = zonedDate(now, timeZone);
    const thisMonth = monthRange(year, month, timeZone);

    switch (period) {
      case 'last_month':
        return monthRange(year, month - 1, timeZone);
      case 'last_3_months':
        return monthRange(year, month - 2, timeZone, 3);
      case 'last_6_months':
        return monthRange(year, month - 5, timeZone, 6);
      case 'this_year':
        return { start: monthRange(year, 1, timeZone).start, end: thisMonth.end };
      case 'custom':
        return {
          start: startDate ? new Date(startDate) : thisMonth.start,
          end: endDate ? new Date(endDate) : thisMonth.end,
        };
      default:
        return thisMonth;
    }
  }

  /** What can be spent each day until the next salary, after the loans due before then. */
  async getCashflowForecast(userId: string) {
    const [summary, timeZone] = await Promise.all([
      this.getSummary(userId, 'this_month'),
      userTimeZone(this.prisma, userId),
    ]);
    const now = new Date();
    const targetDate = summary.upcomingSalaryDate
      ? new Date(summary.upcomingSalaryDate)
      : this.resolveDateRange('this_month', timeZone).end;
    const daysRemaining = Math.max(
      1,
      Math.ceil((targetDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)),
    );
    const due = await this.prisma.borrowedLoan.aggregate({
      _sum: { outstandingBalance: true },
      where: {
        userId,
        deletedAt: null,
        status: { not: LoanStatus.SETTLED },
        expectedRepaymentDate: { lte: targetDate },
      },
    });
    const upcomingLoansTotal = Number(due._sum.outstandingBalance ?? 0);
    const { remainingSalaryBalance } = summary.metrics;
    const disposable = Math.max(0, remainingSalaryBalance - upcomingLoansTotal);
    return {
      remainingSalaryBalance,
      upcomingLoansTotal,
      daysRemaining,
      safeToSpendToday: Math.round((disposable / daysRemaining) * 100) / 100,
    };
  }

  async getSummary(
    userId: string,
    period: DashboardPeriod = 'this_month',
    startDate?: string,
    endDate?: string,
  ) {
    const timeZone = await userTimeZone(this.prisma, userId);
    const { start, end } = this.resolveDateRange(period, timeZone, startDate, endDate);

    const [
      receivedSalaries,
      additionalIncomes,
      expenses,
      borrowedLoans,
      lentRecords,
      upcomingSalary,
      upcomingReminders,
    ] = await Promise.all([
      this.prisma.salaryRecord.findMany({
        where: {
          userId,
          deletedAt: null,
          status: SalaryStatus.RECEIVED,
          receivedDate: { gte: start, lte: end },
        },
      }),
      this.prisma.incomeRecord.findMany({
        where: {
          userId,
          deletedAt: null,
          receivedDate: { gte: start, lte: end },
        },
      }),
      this.prisma.expense.findMany({
        where: {
          userId,
          deletedAt: null,
          transactionDate: { gte: start, lte: end },
        },
        include: { category: true },
        orderBy: { transactionDate: 'desc' },
      }),
      this.prisma.borrowedLoan.findMany({
        where: { userId, deletedAt: null, status: { not: LoanStatus.SETTLED } },
        orderBy: { expectedRepaymentDate: 'asc' },
      }),
      this.prisma.lentRecord.findMany({
        where: { userId, deletedAt: null, status: { not: LoanStatus.SETTLED } },
        orderBy: { expectedReturnDate: 'asc' },
      }),
      this.prisma.salaryRecord.findFirst({
        where: {
          userId,
          deletedAt: null,
          status: SalaryStatus.PENDING,
          expectedDate: { gte: new Date() },
        },
        orderBy: { expectedDate: 'asc' },
      }),
      this.prisma.reminder.findMany({
        where: {
          userId,
          deletedAt: null,
          status: ReminderStatus.PENDING,
          scheduledAt: { gte: new Date() },
        },
        orderBy: { scheduledAt: 'asc' },
        take: 5,
      }),
    ]);

    const currentSalary = receivedSalaries.reduce(
      (sum, s) => sum + Number(s.receivedAmount ?? s.expectedAmount),
      0,
    );
    const totalAdditionalIncome = additionalIncomes.reduce((sum, i) => sum + Number(i.amount), 0);
    const totalMonthlyIncome = currentSalary + totalAdditionalIncome;
    const totalMonthlyExpenses = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    const remainingSalaryBalance = totalMonthlyIncome - totalMonthlyExpenses;

    const totalBorrowed = borrowedLoans.reduce((sum, b) => sum + Number(b.outstandingBalance), 0);
    const totalLent = lentRecords.reduce((sum, l) => sum + Number(l.remainingBalance), 0);

    const categoryMap = new Map<string, { categoryName: string; color: string; total: number }>();
    for (const exp of expenses) {
      const key = exp.categoryId;
      const prev = categoryMap.get(key) ?? {
        categoryName: exp.category.name,
        color: exp.category.color ?? '#64748B',
        total: 0,
      };
      prev.total += Number(exp.amount);
      categoryMap.set(key, prev);
    }

    return {
      period,
      range: { start, end },
      metrics: {
        currentMonthSalary: currentSalary,
        totalMonthlyIncome,
        totalMonthlyExpenses,
        remainingSalaryBalance,
        totalMoneyLent: totalLent,
        totalMoneyBorrowed: totalBorrowed,
      },
      upcomingSalaryDate: upcomingSalary?.expectedDate ?? null,
      upcomingRepaymentPayments: borrowedLoans.slice(0, 5),
      upcomingRepaymentCollections: lentRecords.slice(0, 5),
      recentTransactions: expenses.slice(0, 10),
      expenseCategoryBreakdown: Array.from(categoryMap.values()),
      upcomingReminders,
    };
  }
}
