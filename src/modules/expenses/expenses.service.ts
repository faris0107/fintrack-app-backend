import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { BudgetsService } from '../budgets/budgets.service';
import { CreateCategoryDto, CreateExpenseDto, UpdateExpenseDto } from './dto/expense.dto';

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly budgetsService: BudgetsService,
  ) {}

  async list(
    userId: string,
    filters: { startDate?: string; endDate?: string; categoryId?: string; search?: string },
  ) {
    const where: any = { userId, deletedAt: null };
    if (filters.categoryId) where.categoryId = filters.categoryId;
    if (filters.startDate || filters.endDate) {
      where.transactionDate = {};
      if (filters.startDate) where.transactionDate.gte = new Date(filters.startDate);
      if (filters.endDate) where.transactionDate.lte = new Date(filters.endDate);
    }
    if (filters.search) {
      where.description = { contains: filters.search };
    }

    const items = await this.prisma.expense.findMany({
      where,
      include: { category: true },
      orderBy: { transactionDate: 'desc' },
    });

    const total = items.reduce((s, e) => s + Number(e.amount), 0);
    return { items, total };
  }

  async create(userId: string, dto: CreateExpenseDto, idempotencyKey?: string) {
    if (idempotencyKey) {
      const existing = await this.prisma.expense.findUnique({ where: { idempotencyKey } });
      if (existing) return { expense: existing, budgetAlerts: [] };
    }

    const txDate = new Date(dto.transactionDate);
    const expense = await this.prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          userId,
          categoryId: dto.categoryId,
          amount: dto.amount,
          transactionDate: txDate,
          description: dto.description.trim(),
          notes: dto.notes ?? null,
          paymentMethod: dto.paymentMethod ?? null,
          idempotencyKey: idempotencyKey ?? null,
        },
        include: { category: true },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'EXPENSE',
          entityId: created.id,
          action: 'CREATE',
          newValue: JSON.stringify({ amount: dto.amount, categoryId: dto.categoryId }),
          changeReason: 'Expense recorded',
        },
      });

      return created;
    });

    const budgetAlerts = await this.budgetsService.evaluateAndRecordAlerts(
      userId,
      txDate,
      dto.categoryId,
    );

    const warnings = await this.checkWarnings(userId, dto.categoryId, dto.amount, expense.id);

    return { expense, budgetAlerts, warnings };
  }

  async checkWarnings(
    userId: string,
    categoryId: string,
    amount: number,
    excludeExpenseId?: string,
  ) {
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    const threeMonthsAgo = new Date();
    threeMonthsAgo.setUTCMonth(threeMonthsAgo.getUTCMonth() - 3);

    const [recentDup, historical] = await Promise.all([
      this.prisma.expense.findFirst({
        where: {
          userId,
          deletedAt: null,
          categoryId,
          amount,
          createdAt: { gte: tenMinAgo },
          ...(excludeExpenseId ? { id: { not: excludeExpenseId } } : {}),
        },
      }),
      this.prisma.expense.findMany({
        where: {
          userId,
          deletedAt: null,
          categoryId,
          transactionDate: { gte: threeMonthsAgo },
          ...(excludeExpenseId ? { id: { not: excludeExpenseId } } : {}),
        },
        select: { amount: true },
      }),
    ]);

    const avg =
      historical.length > 0
        ? historical.reduce((s, e) => s + Number(e.amount), 0) / historical.length
        : 0;

    return {
      duplicate: !!recentDup,
      anomaly: avg > 0 && amount > avg * 2.5,
      threeMonthAverage: Math.round(avg * 100) / 100,
    };
  }

  async update(userId: string, id: string, dto: UpdateExpenseDto) {
    const existing = await this.prisma.expense.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Expense not found');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.expense.update({
        where: { id },
        data: {
          categoryId: dto.categoryId ?? existing.categoryId,
          amount: dto.amount ?? existing.amount,
          transactionDate: dto.transactionDate ? new Date(dto.transactionDate) : existing.transactionDate,
          description: dto.description ?? existing.description,
          notes: dto.notes !== undefined ? dto.notes : existing.notes,
        },
        include: { category: true },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'EXPENSE',
          entityId: id,
          action: 'UPDATE',
          previousValue: JSON.stringify({ amount: existing.amount, description: existing.description }),
          newValue: JSON.stringify({ amount: updated.amount, description: updated.description }),
          changeReason: dto.reason || 'Updated expense details',
        },
      });

      return updated;
    });
  }

  async remove(userId: string, id: string) {
    const existing = await this.prisma.expense.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Expense not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.expense.update({ where: { id }, data: { deletedAt: new Date() } });
      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'EXPENSE',
          entityId: id,
          action: 'DELETE',
          previousValue: JSON.stringify({ amount: existing.amount, description: existing.description }),
          changeReason: 'Deleted expense record',
        },
      });
    });

    return { success: true };
  }

  async listCategories(userId: string) {
    return this.prisma.expenseCategory.findMany({
      where: {
        deletedAt: null,
        OR: [{ userId: null }, { userId }],
      },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  async createCategory(userId: string, dto: CreateCategoryDto) {
    return this.prisma.expenseCategory.create({
      data: {
        userId,
        name: dto.name.trim(),
        icon: dto.icon ?? 'tag',
        color: dto.color ?? '#64748B',
        isDefault: false,
      },
    });
  }
}
