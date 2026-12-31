import { Injectable, NotFoundException } from '@nestjs/common';
import { assertCategories } from '../../common/assert-category';
import { monthRange, zonedDate } from '../../common/dates';
import { userTimeZone } from '../../common/user-timezone';
import { PrismaService } from '../../prisma/prisma.service';
import { UpsertMonthlyBudgetDto } from './dto/budget.dto';

export interface TriggeredBudgetAlert {
  scope: 'OVERALL' | 'CATEGORY';
  categoryId?: string;
  thresholdPercent: number;
  spentAmount: number;
  limitAmount: number;
}

@Injectable()
export class BudgetsService {
  constructor(private readonly prisma: PrismaService) {}

  async getMonthBudget(userId: string, forYear?: number, forMonth?: number) {
    const timeZone = await userTimeZone(this.prisma, userId);
    const today = zonedDate(new Date(), timeZone);
    const year = forYear ?? today.year;
    const month = forMonth ?? today.month;
    const budget = await this.prisma.monthlyBudget.findFirst({
      where: { userId, year, month, deletedAt: null },
      include: {
        categoryBudgets: {
          where: { deletedAt: null },
          include: { category: true },
        },
        alertHistory: { orderBy: { triggeredAt: 'desc' } },
      },
    });

    const { start, end } = monthRange(year, month, timeZone);

    const expenses = await this.prisma.expense.findMany({
      where: { userId, deletedAt: null, transactionDate: { gte: start, lte: end } },
    });

    const totalSpent = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    const overallLimit = budget ? Number(budget.overallLimit) : 0;
    const utilizationPercent = overallLimit > 0 ? Math.round((totalSpent / overallLimit) * 10000) / 100 : 0;

    const categorySpending = new Map<string, number>();
    for (const exp of expenses) {
      categorySpending.set(exp.categoryId, (categorySpending.get(exp.categoryId) ?? 0) + Number(exp.amount));
    }

    const categories = (budget?.categoryBudgets ?? []).map((cb) => {
      const spent = categorySpending.get(cb.categoryId) ?? 0;
      const limit = Number(cb.limitAmount);
      return {
        id: cb.id,
        categoryId: cb.categoryId,
        categoryName: cb.category.name,
        limitAmount: limit,
        spentAmount: spent,
        remainingAmount: Math.max(0, limit - spent),
        utilizationPercent: limit > 0 ? Math.round((spent / limit) * 10000) / 100 : 0,
      };
    });

    return {
      year,
      month,
      budget,
      summary: {
        totalSpent,
        overallLimit,
        remaining: Math.max(0, overallLimit - totalSpent),
        utilizationPercent,
      },
      categories,
    };
  }

