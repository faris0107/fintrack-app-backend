import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CalendarEventType, LoanStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateLentCollectionDto,
  CreateLentRecordDto,
  UpdateLentRecordDto,
} from './dto/lent.dto';

@Injectable()
export class LentService {
  constructor(private readonly prisma: PrismaService) {}

  async remove(userId: string, id: string) {
    const existing = await this.prisma.lentRecord.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Record not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.lentRecord.update({ where: { id }, data: { deletedAt: new Date() } });
      await tx.financialCalendarEvent.deleteMany({ where: { userId, referenceId: id } });
      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'LENT_RECORD',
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
    const records = await this.prisma.lentRecord.findMany({
      where: { userId, deletedAt: null },
      include: { collections: { orderBy: { collectionDate: 'desc' } } },
      orderBy: { expectedReturnDate: 'asc' },
    });

    const now = new Date();
    return records.map((rec) => ({
      ...rec,
      isOverdue:
        rec.status !== LoanStatus.SETTLED &&
        rec.expectedReturnDate < now &&
        Number(rec.remainingBalance) > 0,
    }));
  }

  async create(userId: string, dto: CreateLentRecordDto, idempotencyKey?: string) {
    if (idempotencyKey) {
      const existing = await this.prisma.lentRecord.findUnique({ where: { idempotencyKey } });
      if (existing) return existing;
    }

    const lentDate = new Date(dto.lentDate);
    const expectedReturnDate = new Date(dto.expectedReturnDate);

    return this.prisma.$transaction(async (tx) => {
      const record = await tx.lentRecord.create({
        data: {
          userId,
          personName: dto.personName.trim(),
          contactInfo: dto.contactInfo ?? null,
          originalAmount: dto.originalAmount,
          totalCollected: 0,
          remainingBalance: dto.originalAmount,
          lentDate,
          expectedReturnDate,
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
          eventType: CalendarEventType.LENT_COLLECTION,
          referenceId: record.id,
          title: `Collect from ${record.personName}`,
          eventDate: expectedReturnDate,
          amount: dto.originalAmount,
          status: 'UPCOMING',
          colorHex: '#2563EB',
        },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'LENT_RECORD',
          entityId: record.id,
          action: 'CREATE',
          newValue: JSON.stringify({
            personName: record.personName,
            originalAmount: dto.originalAmount,
            expectedReturnDate: expectedReturnDate.toISOString(),
          }),
          changeReason: dto.reason.trim(),
        },
      });

      return record;
    });
  }

  async update(userId: string, id: string, dto: UpdateLentRecordDto) {
    const existing = await this.prisma.lentRecord.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Lent record not found');

    if (!dto.changeReason || dto.changeReason.trim().length < 3) {
      throw new BadRequestException('A reason is required when updating lent money details');
    }

    return this.prisma.$transaction(async (tx) => {
      const nextOriginal = dto.originalAmount ?? Number(existing.originalAmount);
      const nextRemaining = Math.max(0, nextOriginal - Number(existing.totalCollected));
      const nextReturnDate = dto.expectedReturnDate
        ? new Date(dto.expectedReturnDate)
        : existing.expectedReturnDate;

      const updated = await tx.lentRecord.update({
        where: { id, originalAmount: existing.originalAmount, totalCollected: existing.totalCollected },
        data: {
          personName: dto.personName?.trim() ?? existing.personName,
          originalAmount: nextOriginal,
          remainingBalance: nextRemaining,
          status:
            nextRemaining === 0
              ? LoanStatus.SETTLED
              : Number(existing.totalCollected) > 0
                ? LoanStatus.PARTIALLY_SETTLED
                : LoanStatus.ACTIVE,
          expectedReturnDate: nextReturnDate,
          notes: dto.notes !== undefined ? dto.notes : existing.notes,
          reminderEnabled: dto.reminderEnabled ?? existing.reminderEnabled,
        },
      });

      if (dto.expectedReturnDate && nextReturnDate.getTime() !== existing.expectedReturnDate.getTime()) {
        await tx.financialCalendarEvent.updateMany({
          where: { userId, referenceId: id, eventType: CalendarEventType.LENT_COLLECTION },
          data: { eventDate: nextReturnDate },
        });
        await tx.financialActivityHistory.create({
          data: {
            userId,
            entityType: 'LENT_RECORD',
            entityId: id,
            action: 'UPDATE',
            fieldName: 'expectedReturnDate',
            previousValue: existing.expectedReturnDate.toISOString(),
            newValue: nextReturnDate.toISOString(),
            changeReason: dto.changeReason.trim(),
          },
        });
      }

      if (dto.originalAmount !== undefined && dto.originalAmount !== Number(existing.originalAmount)) {
        await tx.financialActivityHistory.create({
          data: {
            userId,
            entityType: 'LENT_RECORD',
            entityId: id,
            action: 'UPDATE',
            fieldName: 'originalAmount',
            previousValue: String(existing.originalAmount),
            newValue: String(dto.originalAmount),
            changeReason: dto.changeReason.trim(),
          },
        });
      }

      return updated;
    });
  }

  async addCollection(
    userId: string,
    lentId: string,
    dto: CreateLentCollectionDto,
    idempotencyKey?: string,
  ) {
    if (idempotencyKey) {
      const existingCol = await this.prisma.lentCollection.findUnique({
        where: { idempotencyKey },
      });
      if (existingCol) return existingCol;
    }

    const record = await this.prisma.lentRecord.findFirst({
      where: { id: lentId, userId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Lent record not found');

    const currentRemaining = Number(record.remainingBalance);
    if (dto.amount > currentRemaining) {
      throw new BadRequestException(
        `Collection amount (${dto.amount}) exceeds remaining balance (${currentRemaining})`,
      );
    }

    const newTotalCollected = Number(record.totalCollected) + dto.amount;
    const newRemaining = Math.max(0, Number(record.originalAmount) - newTotalCollected);
    const nextStatus = newRemaining === 0 ? LoanStatus.SETTLED : LoanStatus.PARTIALLY_SETTLED;

    return this.prisma.$transaction(async (tx) => {
      const collection = await tx.lentCollection.create({
        data: {
          userId,
          lentRecordId: lentId,
          amount: dto.amount,
          collectionDate: new Date(dto.collectionDate),
          paymentMethod: dto.paymentMethod ?? null,
          notes: dto.notes ?? null,
          idempotencyKey: idempotencyKey ?? null,
        },
      });

      const updatedRecord = await tx.lentRecord.update({
        where: { id: lentId, originalAmount: record.originalAmount, totalCollected: record.totalCollected },
        data: {
          totalCollected: newTotalCollected,
          remainingBalance: newRemaining,
          status: nextStatus,
        },
      });

      await tx.financialActivityHistory.create({
        data: {
          userId,
          entityType: 'LENT_RECORD',
          entityId: lentId,
          action: 'COLLECTION',
          fieldName: 'remainingBalance',
          previousValue: String(currentRemaining),
          newValue: String(newRemaining),
          changeReason: dto.notes?.trim() || `Collection of ${dto.amount} recorded`,
        },
      });

      return { collection, lentRecord: updatedRecord };
    });
  }

  async getHistory(userId: string, lentId: string) {
    const record = await this.prisma.lentRecord.findFirst({
      where: { id: lentId, userId, deletedAt: null },
      include: { collections: { orderBy: { collectionDate: 'asc' } } },
    });
    if (!record) throw new NotFoundException('Lent record not found');

    const activity = await this.prisma.financialActivityHistory.findMany({
      where: { userId, entityType: 'LENT_RECORD', entityId: lentId },
      orderBy: { changedAt: 'desc' },
    });

    return { lentRecord: record, collections: record.collections, activity };
  }
}
