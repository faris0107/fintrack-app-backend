import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CalendarEventType, Prisma, SalaryRecord, SalaryStatus } from '@prisma/client';
import { addMonthsUtc } from '../../common/dates';
import { PrismaService } from '../../prisma/prisma.service';
import { ConfirmSalaryDto, CreateIncomeDto, CreateSalaryDto, UpdateIncomeDto, UpdateSalaryDto } from './dto/salary.dto';

@Injectable()
export class SalaryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const [salaries, additionalIncome] = await Promise.all([
      this.prisma.salaryRecord.findMany({
        where: { userId, deletedAt: null },
        orderBy: { expectedDate: 'desc' },
      }),
      this.prisma.incomeRecord.findMany({
        where: { userId, deletedAt: null },
        orderBy: { receivedDate: 'desc' },
      }),
    ]);

    return { salaries, additionalIncome };
  }

  async create(userId: string, dto: CreateSalaryDto, idempotencyKey?: string) {
    if (idempotencyKey) {
      const existing = await this.prisma.salaryRecord.findUnique({ where: { idempotencyKey } });
      if (existing) return existing;
    }

    return this.prisma.$transaction(async (tx) => {
      const expectedDate = new Date(dto.expectedDate);
      const record = await tx.salaryRecord.create({
        data: {
          userId,
          title: dto.title?.trim() || 'Monthly Salary',
          grossAmount: dto.grossAmount ?? null,
          taxDeduction: dto.taxDeduction ?? null,
          pfDeduction: dto.pfDeduction ?? null,
          otherDeductions: dto.otherDeductions ?? null,
          expectedAmount: dto.expectedAmount,
          expectedDate,
          isRecurring: dto.isRecurring ?? true,
          recurringDay: dto.recurringDay ?? expectedDate.getUTCDate(),
          status: SalaryStatus.PENDING,
          notes: dto.notes ?? null,
          idempotencyKey: idempotencyKey ?? null,
        },
      });

      await tx.financialCalendarEvent.create({
        data: {
          userId,
          eventType: CalendarEventType.SALARY_EXPECTED,
          referenceId: record.id,
          title: record.title,
          eventDate: expectedDate,
          amount: dto.expectedAmount,
          status: 'UPCOMING',
          colorHex: '#15803D',
        },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'SALARY',
          entityId: record.id,
          action: 'CREATE',
          newValue: JSON.stringify({
            expectedAmount: dto.expectedAmount,
            expectedDate: expectedDate.toISOString(),
          }),
          changeReason: 'Created expected salary record',
        },
      });

      return record;
    });
  }

  async update(userId: string, id: string, dto: UpdateSalaryDto) {
    const existing = await this.prisma.salaryRecord.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Salary record not found');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.salaryRecord.update({
        where: { id },
        data: {
          title: dto.title ?? existing.title,
          expectedAmount: dto.expectedAmount ?? existing.expectedAmount,
          expectedDate: dto.expectedDate ? new Date(dto.expectedDate) : existing.expectedDate,
          isRecurring: dto.isRecurring ?? existing.isRecurring,
          recurringDay: dto.recurringDay ?? existing.recurringDay,
          notes: dto.notes !== undefined ? dto.notes : existing.notes,
        },
      });

      if (dto.expectedDate) {
        await tx.financialCalendarEvent.updateMany({
          where: { userId, referenceId: id, eventType: CalendarEventType.SALARY_EXPECTED },
          data: { eventDate: new Date(dto.expectedDate) },
        });
      }

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'SALARY',
          entityId: id,
          action: 'UPDATE',
          previousValue: JSON.stringify({
            expectedAmount: existing.expectedAmount,
            expectedDate: existing.expectedDate,
          }),
          newValue: JSON.stringify({
            expectedAmount: updated.expectedAmount,
            expectedDate: updated.expectedDate,
          }),
          changeReason: dto.reason || 'Updated salary details',
        },
      });

      return updated;
    });
  }

  /** Adds next month's expected salary once this month's has arrived. */
  private async scheduleNextSalary(tx: Prisma.TransactionClient, salary: SalaryRecord): Promise<void> {
    const alreadyPlanned = await tx.salaryRecord.findFirst({
      where: {
        userId: salary.userId,
        title: salary.title,
        deletedAt: null,
        expectedDate: { gt: salary.expectedDate },
      },
    });
    if (alreadyPlanned) return;

    const expectedDate = addMonthsUtc(salary.expectedDate, 1, salary.recurringDay ?? undefined);
    const next = await tx.salaryRecord.create({
      data: {
        userId: salary.userId,
        title: salary.title,
        grossAmount: salary.grossAmount,
        taxDeduction: salary.taxDeduction,
        pfDeduction: salary.pfDeduction,
        otherDeductions: salary.otherDeductions,
        expectedAmount: salary.expectedAmount,
        expectedDate,
        isRecurring: true,
        recurringDay: salary.recurringDay,
        status: SalaryStatus.PENDING,
        // Unique, so confirming twice at the same moment cannot add two
        idempotencyKey: `next-salary:${salary.id}`,
      },
    });
    await tx.financialCalendarEvent.create({
      data: {
        userId: salary.userId,
        eventType: CalendarEventType.SALARY_EXPECTED,
        referenceId: next.id,
        title: next.title,
        eventDate: expectedDate,
        amount: next.expectedAmount,
        status: 'UPCOMING',
        colorHex: '#15803D',
      },
    });
  }

  async confirmReceived(userId: string, id: string, dto: ConfirmSalaryDto) {
    const existing = await this.prisma.salaryRecord.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Salary record not found');
    if (existing.status === SalaryStatus.RECEIVED) {
      throw new BadRequestException('Salary has already been confirmed as received');
    }

    const receivedAmount = dto.receivedAmount ?? Number(existing.expectedAmount);
    const receivedDate = new Date(dto.receivedDate);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.salaryRecord.update({
        where: { id, status: existing.status },
        data: {
          status: SalaryStatus.RECEIVED,
          receivedAmount,
          receivedDate,
          notes: dto.notes ?? existing.notes,
        },
      });

      await tx.financialCalendarEvent.create({
        data: {
          userId,
          eventType: CalendarEventType.SALARY_RECEIVED,
          referenceId: id,
          title: `${existing.title} (Received)`,
          eventDate: receivedDate,
          amount: receivedAmount,
          status: 'COMPLETED',
          colorHex: '#16A34A',
        },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'SALARY',
          entityId: id,
          action: 'CONFIRM',
          previousValue: SalaryStatus.PENDING,
          newValue: JSON.stringify({ status: SalaryStatus.RECEIVED, receivedAmount, receivedDate }),
          changeReason: 'User confirmed salary received',
        },
      });

      if (existing.isRecurring) await this.scheduleNextSalary(tx, existing);

      return updated;
    });
  }

  async remove(userId: string, id: string) {
    const existing = await this.prisma.salaryRecord.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Salary record not found');

    await this.prisma.$transaction([
      this.prisma.salaryRecord.update({ where: { id }, data: { deletedAt: new Date() } }),
      this.prisma.financialCalendarEvent.deleteMany({ where: { userId, referenceId: id } }),
    ]);
    return { success: true };
  }

  async addIncome(userId: string, dto: CreateIncomeDto, idempotencyKey?: string) {
    if (idempotencyKey) {
      const existing = await this.prisma.incomeRecord.findUnique({ where: { idempotencyKey } });
      if (existing) return existing;
    }

    return this.prisma.incomeRecord.create({
      data: {
        userId,
        title: dto.title.trim(),
        incomeType: dto.incomeType,
        amount: dto.amount,
        receivedDate: new Date(dto.receivedDate),
        notes: dto.notes ?? null,
        idempotencyKey: idempotencyKey ?? null,
      },
    });
  }

  async updateIncome(userId: string, id: string, dto: UpdateIncomeDto) {
    const existing = await this.prisma.incomeRecord.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Income record not found');
    return this.prisma.incomeRecord.update({
      where: { id },
      data: {
        title: dto.title?.trim(),
        incomeType: dto.incomeType,
        amount: dto.amount,
        receivedDate: dto.receivedDate ? new Date(dto.receivedDate) : undefined,
        notes: dto.notes,
      },
    });
  }

  async removeIncome(userId: string, id: string) {
    const existing = await this.prisma.incomeRecord.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Income record not found');
    await this.prisma.incomeRecord.update({ where: { id }, data: { deletedAt: new Date() } });
    return { success: true };
  }

  async history(userId: string) {
    return this.prisma.salaryRecord.findMany({
      where: { userId, deletedAt: null },
      orderBy: { expectedDate: 'desc' },
    });
  }
}
