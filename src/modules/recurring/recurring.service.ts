import { BadRequestException, ConflictException, Injectable, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  CalendarEventType,
  OccurrenceStatus,
  Prisma,
  RecurrenceFrequency,
  RecurringStatus,
} from '@prisma/client';
import { addMonthsUtc } from '../../common/dates';
import { assertCategories } from '../../common/assert-category';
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
  anchorDay?: number,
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
      return addMonthsUtc(current, 1, anchorDay);
    case RecurrenceFrequency.BI_MONTHLY:
      return addMonthsUtc(current, 2, anchorDay);
    case RecurrenceFrequency.QUARTERLY:
      return addMonthsUtc(current, 3, anchorDay);
    case RecurrenceFrequency.HALF_YEARLY:
      return addMonthsUtc(current, 6, anchorDay);
    case RecurrenceFrequency.YEARLY:
      return addMonthsUtc(current, 12, anchorDay);
    case RecurrenceFrequency.CUSTOM:
      next.setUTCDate(next.getUTCDate() + (customInterval && customInterval > 0 ? customInterval : 30));
      break;
  }
  return next;
}

const OPEN_OCCURRENCES = [
  OccurrenceStatus.SCHEDULED,
  OccurrenceStatus.PARTIALLY_PAID,
  OccurrenceStatus.OVERDUE,
];

@Injectable()
export class RecurringService implements OnApplicationBootstrap {
  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.scheduleMissingOccurrences();
  }

  /** Repairs active expenses that have nothing left to pay, such as those paid before this existed. */
  @Cron(CronExpression.EVERY_HOUR)
  async scheduleMissingOccurrences(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    const stalled = await this.prisma.recurringExpense.findMany({
      where: {
        deletedAt: null,
        status: RecurringStatus.ACTIVE,
        occurrences: { none: { status: { in: OPEN_OCCURRENCES } } },
      },
      select: { id: true },
    });
    for (const { id } of stalled) {
      await this.prisma.$transaction((tx) => this.scheduleNextOccurrence(tx, id));
    }
  }

  /** Creates the payment for nextDueDate unless one is already open, or the series has ended. */
  private async scheduleNextOccurrence(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const recurring = await tx.recurringExpense.findUnique({ where: { id }, include: { subscription: true } });
    if (!recurring || recurring.deletedAt || recurring.status !== RecurringStatus.ACTIVE) return;

    const dueDate = recurring.nextDueDate;
    if (recurring.endDate && dueDate > recurring.endDate) return;

    const open = await tx.recurringExpenseOccurrence.findFirst({
      where: { recurringExpenseId: id, OR: [{ status: { in: OPEN_OCCURRENCES } }, { dueDate }] },
    });
    if (open) return;

    await tx.recurringExpenseOccurrence.create({
      data: {
        userId: recurring.userId,
        recurringExpenseId: id,
        scheduledAmount: recurring.amount,
        dueDate,
        status: OccurrenceStatus.SCHEDULED,
      },
    });
    await tx.financialCalendarEvent.create({
      data: {
        userId: recurring.userId,
        eventType: recurring.subscription
          ? CalendarEventType.SUBSCRIPTION_RENEWAL
          : CalendarEventType.RECURRING_EXPENSE,
        referenceId: id,
        title: recurring.title,
        eventDate: dueDate,
        amount: recurring.amount,
        status: 'UPCOMING',
        colorHex: '#A855F7',
      },
    });
  }

  async remove(userId: string, id: string) {
    const existing = await this.prisma.recurringExpense.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Recurring expense not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.recurringExpense.update({ where: { id }, data: { deletedAt: new Date() } });
      await tx.financialCalendarEvent.deleteMany({ where: { userId, referenceId: id, status: 'UPCOMING' } });
    });
    return { success: true };
  }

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
    await assertCategories(this.prisma, userId, [dto.categoryId]);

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

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.recurringExpense.update({ where: { id }, data: { status } });
      if (status === RecurringStatus.ACTIVE) await this.scheduleNextOccurrence(tx, id);
      return updated;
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

    const totalPaid = Math.round((Number(occ.paidAmount) + dto.paidAmount) * 100) / 100;
    const isFull = totalPaid >= Number(occ.scheduledAmount);
    const paidDate = new Date(dto.paidDate);

    return this.prisma.$transaction(async (tx) => {
      // Only applies if nothing was paid since it was read, so a double tap cannot pay twice
      const claimed = await tx.recurringExpenseOccurrence.updateMany({
        where: { id: occurrenceId, status: occ.status, paidAmount: occ.paidAmount },
        data: {
          paidAmount: totalPaid,
          paidDate,
          status: isFull ? OccurrenceStatus.PAID : OccurrenceStatus.PARTIALLY_PAID,
          notes: dto.notes ?? occ.notes,
        },
      });
      if (claimed.count === 0) throw new ConflictException('This payment was just updated. Please try again.');
      const updatedOcc = await tx.recurringExpenseOccurrence.findUnique({ where: { id: occurrenceId } });

      // The database links one expense to each occurrence, so only the first part payment is linked
      const linked = await tx.expense.findUnique({
        where: { recurringOccurrenceId: occ.id },
        select: { id: true },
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
          recurringOccurrenceId: linked ? null : occ.id,
        },
      });

      if (isFull) {
        const nextDue = computeNextDueDate(
          occ.dueDate,
          occ.recurringExpense.frequency,
          occ.recurringExpense.customInterval,
          occ.recurringExpense.startDate.getUTCDate(),
        );
        await tx.recurringExpense.update({
          where: { id: occ.recurringExpenseId },
          data: { nextDueDate: nextDue },
        });
        await tx.financialCalendarEvent.updateMany({
          where: { userId, referenceId: occ.recurringExpenseId, eventDate: occ.dueDate },
          data: { status: 'COMPLETED' },
        });
        await this.scheduleNextOccurrence(tx, occ.recurringExpenseId);
      }

      return { occurrence: updatedOcc, expense };
    });
  }
}
