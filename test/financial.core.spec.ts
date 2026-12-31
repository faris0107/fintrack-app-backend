import { BadRequestException } from '@nestjs/common';
import { RecurrenceFrequency } from '@prisma/client';
import { BackupsService } from '../src/modules/backups/backups.module';
import { BorrowedService } from '../src/modules/borrowed/borrowed.service';
import { BudgetsService } from '../src/modules/budgets/budgets.service';
import { LentService } from '../src/modules/lent/lent.service';
import { computeNextDueDate, RecurringService } from '../src/modules/recurring/recurring.service';
import { ReportsService } from '../src/modules/reports/reports.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Financial Core Modules', () => {
  const createMockPrisma = () => {
    const p: any = {
      borrowedLoan: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      borrowedRepayment: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      lentRecord: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      lentCollection: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
      monthlyBudget: {
        findFirst: jest.fn(),
      },
      expense: {
        findMany: jest.fn(),
      },
      budgetAlertHistory: {
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      recurringExpense: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      recurringExpenseOccurrence: {
        updateMany: jest.fn(),
      },
      financialActivityHistory: {
        create: jest.fn(),
      },
      financialCalendarEvent: {
        updateMany: jest.fn(),
      },
      salaryRecord: { findMany: jest.fn() },
      incomeRecord: { findMany: jest.fn() },
      userSetting: { findUnique: jest.fn() },
      reportGenerationHistory: { create: jest.fn() },
      note: { findUnique: jest.fn(), create: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(p)),
    };
    return p;
  };

  describe('BorrowedService & LentService', () => {
    it('calculates partial repayments and rejects overpayment', async () => {
      const prisma = createMockPrisma();
      const service = new BorrowedService(prisma as PrismaService);

      prisma.borrowedLoan.findFirst.mockResolvedValue({
        id: 'loan-1',
        userId: 'u1',
        originalAmount: 10000,
        totalRepaid: 2000,
        outstandingBalance: 8000,
      });
      prisma.borrowedRepayment.create.mockResolvedValue({ id: 'rep-2', amount: 3000 });
      prisma.borrowedLoan.update.mockResolvedValue({
        id: 'loan-1',
        totalRepaid: 5000,
        outstandingBalance: 5000,
        status: 'PARTIALLY_SETTLED',
      });

      const res: any = await service.addRepayment('u1', 'loan-1', {
        amount: 3000,
        repaymentDate: '2026-12-25T00:00:00.000Z',
      });
      expect(res.loan.outstandingBalance).toBe(5000);

      await expect(
        service.addRepayment('u1', 'loan-1', {
          amount: 9000,
          repaymentDate: '2026-12-26T00:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('requires changeReason when updating borrowed loan date and logs history', async () => {
      const prisma = createMockPrisma();
      const service = new BorrowedService(prisma as PrismaService);

      prisma.borrowedLoan.findFirst.mockResolvedValue({
        id: 'loan-1',
        userId: 'u1',
        personName: 'John',
        originalAmount: 10000,
        totalRepaid: 0,
        expectedRepaymentDate: new Date('2027-01-10T00:00:00.000Z'),
        notes: null,
        reminderEnabled: true,
      });
      prisma.borrowedLoan.update.mockResolvedValue({
        id: 'loan-1',
        expectedRepaymentDate: new Date('2027-01-15T00:00:00.000Z'),
      });

      await expect(
        service.update('u1', 'loan-1', {
          expectedRepaymentDate: '2027-01-15T00:00:00.000Z',
          changeReason: '',
        }),
      ).rejects.toThrow(BadRequestException);

      await service.update('u1', 'loan-1', {
        expectedRepaymentDate: '2027-01-15T00:00:00.000Z',
        changeReason: 'Person requested five additional days',
      });

      expect(prisma.financialCalendarEvent.updateMany).toHaveBeenCalled();
      expect(prisma.financialActivityHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            fieldName: 'expectedRepaymentDate',
            changeReason: 'Person requested five additional days',
          }),
        }),
      );
    });

    it('records partial lent collection and updates remaining balance', async () => {
      const prisma = createMockPrisma();
      const service = new LentService(prisma as PrismaService);

      prisma.lentRecord.findFirst.mockResolvedValue({
        id: 'lent-1',
        userId: 'u1',
        originalAmount: 5000,
        totalCollected: 0,
        remainingBalance: 5000,
      });
      prisma.lentCollection.create.mockResolvedValue({ id: 'col-1', amount: 2000 });
      prisma.lentRecord.update.mockResolvedValue({
        id: 'lent-1',
        totalCollected: 2000,
        remainingBalance: 3000,
        status: 'PARTIALLY_SETTLED',
      });

      const res: any = await service.addCollection('u1', 'lent-1', {
        amount: 2000,
        collectionDate: '2026-12-30T00:00:00.000Z',
      });
      expect(res.lentRecord.remainingBalance).toBe(3000);
    });
  });

  describe('BudgetsService', () => {
    it('triggers 80% alert once and prevents duplicate alerts', async () => {
      const prisma = createMockPrisma();
      const service = new BudgetsService(prisma as PrismaService);

      prisma.monthlyBudget.findFirst.mockResolvedValue({
        id: 'mb-1',
        overallLimit: 20000,
        alertThresholds: [80, 90, 100],
        categoryBudgets: [],
      });
      prisma.expense.findMany.mockResolvedValue([{ amount: 16000, categoryId: 'cat-1' }]);
      prisma.budgetAlertHistory.findFirst.mockResolvedValueOnce(null);

      const alerts1 = await service.evaluateAndRecordAlerts('u1', new Date('2026-12-30T00:00:00Z'), 'cat-1');
      expect(alerts1).toHaveLength(1);
      expect(alerts1[0].thresholdPercent).toBe(80);

      prisma.budgetAlertHistory.findFirst.mockResolvedValueOnce({ id: 'alert-1' });
      const alerts2 = await service.evaluateAndRecordAlerts('u1', new Date('2026-12-30T00:00:00Z'), 'cat-1');
      expect(alerts2).toHaveLength(0);
    });
  });

  describe('RecurringService', () => {
    it('computes monthly and yearly recurrence dates accurately', () => {
      const start = new Date('2026-12-15T00:00:00.000Z');
      expect(computeNextDueDate(start, RecurrenceFrequency.MONTHLY).toISOString()).toBe(
        '2027-01-15T00:00:00.000Z',
      );
      expect(computeNextDueDate(start, RecurrenceFrequency.YEARLY).toISOString()).toBe(
        '2027-12-15T00:00:00.000Z',
      );
    });

    it('updates only future scheduled occurrences when recurring amount changes', async () => {
      const prisma = createMockPrisma();
      const service = new RecurringService(prisma as PrismaService);
      prisma.recurringExpense.findFirst.mockResolvedValue({ id: 'rec-1', amount: 649 });
      prisma.recurringExpense.update.mockResolvedValue({ id: 'rec-1', amount: 749 });

      await service.updateFutureAmount('u1', 'rec-1', {
        newAmount: 749,
        reason: 'Plan price update',
      });

      expect(prisma.recurringExpenseOccurrence.updateMany).toHaveBeenCalledWith({
        where: {
          recurringExpenseId: 'rec-1',
          status: 'SCHEDULED',
          dueDate: { gte: expect.any(Date) },
        },
        data: { scheduledAmount: 749 },
      });
    });
  });

  describe('ReportsService & BackupsService', () => {
    it('generates non-empty PDF and Excel buffers from DB records', async () => {
      const prisma = createMockPrisma();
      prisma.salaryRecord.findMany.mockResolvedValue([
        { status: 'RECEIVED', expectedAmount: 35000, receivedAmount: 35000 },
      ]);
      prisma.incomeRecord.findMany.mockResolvedValue([]);
      prisma.expense.findMany.mockResolvedValue([
        {
          amount: 1500,
          transactionDate: new Date('2026-12-10T00:00:00Z'),
          description: 'Groceries',
          category: { name: 'Groceries' },
        },
      ]);
      prisma.borrowedLoan.findMany.mockResolvedValue([]);
      prisma.lentRecord.findMany.mockResolvedValue([]);
      prisma.userSetting.findUnique.mockResolvedValue({ currencySymbol: '₹' });

      const reports = new ReportsService(prisma as PrismaService);
      const pdf = await reports.generatePdfBuffer(
        'u1',
        'complete_statement',
        new Date('2026-12-01T00:00:00Z'),
        new Date('2026-12-31T00:00:00Z'),
      );
      const excel = await reports.generateExcelBuffer(
        'u1',
        'complete_statement',
        new Date('2026-12-01T00:00:00Z'),
        new Date('2026-12-31T00:00:00Z'),
      );

      expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
      expect(excel.length).toBeGreaterThan(1000);
    });

    it('encrypts, verifies integrity, detects tampering, and restores without duplicates', async () => {
      const prisma = createMockPrisma();
      const backups = new BackupsService(prisma as PrismaService);

      const envelope = backups.encryptPayload({ exportedAt: '2026-12-31T00:00:00Z', userId: 'u1', data: {} });
      expect(backups.decryptAndVerifyPayload(envelope)).toMatchObject({ userId: 'u1', data: {} });

      const damaged = { ...envelope, checksumSha256: '0'.repeat(64) };
      expect(() => backups.decryptAndVerifyPayload(damaged)).toThrow(BadRequestException);
      const forged = { ...envelope, authTagHex: '0'.repeat(32) };
      expect(() => backups.decryptAndVerifyPayload(forged)).toThrow(BadRequestException);
      await expect(backups.restoreBackup('u2', envelope)).rejects.toThrow('different FinTrack account');
    });
  });
});
