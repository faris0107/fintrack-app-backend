import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CalendarEventType, LoanStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateBorrowedLoanDto,
  CreateBorrowedRepaymentDto,
  UpdateBorrowedLoanDto,
} from './dto/borrowed.dto';

@Injectable()
export class BorrowedService {
  constructor(private readonly prisma: PrismaService) {}

  async remove(userId: string, id: string) {
    const existing = await this.prisma.borrowedLoan.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Record not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.borrowedLoan.update({ where: { id }, data: { deletedAt: new Date() } });
      await tx.financialCalendarEvent.deleteMany({ where: { userId, referenceId: id } });
      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'BORROWED_LOAN',
          entityId: id,
          action: 'DELETE',
          previousValue: JSON.stringify({
            personName: existing.personName,
            originalAmount: existing.originalAmount,
          }),
          changeReason: 'Deleted by user',
        },
      });
    });
    return { success: true };
  }

  async list(userId: string) {
    const loans = await this.prisma.borrowedLoan.findMany({
      where: { userId, deletedAt: null },
      include: { repayments: { orderBy: { repaymentDate: 'desc' } } },
      orderBy: { expectedRepaymentDate: 'asc' },
    });

    const now = new Date();
    return loans.map((loan) => ({
      ...loan,
      isOverdue:
        loan.status !== LoanStatus.SETTLED &&
        loan.expectedRepaymentDate < now &&
        Number(loan.outstandingBalance) > 0,
    }));
  }

  async create(userId: string, dto: CreateBorrowedLoanDto, idempotencyKey?: string) {
    if (idempotencyKey) {
      const existing = await this.prisma.borrowedLoan.findUnique({ where: { idempotencyKey } });
      if (existing) return existing;
    }

    const borrowedDate = new Date(dto.borrowedDate);
    const expectedRepaymentDate = new Date(dto.expectedRepaymentDate);

    return this.prisma.$transaction(async (tx) => {
      const loan = await tx.borrowedLoan.create({
        data: {
          userId,
          personName: dto.personName.trim(),
          contactInfo: dto.contactInfo ?? null,
          originalAmount: dto.originalAmount,
          totalRepaid: 0,
          outstandingBalance: dto.originalAmount,
          interestType: dto.interestType ?? 'NONE',
          interestValue: dto.interestValue ?? 0,
          borrowedDate,
          expectedRepaymentDate,
          reason: dto.reason.trim(),
          notes: dto.notes ?? null,
          status: LoanStatus.ACTIVE,
          reminderEnabled: dto.reminderEnabled ?? true,
          idempotencyKey: idempotencyKey ?? null,
        },
      });

      await tx.financialCalendarEvent.create({
        data: {
          userId,
          eventType: CalendarEventType.LOAN_REPAYMENT,
          referenceId: loan.id,
          title: `Repay ${loan.personName}`,
          eventDate: expectedRepaymentDate,
          amount: dto.originalAmount,
          status: 'UPCOMING',
          colorHex: '#D97706',
        },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'BORROWED_LOAN',
          entityId: loan.id,
          action: 'CREATE',
          newValue: JSON.stringify({
            personName: loan.personName,
            originalAmount: dto.originalAmount,
            expectedRepaymentDate: expectedRepaymentDate.toISOString(),
          }),
          changeReason: dto.reason.trim(),
        },
      });

      return loan;
    });
  }

  async update(userId: string, id: string, dto: UpdateBorrowedLoanDto) {
    const existing = await this.prisma.borrowedLoan.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Borrowed loan not found');

    if (!dto.changeReason || dto.changeReason.trim().length < 3) {
      throw new BadRequestException('A reason is required when updating loan details');
    }

    return this.prisma.$transaction(async (tx) => {
      const nextOriginal = dto.originalAmount ?? Number(existing.originalAmount);
      const nextOutstanding = Math.max(0, nextOriginal - Number(existing.totalRepaid));
      const nextRepaymentDate = dto.expectedRepaymentDate
        ? new Date(dto.expectedRepaymentDate)
        : existing.expectedRepaymentDate;

      const updated = await tx.borrowedLoan.update({
        where: { id, originalAmount: existing.originalAmount, totalRepaid: existing.totalRepaid },
        data: {
          personName: dto.personName?.trim() ?? existing.personName,
          contactInfo: dto.contactInfo !== undefined ? dto.contactInfo : existing.contactInfo,
          originalAmount: nextOriginal,
          outstandingBalance: nextOutstanding,
          status:
            nextOutstanding === 0
              ? LoanStatus.SETTLED
              : Number(existing.totalRepaid) > 0
                ? LoanStatus.PARTIALLY_SETTLED
                : LoanStatus.ACTIVE,
          expectedRepaymentDate: nextRepaymentDate,
          notes: dto.notes !== undefined ? dto.notes : existing.notes,
          reminderEnabled: dto.reminderEnabled ?? existing.reminderEnabled,
        },
      });

      const historyEntries: Array<{
        fieldName: string;
        previousValue: string;
        newValue: string;
      }> = [];

      if (dto.expectedRepaymentDate && nextRepaymentDate.getTime() !== existing.expectedRepaymentDate.getTime()) {
        historyEntries.push({
          fieldName: 'expectedRepaymentDate',
          previousValue: existing.expectedRepaymentDate.toISOString(),
          newValue: nextRepaymentDate.toISOString(),
        });
        await tx.financialCalendarEvent.updateMany({
          where: { userId, referenceId: id, eventType: CalendarEventType.LOAN_REPAYMENT },
          data: { eventDate: nextRepaymentDate },
        });
      }

      if (dto.originalAmount !== undefined && dto.originalAmount !== Number(existing.originalAmount)) {
        historyEntries.push({
          fieldName: 'originalAmount',
          previousValue: String(existing.originalAmount),
          newValue: String(dto.originalAmount),
        });
      }

      if (historyEntries.length === 0) {
        historyEntries.push({
          fieldName: 'details',
          previousValue: existing.notes ?? '',
          newValue: updated.notes ?? '',
        });
      }

      for (const entry of historyEntries) {
        await tx.financialActivityHistory.create({
          data: {
            userId,
            entityType: 'BORROWED_LOAN',
            entityId: id,
            action: 'UPDATE',
            fieldName: entry.fieldName,
            previousValue: entry.previousValue,
            newValue: entry.newValue,
            changeReason: dto.changeReason.trim(),
          },
        });
      }

      return updated;
    });
  }

  async addRepayment(
    userId: string,
    loanId: string,
    dto: CreateBorrowedRepaymentDto,
    idempotencyKey?: string,
  ) {
    if (idempotencyKey) {
      const existingRep = await this.prisma.borrowedRepayment.findUnique({
        where: { idempotencyKey },
      });
      if (existingRep) return existingRep;
    }

    const loan = await this.prisma.borrowedLoan.findFirst({
      where: { id: loanId, userId, deletedAt: null },
    });
    if (!loan) throw new NotFoundException('Borrowed loan not found');

    const currentOutstanding = Number(loan.outstandingBalance);
    if (dto.amount > currentOutstanding) {
      throw new BadRequestException(
        `Repayment amount (${dto.amount}) exceeds outstanding balance (${currentOutstanding})`,
      );
    }

    const newTotalRepaid = Number(loan.totalRepaid) + dto.amount;
    const newOutstanding = Math.max(0, Number(loan.originalAmount) - newTotalRepaid);
    const nextStatus = newOutstanding === 0 ? LoanStatus.SETTLED : LoanStatus.PARTIALLY_SETTLED;

    return this.prisma.$transaction(async (tx) => {
      const repayment = await tx.borrowedRepayment.create({
        data: {
          userId,
          borrowedLoanId: loanId,
          amount: dto.amount,
          repaymentDate: new Date(dto.repaymentDate),
          paymentMethod: dto.paymentMethod ?? null,
          notes: dto.notes ?? null,
          idempotencyKey: idempotencyKey ?? null,
        },
      });

      const updatedLoan = await tx.borrowedLoan.update({
        where: { id: loanId, originalAmount: loan.originalAmount, totalRepaid: loan.totalRepaid },
        data: {
          totalRepaid: newTotalRepaid,
          outstandingBalance: newOutstanding,
          status: nextStatus,
        },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'BORROWED_LOAN',
          entityId: loanId,
          action: 'REPAYMENT',
          fieldName: 'outstandingBalance',
          previousValue: String(currentOutstanding),
          newValue: String(newOutstanding),
          changeReason: dto.notes?.trim() || `Repayment of ${dto.amount} recorded`,
        },
      });

      return { repayment, loan: updatedLoan };
    });
  }

  async reverseRepayment(userId: string, loanId: string, repaymentId: string, reason: string) {
    const original = await this.prisma.borrowedRepayment.findFirst({
      where: { id: repaymentId, borrowedLoanId: loanId, userId, isReversal: false },
    });
    if (!original) throw new NotFoundException('Original repayment not found');

    const loan = await this.prisma.borrowedLoan.findFirst({ where: { id: loanId, userId } });
    if (!loan) throw new NotFoundException('Borrowed loan not found');

    const reversalAmount = -Number(original.amount);
    const newTotalRepaid = Math.max(0, Number(loan.totalRepaid) + reversalAmount);
    const newOutstanding = Number(loan.originalAmount) - newTotalRepaid;
    const nextStatus = newTotalRepaid === 0 ? LoanStatus.ACTIVE : LoanStatus.PARTIALLY_SETTLED;

    return this.prisma.$transaction(async (tx) => {
      const reversal = await tx.borrowedRepayment.create({
        data: {
          userId,
          borrowedLoanId: loanId,
          amount: reversalAmount,
          repaymentDate: new Date(),
          notes: reason,
          isReversal: true,
          reversesId: original.id,
        },
      });

      const updatedLoan = await tx.borrowedLoan.update({
        where: { id: loanId, originalAmount: loan.originalAmount, totalRepaid: loan.totalRepaid },
        data: {
          totalRepaid: newTotalRepaid,
          outstandingBalance: newOutstanding,
          status: nextStatus,
        },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'BORROWED_LOAN',
          entityId: loanId,
          action: 'REVERSAL',
          fieldName: 'outstandingBalance',
          previousValue: String(loan.outstandingBalance),
          newValue: String(newOutstanding),
          changeReason: reason,
        },
      });

      return { reversal, loan: updatedLoan };
    });
  }

  async getHistory(userId: string, loanId: string) {
    const loan = await this.prisma.borrowedLoan.findFirst({
      where: { id: loanId, userId, deletedAt: null },
      include: { repayments: { orderBy: { repaymentDate: 'asc' } } },
    });
    if (!loan) throw new NotFoundException('Borrowed loan not found');

    const activity = await this.prisma.financialActivityHistory.findMany({
      where: { userId, entityType: 'BORROWED_LOAN', entityId: loanId },
      orderBy: { changedAt: 'desc' },
    });

    return { loan, repayments: loan.repayments, activity };
  }
}
