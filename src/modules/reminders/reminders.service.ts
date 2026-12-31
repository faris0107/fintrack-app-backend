import { Injectable, NotFoundException } from '@nestjs/common';
import { ReminderStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateReminderDto, UpdateNotificationPreferencesDto } from './dto/reminder.dto';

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
