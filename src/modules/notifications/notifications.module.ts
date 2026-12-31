import { Body, Controller, Injectable, Logger, Module, OnModuleInit, Post } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { OccurrenceStatus, Prisma, RecurringStatus, ReminderStatus, ReminderType, SalaryStatus } from '@prisma/client';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { DueItem, remindersDueNow } from './due-reminders';

const SENDABLE = [ReminderStatus.PENDING, ReminderStatus.SNOOZED];

export interface PushPayload {
  title: string;
  body: string;
  maskedBody?: string;
  data?: Record<string, string>;
  reminderId?: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);
  private fcmEnabled = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    const projectId = process.env.FCM_PROJECT_ID;
    const clientEmail = process.env.FCM_CLIENT_EMAIL;
    const privateKey = process.env.FCM_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (projectId && clientEmail && privateKey) {
      if (getApps().length === 0) {
        initializeApp({
          credential: cert({ projectId, clientEmail, privateKey }),
        });
      }
      this.fcmEnabled = true;
      this.logger.log('Firebase Cloud Messaging (FCM) initialized.');
    } else {
      this.logger.warn(
        'FCM credentials not configured (FCM_PROJECT_ID / FCM_CLIENT_EMAIL / FCM_PRIVATE_KEY). Push dispatch is in dry-run log mode.',
      );
    }
  }

  async sendPushToUser(userId: string, payload: PushPayload) {
    const [devices, settings] = await Promise.all([
      this.prisma.userDevice.findMany({
        where: { userId, fcmToken: { not: null } },
        select: { id: true, fcmToken: true },
      }),
      this.prisma.userSetting.findUnique({
        where: { userId },
        select: { hideNotificationPreviews: true },
      }),
    ]);

    const tokens = devices.map((d) => d.fcmToken).filter((t): t is string => Boolean(t));
    const effectiveBody =
      settings?.hideNotificationPreviews !== false
        ? payload.maskedBody ?? 'You have a new financial reminder. Open FinTrack to view details.'
        : payload.body;

    if (tokens.length === 0) {
      return { sent: 0, reason: 'No registered FCM device tokens for user' };
    }

    if (!this.fcmEnabled) {
      await this.prisma.notificationLog.create({
        data: {
          userId,
          reminderId: payload.reminderId ?? null,
          channel: 'FCM',
          title: payload.title,
          body: effectiveBody,
          status: 'DRY_RUN',
        },
      });
      return { sent: 0, dryRun: true, tokenCount: tokens.length };
    }

    const response = await getMessaging().sendEachForMulticast({
      tokens,
      notification: {
        title: payload.title,
        body: effectiveBody,
      },
      data: payload.data ?? {},
      android: {
        priority: 'high',
      },
      apns: {
        payload: {
          aps: { sound: 'default' },
        },
      },
    });

    // Clean up unregistered/invalid FCM tokens
    const invalidTokens: string[] = [];
    response.responses.forEach((resp, idx) => {
      if (!resp.success) {
        const code = resp.error?.code;
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          invalidTokens.push(tokens[idx]);
        }
      }
    });

    if (invalidTokens.length > 0) {
      await this.prisma.userDevice.updateMany({
        where: { userId, fcmToken: { in: invalidTokens } },
        data: { fcmToken: null },
      });
    }

    await this.prisma.notificationLog.create({
      data: {
        userId,
        reminderId: payload.reminderId ?? null,
        channel: 'FCM',
        title: payload.title,
        body: effectiveBody,
        status: response.successCount > 0 ? 'SENT' : 'FAILED',
      },
    });

    return {
      sent: response.successCount,
      failed: response.failureCount,
    };
  }

  /** Stores reminders for unpaid salary, loans and bills whose reminder time has arrived. */
  async createDueDateReminders(now = new Date()): Promise<void> {
    const dueDate = {
      gte: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000),
      lte: new Date(now.getTime() + 9 * 24 * 60 * 60 * 1000),
    };
    const activeUser = { isActive: true, deletedAt: null };
    const user = {
      select: {
        settings: { select: { timezone: true, currencySymbol: true } },
        notificationPreferences: { select: { enabledOffsetsJson: true } },
      },
    };

    const [salaries, borrowed, lent, bills] = await Promise.all([
      this.prisma.salaryRecord.findMany({
        where: { deletedAt: null, status: SalaryStatus.PENDING, expectedDate: dueDate, user: activeUser },
        include: { user },
      }),
      this.prisma.borrowedLoan.findMany({
        where: {
          deletedAt: null,
          reminderEnabled: true,
          outstandingBalance: { gt: 0 },
          expectedRepaymentDate: dueDate,
          user: activeUser,
        },
        include: { user },
      }),
      this.prisma.lentRecord.findMany({
        where: {
          deletedAt: null,
          reminderEnabled: true,
          remainingBalance: { gt: 0 },
          expectedReturnDate: dueDate,
          user: activeUser,
        },
        include: { user },
      }),
      this.prisma.recurringExpenseOccurrence.findMany({
        where: {
          status: { in: [OccurrenceStatus.SCHEDULED, OccurrenceStatus.PARTIALLY_PAID] },
          dueDate,
          user: activeUser,
          recurringExpense: { deletedAt: null, reminderEnabled: true, status: RecurringStatus.ACTIVE },
        },
        include: { user, recurringExpense: { select: { title: true } } },
      }),
    ]);

    type Owned = {
      id: string;
      userId: string;
      createdAt: Date;
      user: {
        settings: { timezone: string; currencySymbol: string } | null;
        notificationPreferences: { enabledOffsetsJson: Prisma.JsonValue } | null;
      };
    };
    const toItem = (
      row: Owned,
      details: Pick<DueItem, 'reminderType' | 'entityType' | 'title' | 'dueDate'> & { value: Prisma.Decimal },
    ): DueItem => {
      const { value, ...rest } = details;
      return {
        ...rest,
        userId: row.userId,
        entityId: row.id,
        createdAt: row.createdAt,
        timeZone: row.user.settings?.timezone ?? 'Asia/Kolkata',
        enabledOffsets: row.user.notificationPreferences?.enabledOffsetsJson as DueItem['enabledOffsets'],
        amount: `Amount: ${row.user.settings?.currencySymbol ?? '₹'}${value.toFixed(2)}`,
      };
    };

    const items = [
      ...salaries.map((s) =>
        toItem(s, {
          reminderType: ReminderType.SALARY,
          entityType: 'SALARY',
          title: s.title,
          dueDate: s.expectedDate,
          value: s.expectedAmount,
        }),
      ),
      ...borrowed.map((b) =>
        toItem(b, {
          reminderType: ReminderType.BORROWED_REPAYMENT,
          entityType: 'BORROWED_LOAN',
          title: `Repay ${b.personName}`,
          dueDate: b.expectedRepaymentDate,
          value: b.outstandingBalance,
        }),
      ),
      ...lent.map((l) =>
        toItem(l, {
          reminderType: ReminderType.LENT_COLLECTION,
          entityType: 'LENT_RECORD',
          title: `Collect from ${l.personName}`,
          dueDate: l.expectedReturnDate,
          value: l.remainingBalance,
        }),
      ),
      ...bills.map((o) =>
        toItem(o, {
          reminderType: ReminderType.RECURRING_EXPENSE,
          entityType: 'RECURRING_OCCURRENCE',
          title: o.recurringExpense.title,
          dueDate: o.dueDate,
          value: o.scheduledAmount.minus(o.paidAmount),
        }),
      ),
    ];

    const data = items.flatMap((item) => {
      try {
        return remindersDueNow(item, now);
      } catch (err) {
        // For example an invalid timezone saved before settings were validated
        this.logger.error(`Skipped reminders for ${item.entityType} ${item.entityId}: ${(err as Error).message}`);
        return [];
      }
    });
    if (data.length > 0) await this.prisma.reminder.createMany({ data, skipDuplicates: true });
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async dispatchDueReminders(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;

    try {
      await this.createDueDateReminders();
    } catch (err) {
      this.logger.error(`Could not create due-date reminders: ${(err as Error).message}`);
    }
    await this.sendDueReminders();
  }

  async sendDueReminders(): Promise<void> {
    const dueReminders = await this.prisma.reminder.findMany({
      where: {
        deletedAt: null,
        status: { in: SENDABLE },
        scheduledAt: { lte: new Date() },
        user: { isActive: true, deletedAt: null },
      },
      orderBy: { scheduledAt: 'asc' },
      take: 50,
    });

    for (const reminder of dueReminders) {
      // Claim it first so overlapping runs or a second server cannot send it twice
      const claimed = await this.prisma.reminder.updateMany({
        where: { id: reminder.id, status: reminder.status, scheduledAt: reminder.scheduledAt },
        data: { status: ReminderStatus.SENT },
      });
      if (claimed.count === 0) continue;

      try {
        await this.sendPushToUser(reminder.userId, {
          title: reminder.title,
          body: reminder.description || reminder.title,
          reminderId: reminder.id,
          data: {
            reminderId: reminder.id,
            reminderType: reminder.reminderType,
            entityType: reminder.entityType ?? '',
            entityId: reminder.entityId ?? '',
          },
        });
      } catch (err) {
        this.logger.error(`Reminder ${reminder.id} failed, will retry: ${(err as Error).message}`);
        await this.prisma.reminder.updateMany({
          where: { id: reminder.id, status: ReminderStatus.SENT },
          data: { status: reminder.status },
        });
      }
    }
  }
}

@ApiTags('Notifications (FCM)')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post('test-push')
  @ApiOperation({ summary: 'Send a test Firebase Cloud Messaging push notification to your devices' })
  sendTestPush(
    @CurrentUser('userId') userId: string,
    @Body('title') title = 'FinTrack Test Notification',
    @Body('body') body = 'Firebase push notifications are working!',
  ) {
    return this.notificationsService.sendPushToUser(userId, {
      title,
      body,
      maskedBody: body,
    });
  }
}

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
