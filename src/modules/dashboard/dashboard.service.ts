import { Injectable } from '@nestjs/common';
import { LoanStatus, ReminderStatus, SalaryStatus } from '@prisma/client';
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

  resolveDateRange(period: DashboardPeriod, startDate?: string, endDate?: string) {
    const now = new Date();
    let start: Date;
    let end: Date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));

    switch (period) {
      case 'last_month':
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
        end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 23, 59, 59, 999));
        break;
      case 'last_3_months':
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
        break;
      case 'last_6_months':
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
        break;
      case 'this_year':
        start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
        break;
      case 'custom':
        start = startDate ? new Date(startDate) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        end = endDate ? new Date(endDate) : end;
        break;
      case 'this_month':
      default:
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        break;
    }

    return { start, end };
  }

  async getSummary(
    userId: string,
    period: DashboardPeriod = 'this_month',
    startDate?: string,
    endDate?: string,
  ) {
    const { start, end } = this.resolveDateRange(period, startDate, endDate);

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