  async upsert(userId: string, dto: UpsertMonthlyBudgetDto) {
    const thresholds = dto.alertThresholds?.length ? dto.alertThresholds : [80, 90, 100];
    await assertCategories(this.prisma, userId, (dto.categoryBudgets ?? []).map((cb) => cb.categoryId));

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.monthlyBudget.findUnique({
        where: { userId_year_month: { userId, year: dto.year, month: dto.month } },
      });

      const monthlyBudget = existing
        ? await tx.monthlyBudget.update({
            where: { id: existing.id },
            data: {
              overallLimit: dto.overallLimit,
              alertThresholds: thresholds,
              deletedAt: null,
            },
          })
        : await tx.monthlyBudget.create({
            data: {
              userId,
              year: dto.year,
              month: dto.month,
              overallLimit: dto.overallLimit,
              alertThresholds: thresholds,
            },
          });

      if (dto.categoryBudgets) {
        for (const cb of dto.categoryBudgets) {
          await tx.categoryBudget.upsert({
            where: {
              monthlyBudgetId_categoryId: {
                monthlyBudgetId: monthlyBudget.id,
                categoryId: cb.categoryId,
              },
            },
            create: {
              userId,
              monthlyBudgetId: monthlyBudget.id,
              categoryId: cb.categoryId,
              limitAmount: cb.limitAmount,
              alertThresholds: cb.alertThresholds ?? thresholds,
            },
            update: {
              limitAmount: cb.limitAmount,
              alertThresholds: cb.alertThresholds ?? thresholds,
              deletedAt: null,
            },
          });
        }
      }

      return monthlyBudget;
    });
  }

  async remove(userId: string, id: string) {
    const budget = await this.prisma.monthlyBudget.findFirst({ where: { id, userId, deletedAt: null } });
    if (!budget) throw new NotFoundException('Budget not found');
    await this.prisma.monthlyBudget.update({ where: { id }, data: { deletedAt: new Date() } });
    return { success: true };
  }

  async history(userId: string) {
    return this.prisma.monthlyBudget.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      include: { categoryBudgets: { include: { category: true } } },
    });
  }

  /**
   * Evaluates overall & category budgets for the expense's month and records
   * deduplicated alerts in budget_alert_history when thresholds are reached.
   */
  async evaluateAndRecordAlerts(
    userId: string,
    transactionDate: Date,
    categoryId: string,
  ): Promise<TriggeredBudgetAlert[]> {
    const timeZone = await userTimeZone(this.prisma, userId);
    const { year, month } = zonedDate(transactionDate, timeZone);

    const budget = await this.prisma.monthlyBudget.findFirst({
      where: { userId, year, month, deletedAt: null },
      include: {
        categoryBudgets: { where: { categoryId, deletedAt: null } },
      },
    });
    if (!budget) return [];

    const { start, end } = monthRange(year, month, timeZone);

    const expenses = await this.prisma.expense.findMany({
      where: { userId, deletedAt: null, transactionDate: { gte: start, lte: end } },
      select: { amount: true, categoryId: true },
    });

    const totalSpent = expenses.reduce((s, e) => s + Number(e.amount), 0);
    const overallLimit = Number(budget.overallLimit);
    const overallPct = overallLimit > 0 ? (totalSpent / overallLimit) * 100 : 0;
    const overallThresholds = Array.isArray(budget.alertThresholds)
      ? (budget.alertThresholds as number[])
      : [80, 90, 100];

    const triggered: TriggeredBudgetAlert[] = [];

    for (const threshold of overallThresholds.sort((a, b) => a - b)) {
      if (overallPct >= threshold) {
        const alreadySent = await this.prisma.budgetAlertHistory.findFirst({
          where: {
            monthlyBudgetId: budget.id,
            categoryBudgetId: null,
            thresholdPercent: threshold,
          },
        });
        if (!alreadySent) {
          await this.prisma.budgetAlertHistory.create({
            data: {
              userId,
              monthlyBudgetId: budget.id,
              categoryBudgetId: null,
              thresholdPercent: threshold,
              spentAmount: totalSpent,
              limitAmount: overallLimit,
            },
          });
          triggered.push({
            scope: 'OVERALL',
            thresholdPercent: threshold,
            spentAmount: totalSpent,
            limitAmount: overallLimit,
          });
        }
      }
    }

    const catBudget = budget.categoryBudgets[0];
    if (catBudget) {
      const catSpent = expenses
        .filter((e) => e.categoryId === categoryId)
        .reduce((s, e) => s + Number(e.amount), 0);
      const catLimit = Number(catBudget.limitAmount);
      const catPct = catLimit > 0 ? (catSpent / catLimit) * 100 : 0;
      const catThresholds = Array.isArray(catBudget.alertThresholds)
        ? (catBudget.alertThresholds as number[])
        : overallThresholds;

      for (const threshold of catThresholds.sort((a, b) => a - b)) {
        if (catPct >= threshold) {
          const alreadySent = await this.prisma.budgetAlertHistory.findFirst({
            where: {
              monthlyBudgetId: budget.id,
              categoryBudgetId: catBudget.id,
              thresholdPercent: threshold,
            },
          });
          if (!alreadySent) {
            await this.prisma.budgetAlertHistory.create({
              data: {
                userId,
                monthlyBudgetId: budget.id,
                categoryBudgetId: catBudget.id,
                thresholdPercent: threshold,
                spentAmount: catSpent,
                limitAmount: catLimit,
              },
            });
            triggered.push({
              scope: 'CATEGORY',
              categoryId,
              thresholdPercent: threshold,
              spentAmount: catSpent,
              limitAmount: catLimit,
            });
          }
        }
      }
    }

    return triggered;
  }
}
