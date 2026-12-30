import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CalendarEventType,
  OccurrenceStatus,
  RecurrenceFrequency,
  RecurringStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateRecurringExpenseDto,
  PayRecurringOccurrenceDto,
  UpdateRecurringAmountDto,
} from './dto/recurring.dto';

export function computeNextDueDate(
  current: Date,
  frequency: RecurrenceFrequency,
  customInterval?: number | null,
): Date {
  const next = new Date(current.getTime());
  switch (frequency) {
    case RecurrenceFrequency.DAILY:
      next.setUTCDate(next.getUTCDate() + 1);
      break;
    case RecurrenceFrequency.WEEKLY:
      next.setUTCDate(next.getUTCDate() + 7);
      break;
    case RecurrenceFrequency.MONTHLY:
      next.setUTCMonth(next.getUTCMonth() + 1);
      break;
    case RecurrenceFrequency.BI_MONTHLY:
      next.setUTCMonth(next.getUTCMonth() + 2);
      break;
    case RecurrenceFrequency.QUARTERLY:
      next.setUTCMonth(next.getUTCMonth() + 3);
      break;
    case RecurrenceFrequency.HALF_YEARLY:
      next.setUTCMonth(next.getUTCMonth() + 6);
      break;
    case RecurrenceFrequency.YEARLY:
      next.setUTCFullYear(next.getUTCFullYear() + 1);
      break;
    case RecurrenceFrequency.CUSTOM:
      next.setUTCDate(next.getUTCDate() + (customInterval && customInterval > 0 ? customInterval : 30));
      break;
  }
  return next;
}

@Injectable()
export class RecurringService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    return this.prisma.recurringExpense.findMany({
      where: { userId, deletedAt: null },
      include: {
        category: true,
        subscription: true,
        occurrences: { orderBy: { dueDate: 'desc' }, take: 5 },
      },
      orderBy: { nextDueDate: 'asc' },
    });
  }

  async create(userId: string, dto: CreateRecurringExpenseDto) {
    const startDate = new Date(dto.startDate);

    return this.prisma.$transaction(async (tx) => {
      const recurring = await tx.recurringExpense.create({
        data: {
          userId,
          categoryId: dto.categoryId,
          title: dto.title.trim(),
          amount: dto.amount,
          frequency: dto.frequency,
          customInterval: dto.customInterval ?? null,
          startDate,
          nextDueDate: startDate,
          endDate: dto.endDate ? new Date(dto.endDate) : null,
          paymentMethod: dto.paymentMethod ?? null,
          description: dto.description ?? null,
          reminderEnabled: dto.reminderEnabled ?? true,
          status: RecurringStatus.ACTIVE,
        },
      });

      if (dto.providerName) {
        await tx.subscription.create({
          data: {
            userId,
            recurringExpenseId: recurring.id,
            providerName: dto.providerName.trim(),
          },
        });
      }

      // Generate initial scheduled occurrence (not automatically marked as paid)
      await tx.recurringExpenseOccurrence.create({
        data: {
          userId,
          recurringExpenseId: recurring.id,
          scheduledAmount: dto.amount,
          dueDate: startDate,
          status: OccurrenceStatus.SCHEDULED,
        },
      });

      await tx.financialCalendarEvent.create({
        data: {
          userId,
          eventType: dto.providerName
            ? CalendarEventType.SUBSCRIPTION_RENEWAL
            : CalendarEventType.RECURRING_EXPENSE,
          referenceId: recurring.id,
          title: recurring.title,
          eventDate: startDate,
          amount: dto.amount,
          status: 'UPCOMING',
          colorHex: '#A855F7',
        },
      });

      return recurring;
    });
  }

  /**
   * Updates future recurring amount without modifying any historical paid occurrences.
   */
  async updateFutureAmount(userId: string, id: string, dto: UpdateRecurringAmountDto) {
    const existing = await this.prisma.recurringExpense.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Recurring expense not found');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.recurringExpense.update({
        where: { id },
        data: { amount: dto.newAmount },
      });

      await tx.recurringExpenseOccurrence.updateMany({
        where: {
          recurringExpenseId: id,
          status: OccurrenceStatus.SCHEDULED,
          dueDate: { gte: new Date() },
        },
        data: { scheduledAmount: dto.newAmount },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'RECURRING',
          entityId: id,
          action: 'UPDATE',
          fieldName: 'amount',
          previousValue: String(existing.amount),
          newValue: String(dto.newAmount),
          changeReason: dto.reason,
        },
      });

      return updated;
    });
  }

  async setStatus(userId: string, id: string, status: RecurringStatus) {
    const existing = await this.prisma.recurringExpense.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Recurring expense not found');

    return this.prisma.recurringExpense.update({
      where: { id },
      data: { status },
    });
  }

  async payOccurrence(userId: string, occurrenceId: string, dto: PayRecurringOccurrenceDto) {
    const occ = await this.prisma.recurringExpenseOccurrence.findFirst({
      where: { id: occurrenceId, userId },
      include: { recurringExpense: true },
    });
    if (!occ) throw new NotFoundException('Scheduled occurrence not found');
    if (occ.status === OccurrenceStatus.PAID) {
      throw new BadRequestException('Occurrence is already fully paid');
    }

    const totalPaid = Number(occ.paidAmount) + dto.paidAmount;
    const isFull = totalPaid >= Number(occ.scheduledAmount);
    const paidDate = new Date(dto.paidDate);

    return this.prisma.$transaction(async (tx) => {
      const updatedOcc = await tx.recurringExpenseOccurrence.update({
        where: { id: occurrenceId },
        data: {
          paidAmount: totalPaid,
          paidDate,
          status: isFull ? OccurrenceStatus.PAID : OccurrenceStatus.PARTIALLY_PAID,
          notes: dto.notes ?? occ.notes,
        },
      });

      const expense = await tx.expense.create({
        data: {
          userId,
          categoryId: occ.recurringExpense.categoryId,
          amount: dto.paidAmount,
          transactionDate: paidDate,
          description: `${occ.recurringExpense.title} (Recurring Payment)`,
          notes: dto.notes ?? null,
          paymentMethod: occ.recurringExpense.paymentMethod,
          recurringOccurrenceId: occ.id,
        },
      });

      if (isFull) {
        const nextDue = computeNextDueDate(
          occ.dueDate,
          occ.recurringExpense.frequency,
          occ.recurringExpense.customInterval,
        );
        await tx.recurringExpense.update({
          where: { id: occ.recurringExpenseId },
          data: { nextDueDate: nextDue },
        });
      }

      return { occurrence: updatedOcc, expense };
    });
  }
}
