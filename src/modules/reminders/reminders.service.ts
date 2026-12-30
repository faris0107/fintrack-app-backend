import { Injectable, NotFoundException } from '@nestjs/common';
import { ReminderStatus, ReminderType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateReminderDto, UpdateNotificationPreferencesDto } from './dto/reminder.dto';

export const DEFAULT_REMINDER_OFFSETS = [7, 3, 2, 1, 0];

@Injectable()
export class RemindersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    return this.prisma.reminder.findMany({
      where: { userId, deletedAt: null },
      orderBy: { scheduledAt: 'asc' },
    });
  }

  async create(userId: string, dto: CreateReminderDto) {
    return this.prisma.reminder.create({
      data: {
        userId,
        reminderType: dto.reminderType,
        entityType: dto.entityType ?? null,
        entityId: dto.entityId ?? null,
        title: dto.title.trim(),
        description: dto.description ?? null,
        scheduledAt: new Date(dto.scheduledAt),
        isRecurring: dto.isRecurring ?? false,
        recurrenceRule: dto.recurrenceRule ?? null,
        status: ReminderStatus.PENDING,
      },
    });
  }

  async generateScheduleForEntity(
    userId: string,
    params: {
      reminderType: ReminderType;
      entityType: string;
      entityId: string;
      title: string;
      targetDate: Date;
    },
  ) {
    const prefs = await this.prisma.notificationPreference.findUnique({ where: { userId } });
    const offsetsMap = (prefs?.enabledOffsetsJson as Record<string, boolean> | null) ?? {
      '7': true,
      '3': true,
      '2': true,
      '1': true,
      '0': true,
      overdue: true,
    };

    // Cancel obsolete pending reminders for this entity before rescheduling
    await this.prisma.reminder.updateMany({
      where: {
        userId,
        entityType: params.entityType,
        entityId: params.entityId,
        status: ReminderStatus.PENDING,
      },
      data: { status: ReminderStatus.CANCELLED },
    });

    const now = new Date();
    const created = [];
    for (const offset of DEFAULT_REMINDER_OFFSETS) {
      if (!offsetsMap[String(offset)]) continue;
      const scheduledAt = new Date(params.targetDate.getTime() - offset * 24 * 60 * 60 * 1000);
      if (scheduledAt <= now) continue;

      const label =
        offset === 0 ? `${params.title} (Due Today)` : `${params.title} (In ${offset} days)`;

      const r = await this.prisma.reminder.create({
        data: {
          userId,
          reminderType: params.reminderType,
          entityType: params.entityType,
          entityId: params.entityId,
          title: label,
          scheduledAt,
          offsetDays: offset,
          status: ReminderStatus.PENDING,
        },
      });
      created.push(r);
    }

    return created;
  }

  async snooze(userId: string, id: string, snoozeMinutes = 60) {
    const reminder = await this.prisma.reminder.findFirst({ where: { id, userId, deletedAt: null } });
    if (!reminder) throw new NotFoundException('Reminder not found');

    const snoozedUntil = new Date(Date.now() + snoozeMinutes * 60 * 1000);
    return this.prisma.reminder.update({
      where: { id },
      data: { status: ReminderStatus.SNOOZED, snoozedUntil, scheduledAt: snoozedUntil },
    });
  }

  async complete(userId: string, id: string) {
    const reminder = await this.prisma.reminder.findFirst({ where: { id, userId, deletedAt: null } });
    if (!reminder) throw new NotFoundException('Reminder not found');

    return this.prisma.reminder.update({
      where: { id },
      data: { status: ReminderStatus.COMPLETED },
    });
  }

  async remove(userId: string, id: string) {
    const reminder = await this.prisma.reminder.findFirst({ where: { id, userId, deletedAt: null } });
    if (!reminder) throw new NotFoundException('Reminder not found');
    await this.prisma.reminder.update({ where: { id }, data: { deletedAt: new Date() } });
    return { success: true };
  }

  async getPreferences(userId: string) {
    return this.prisma.notificationPreference.findUnique({ where: { userId } });
  }

  async updatePreferences(userId: string, dto: UpdateNotificationPreferencesDto) {
    return this.prisma.notificationPreference.upsert({
      where: { userId },
      create: {
        userId,
        ...dto,
        enabledOffsetsJson: dto.enabledOffsetsJson ?? {
          '7': true,
          '3': true,
          '2': true,
          '1': true,
          '0': true,
          overdue: true,
        },
      },
      update: dto,
    });
  }
}
